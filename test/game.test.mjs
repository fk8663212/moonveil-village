import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addPlayer, advancePhase, advanceTable, beginVote, chooseHost, createGame, finishLastWords, finishSpeech, postMessage,
  readyForNight, rematch, removePlayer, revealRole, setDiscussion, setMode, setPaused,
  setSeats, setWolfDraft, startGame, submitMove, submitPotion, viewFor,
} from '../game.mjs';
import { MODES, customRoleError } from '../public/rules.mjs';
import { linesFor } from '../public/narrator.mjs';
import { cueFor } from '../public/sound.mjs';

function makeRoom(count) {
  const game = createGame('ABCD23');
  const players = Array.from({ length: count }, (_, index) => addPlayer(game, `玩家 ${index + 1}`));
  for (const player of players) player.connected = true;
  return { game, players, host: players[0] };
}

function advancedRoom(count = 8) {
  const { game, players, host } = makeRoom(count);
  setMode(game, host, game.phaseId, 'advanced');
  startGame(game, host, game.phaseId);
  finishDeal(game);
  return {
    game,
    players,
    wolves: players.filter(({ role }) => role === 'wolf'),
    witch: players.find(({ role }) => role === 'witch'),
    hunter: players.find(({ role }) => role === 'hunter'),
    seer: players.find(({ role }) => role === 'seer'),
  };
}

function finishDeal(game) {
  const phaseId = game.phaseId;
  for (const player of game.players) {
    revealRole(game, player, game.deal.id);
    readyForNight(game, player, phaseId);
  }
  assert.equal(game.phase, 'night');
}

test('投票結算才公開逐人票型，最後一名狼人在遺言結束後才判負', () => {
  const { game, host, players } = makeRoom(4);
  startGame(game, host, game.phaseId);
  finishDeal(game);
  advancePhase(game);
  beginVote(game, host, game.phaseId);
  const vote = game.phaseId;
  const wolf = players.find(({ role }) => role === 'wolf');
  const [voter, abstained, missed] = players.filter((player) => player !== wolf);
  submitMove(game, voter, vote, abstained.id);
  submitMove(game, voter, vote, wolf.id);
  submitMove(game, abstained, vote, null);
  assert.deepEqual(viewFor(game, missed).voteHistory, []);
  assert.equal(viewFor(game, missed).voteCount, 2);

  const before = Date.now();
  advancePhase(game);
  assert.equal(game.phase, 'last-words');
  assert.equal(game.winner, null);
  assert.equal(wolf.alive, false);
  assert.ok(game.deadline >= before + 30_000 && game.deadline <= Date.now() + 30_000);
  const [result] = viewFor(game, missed).voteHistory;
  assert.equal(result.round, 1);
  assert.equal(result.outcome, `${wolf.name} 以 1 票出局。`);
  assert.deepEqual(result.ballots, players.map(({ id }) => ({
    voterId: id,
    targetId: id === voter.id ? wolf.id : null,
    submitted: id === voter.id || id === abstained.id,
  })));
  assert.equal(viewFor(game, missed).you.channel, null);
  assert.equal(viewFor(game, wolf).lastWordsPlayerId, wolf.id);
  assert.equal(viewFor(game, wolf).you.channel, 'village');
  assert.throws(() => postMessage(game, voter, 'village', '插話', game.phaseId), /無法在此頻道/);
  assert.throws(() => postMessage(game, wolf, 'village', '先前的訊息', vote), /發言順序已切換/);
  assert.throws(() => finishLastWords(game, voter, game.phaseId), /只有被放逐/);
  postMessage(game, wolf, 'village', '我的遺言', game.phaseId);
  assert.equal(viewFor(game, missed).messages.at(-1).message, '我的遺言');

  finishLastWords(game, wolf, game.phaseId);
  assert.equal(game.phase, 'finished');
  assert.equal(game.winner, 'village');
  assert.deepEqual(viewFor(game, missed).voteHistory, [result]);
  rematch(game, host, game.phaseId);
  assert.deepEqual(viewFor(game, missed).voteHistory, []);
});

test('並列最高票玩家各發言一次，重投只接受候選人並獨立公開票型', () => {
  const { game, host, players } = makeRoom(5);
  startGame(game, host, game.phaseId);
  finishDeal(game);
  advancePhase(game);
  beginVote(game, host, game.phaseId);
  const firstVote = game.phaseId;
  const [observer, first, other, second, supporter] = players;
  const before = Date.now();
  for (const [voter, target] of [[observer, first], [first, second], [other, first], [second, other], [supporter, second]]) {
    submitMove(game, voter, firstVote, target.id);
  }

  assert.equal(game.phase, 'tie-speech');
  assert.deepEqual(viewFor(game, observer).runoffCandidateIds, [first.id, second.id]);
  assert.deepEqual(viewFor(game, observer).speech, { playerId: first.id, number: 1, total: 2 });
  assert.ok(game.deadline >= before + 30_000 && game.deadline <= Date.now() + 30_000);
  assert.equal(viewFor(game, observer).voteHistory[0].runoff, false);
  assert.equal(viewFor(game, observer).voteHistory[0].ballots.length, 5);
  const firstSpeech = game.phaseId;
  assert.throws(() => beginVote(game, host, firstSpeech), /目前階段/);
  assert.throws(() => finishSpeech(game, second, firstSpeech), /其他玩家發言/);
  assert.throws(() => postMessage(game, observer, 'village', '插話', firstSpeech), /無法在此頻道/);
  postMessage(game, first, 'village', '第一位候選人發言', firstSpeech);
  assert.equal(viewFor(game, observer).messages.at(-1).message, '第一位候選人發言');
  finishSpeech(game, first, firstSpeech);
  assert.equal(viewFor(game, observer).speech.playerId, second.id);
  assert.throws(() => postMessage(game, first, 'village', '再次發言', game.phaseId), /無法在此頻道/);
  assert.equal(viewFor(game, second).you.channel, 'village');
  advancePhase(game);

  assert.equal(game.phase, 'vote');
  assert.equal(viewFor(game, observer).speech, null);
  assert.equal(viewFor(game, observer).voteCount, 0);
  assert.deepEqual(viewFor(game, observer).you.action.targets, [first.id, second.id]);
  assert.deepEqual(viewFor(game, first).you.action.targets, [second.id]);
  const runoffVote = game.phaseId;
  assert.throws(() => submitMove(game, observer, firstVote, first.id), /階段已切換/);
  assert.throws(() => submitMove(game, observer, runoffVote, other.id), /可指定的玩家/);
  submitMove(game, observer, runoffVote, second.id);
  assert.equal(viewFor(game, other).voteHistory.length, 1);
  for (const player of [first, other, second, supporter]) {
    submitMove(game, player, runoffVote, player === first ? second.id : null);
  }

  assert.equal(game.phase, 'last-words');
  assert.equal(game.lastWordsPlayerId, second.id);
  assert.equal(game.runoffCandidateIds, null);
  const results = viewFor(game, observer).voteHistory;
  assert.deepEqual(results.map(({ round, runoff }) => [round, runoff]), [[1, false], [1, true]]);
  assert.equal(results[0].ballots[0].targetId, first.id);
  assert.equal(results[1].ballots[0].targetId, second.id);
  assert.equal(results[1].outcome, `${second.name} 以 2 票出局。`);
});

test('重投再平手和無有效票都無人出局，公開票型保留在各輪', () => {
  const { game, host, players } = makeRoom(4);
  startGame(game, host, game.phaseId);
  finishDeal(game);
  advancePhase(game);
  beginVote(game, host, game.phaseId);
  submitMove(game, players[0], game.phaseId, players[1].id);
  submitMove(game, players[1], game.phaseId, players[0].id);
  advancePhase(game);
  assert.equal(game.phase, 'tie-speech');
  advancePhase(game);
  advancePhase(game);
  assert.equal(game.phase, 'vote');
  submitMove(game, players[0], game.phaseId, players[1].id);
  submitMove(game, players[1], game.phaseId, players[0].id);
  advancePhase(game);
  assert.equal(game.phase, 'night');
  assert.equal(game.lastWordsPlayerId, null);
  assert.match(viewFor(game, host).voteHistory[1].outcome, /重投最高票仍平手，無人出局/);

  advancePhase(game);
  beginVote(game, host, game.phaseId);
  assert.equal(viewFor(game, host).voteHistory.length, 2);
  assert.equal(viewFor(game, host).runoffCandidateIds, null);
  assert.deepEqual(viewFor(game, host).you.action.targets, players.slice(1).map(({ id }) => id));
  advancePhase(game);
  const results = viewFor(game, host).voteHistory;
  assert.deepEqual(results.map(({ round, runoff }) => [round, runoff]), [[1, false], [1, true], [2, false]]);
  assert.match(results[2].outcome, /無有效票/);
  assert.equal(game.phase, 'night');
  assert.ok(players.every(({ alive }) => alive));
});

test('平票發言採用房主每人時間，暫停時的候選人離席在繼續後才交棒', () => {
  const { game, host, players } = makeRoom(5);
  setDiscussion(game, host, game.phaseId, 'turns', 17);
  startGame(game, host, game.phaseId);
  finishDeal(game);
  advancePhase(game);
  beginVote(game, host, game.phaseId);
  const [first, second, observer] = players.filter(({ role }) => role !== 'wolf');
  submitMove(game, first, game.phaseId, second.id);
  submitMove(game, second, game.phaseId, first.id);
  advancePhase(game);
  assert.equal(viewFor(game, observer).speech.playerId, first.id);
  setPaused(game, host, game.phaseId, true);
  removePlayer(game, first);
  assert.equal(game.phase, 'tie-speech');
  assert.equal(viewFor(game, observer).speech.playerId, first.id);
  const currentHost = players.find(({ id }) => id === game.hostId);
  const before = Date.now();
  setPaused(game, currentHost, game.phaseId, false);
  assert.equal(viewFor(game, observer).speech.playerId, second.id);
  assert.ok(game.deadline >= before + 17_000 && game.deadline <= Date.now() + 17_000);
  finishSpeech(game, second, game.phaseId);
  assert.equal(game.phase, 'vote');
  assert.deepEqual(viewFor(game, observer).you.action.targets, [second.id]);
});

test('房主可凍結倒數、投票及聊天，繼續後保留已投選擇和剩餘時間', ({ mock }) => {
  let now = 100_000;
  mock.method(Date, 'now', () => now);
  const { game, host, players } = makeRoom(4);
  assert.throws(() => setPaused(game, host, game.phaseId, true), /無法暫停/);
  startGame(game, host, game.phaseId);
  finishDeal(game);
  advancePhase(game);
  beginVote(game, host, game.phaseId);
  const vote = game.phaseId;
  const [, guest, target] = players;
  submitMove(game, host, vote, target.id);
  now += 12_750;
  assert.throws(() => setPaused(game, guest, vote, true), /只有房主/);
  setPaused(game, host, vote, true);

  const paused = viewFor(game, host);
  assert.equal(paused.deadline, null);
  assert.equal(paused.pausedRemainingMs, 27_250);
  assert.equal(paused.you.channel, null);
  assert.equal(paused.you.action.targetId, target.id);
  assert.throws(() => submitMove(game, guest, game.phaseId, host.id), /已暫停/);
  assert.throws(() => postMessage(game, guest, 'village', '暫停中', game.phaseId), /已暫停/);

  now += 60_000;
  advancePhase(game);
  assert.equal(game.phase, 'vote');
  assert.equal(viewFor(game, guest).pausedRemainingMs, 27_250);
  assert.throws(() => setPaused(game, guest, game.phaseId, false), /只有房主/);
  setPaused(game, host, game.phaseId, false);
  const resumed = viewFor(game, host);
  assert.equal(resumed.pausedRemainingMs, null);
  assert.equal(resumed.deadline, now + 27_250);
  assert.equal(resumed.you.action.targetId, target.id);
  assert.equal(resumed.voteCount, 1);
  assert.throws(() => submitMove(game, guest, vote, host.id), /階段已切換/);
  submitMove(game, guest, game.phaseId, null);
  assert.equal(viewFor(game, host).voteCount, 2);
});

test('房主斷線時在線玩家可接手繼續，遺言玩家離席後才在繼續時結算', () => {
  const { game, host, players } = makeRoom(4);
  startGame(game, host, game.phaseId);
  finishDeal(game);
  advancePhase(game);
  beginVote(game, host, game.phaseId);
  const target = players.find((player) => player !== host && player.role !== 'wolf');
  submitMove(game, host, game.phaseId, target.id);
  advancePhase(game);
  assert.equal(game.phase, 'last-words');
  setPaused(game, host, game.phaseId, true);
  assert.throws(() => finishLastWords(game, target, game.phaseId), /已暫停/);

  removePlayer(game, target);
  assert.equal(game.phase, 'last-words');
  host.connected = false;
  chooseHost(game);
  const next = players.find(({ id }) => id === game.hostId);
  assert.notEqual(next, host);
  assert.equal(next.connected, true);
  setPaused(game, next, game.phaseId, false);
  assert.equal(game.phase, 'night');
  assert.equal(game.round, 2);
  assert.equal(game.lastWordsPlayerId, null);
});

test('房主可在大廳設定自由討論時間，存活玩家皆可發言', () => {
  const { game, host, players } = makeRoom(4);
  assert.deepEqual(viewFor(game, host).discussion, { mode: 'free', seconds: 90, untimed: false });
  assert.throws(() => setDiscussion(game, players[1], game.phaseId, 'turns', 30), /只有房主/);
  assert.throws(() => setDiscussion(game, host, game.phaseId, 'unknown', 30), /請選擇/);
  assert.throws(() => setDiscussion(game, host, game.phaseId, 'turns', 181), /5–180/);
  assert.throws(() => setDiscussion(game, host, game.phaseId, 'turns', '30'), /整數/);
  setDiscussion(game, host, game.phaseId, 'free', 75);
  startGame(game, host, game.phaseId);
  finishDeal(game);
  const before = Date.now();
  advancePhase(game);

  assert.equal(game.phase, 'discussion');
  assert.equal(viewFor(game, host).speech, null);
  assert.ok(game.deadline >= before + 75_000 && game.deadline <= Date.now() + 75_000);
  assert.ok(players.every((player) => viewFor(game, player).you.channel === 'village'));
  assert.throws(() => setDiscussion(game, host, game.phaseId, 'turns', 30), /目前階段/);
  beginVote(game, host, game.phaseId);
  assert.equal(game.phase, 'vote');
});

test('輪流發言只接受當前玩家的訊息，時間到或提前結束會交棒', () => {
  const { game, host, players } = makeRoom(4);
  setDiscussion(game, host, game.phaseId, 'turns', 30);
  startGame(game, host, game.phaseId);
  finishDeal(game);
  advancePhase(game);

  const firstTurn = game.phaseId;
  assert.deepEqual(viewFor(game, host).speech, { playerId: host.id, number: 1, total: 4 });
  assert.equal(viewFor(game, players[1]).you.channel, null);
  assert.throws(() => postMessage(game, players[1], 'village', '提前發言', firstTurn), /無法在此頻道/);
  assert.throws(() => finishSpeech(game, players[1], firstTurn), /其他玩家發言/);
  postMessage(game, host, 'village', '第一位玩家的發言', firstTurn);
  assert.equal(viewFor(game, players[1]).messages.at(-1).message, '第一位玩家的發言');

  const before = Date.now();
  finishSpeech(game, host, firstTurn);
  assert.equal(viewFor(game, host).speech.playerId, players[1].id);
  assert.ok(game.deadline >= before + 30_000 && game.deadline <= Date.now() + 30_000);
  assert.throws(() => finishSpeech(game, host, firstTurn), /目前階段/);
  assert.throws(() => postMessage(game, players[1], 'village', '舊回合的訊息', firstTurn), /發言順序已切換/);
  assert.equal(viewFor(game, players[1]).you.channel, 'village');

  advancePhase(game);
  assert.equal(viewFor(game, host).speech.playerId, players[2].id);
  finishSpeech(game, players[2], game.phaseId);
  finishSpeech(game, players[3], game.phaseId);
  assert.equal(game.phase, 'vote');
  assert.equal(viewFor(game, host).speech, null);
});

test('發言中離席會交棒，交棒時略過離線座位', () => {
  const { game, host, players } = makeRoom(8);
  setDiscussion(game, host, game.phaseId, 'turns', 30);
  startGame(game, host, game.phaseId);
  finishDeal(game);
  advancePhase(game);
  host.connected = false;
  players[1].connected = false;
  assert.equal(viewFor(game, players[2]).speech.playerId, host.id);

  removePlayer(game, host);
  assert.deepEqual(viewFor(game, players[2]).speech, { playerId: players[2].id, number: 3, total: 8 });
  assert.equal(game.hostId, players[2].id);
  beginVote(game, players[2], game.phaseId);
  assert.equal(game.phase, 'vote');
  assert.equal(viewFor(game, players[2]).speech, null);
});

function endWolfActions(game, wolves, seer, targetId = null) {
  const phaseId = game.phaseId;
  for (const wolf of wolves.filter(({ alive }) => alive)) submitMove(game, wolf, phaseId, targetId);
  if (seer.alive) submitMove(game, seer, phaseId, null);
  assert.equal(game.phase, 'witch');
}

test('發牌時每位玩家只在親自翻牌後取得身分，全員準備即進入第一夜', () => {
  const { game, players, host } = makeRoom(4);
  startGame(game, host, game.phaseId);
  const phaseId = game.phaseId;
  assert.equal(game.phase, 'deal');
  for (const player of players) {
    const view = viewFor(game, player);
    assert.equal(view.you.role, null);
    assert.equal(view.you.action, null);
    assert.equal(view.you.ready, false);
    assert.ok(view.players.every((seat) => !Object.hasOwn(seat, 'role')));
  }
  assert.throws(() => readyForNight(game, host, phaseId), /先翻開/);

  revealRole(game, host, game.deal.id);
  assert.equal(viewFor(game, host).you.role, host.role);
  assert.equal(viewFor(game, players[1]).you.role, null);
  assert.equal(viewFor(game, players[1]).readyCount, 0);
  readyForNight(game, host, phaseId);
  readyForNight(game, host, phaseId);
  assert.equal(viewFor(game, players[1]).readyCount, 1);

  finishDeal(game);
  assert.equal(game.round, 1);
  assert.ok(viewFor(game, host).deadline > Date.now());
});

test('發牌倒數後仍可翻牌，未翻牌的狼人無法行動或進入狼隊頻道', () => {
  const { game, players, host } = makeRoom(4);
  startGame(game, host, game.phaseId);
  const dealId = game.deal.id;
  const wolf = players.find(({ role }) => role === 'wolf');
  advancePhase(game);
  assert.equal(game.phase, 'night');
  assert.equal(viewFor(game, wolf).you.role, null);
  assert.equal(viewFor(game, wolf).you.channel, null);
  assert.deepEqual(viewFor(game, wolf).you.team, []);
  assert.throws(() => submitMove(game, wolf, game.phaseId, null), /先翻開/);

  revealRole(game, wolf, dealId);
  assert.equal(viewFor(game, wolf).you.role, 'wolf');
  assert.equal(viewFor(game, wolf).you.action.kind, 'wolf');
  assert.equal(viewFor(game, wolf).you.channel, 'wolf');
});

test('重開一局後重新發牌，上一局的翻牌請求會失效', () => {
  const { game, players, host } = makeRoom(5);
  startGame(game, host, game.phaseId);
  const oldDeal = game.deal.id;
  finishDeal(game);
  removePlayer(game, players.find(({ role }) => role === 'wolf'));
  assert.equal(game.phase, 'finished');
  const nextHost = players.find(({ id }) => id === game.hostId);
  rematch(game, nextHost, game.phaseId);
  startGame(game, nextHost, game.phaseId);
  assert.notEqual(game.deal.id, oldDeal);
  assert.throws(() => revealRole(game, nextHost, oldDeal), /失效/);
  assert.equal(viewFor(game, nextHost).you.role, null);
});

test('只有房主能在滿八人在線時選擇並開始進階模式', () => {
  const { game, players, host } = makeRoom(8);
  const phaseId = game.phaseId;
  assert.throws(() => setMode(game, players[1], phaseId, 'advanced'), /只有房主/);
  assert.throws(() => setMode(game, host, phaseId, ['advanced']), /無法辨識/);
  players[7].connected = false;
  assert.throws(() => setMode(game, host, phaseId, 'advanced'), /至少 8/);
  players[7].connected = true;
  setMode(game, host, phaseId, 'advanced');
  players[7].connected = false;
  assert.throws(() => startGame(game, host, phaseId), /8–10/);
  assert.equal(game.phase, 'lobby');

  setMode(game, host, phaseId, 'basic');
  startGame(game, host, phaseId);
  assert.equal(game.players.length, 7);
  assert.ok(game.players.some(({ role }) => role === 'guard'));
});

test('基礎模式的八人局沿用原本的角色和守護流程', () => {
  const { game, players, host } = makeRoom(8);
  startGame(game, host, game.phaseId);
  finishDeal(game);
  const roles = players.map(({ role }) => role).sort();
  assert.deepEqual(roles, ['guard', 'seer', 'villager', 'villager', 'villager', 'villager', 'wolf', 'wolf']);
  const guard = players.find(({ role }) => role === 'guard');
  const phaseId = game.phaseId;
  for (const wolf of players.filter(({ role }) => role === 'wolf')) submitMove(game, wolf, phaseId, guard.id);
  submitMove(game, players.find(({ role }) => role === 'seer'), phaseId, null);
  submitMove(game, guard, phaseId, guard.id);
  assert.equal(game.phase, 'discussion');
  assert.equal(guard.alive, true);
});

test('狼隊即時看到暫選和更改，結算只採用已確認的票', () => {
  const { game, host, players } = makeRoom(7);
  setMode(game, host, game.phaseId, 'custom', { wolf: 1, 'wolf-beauty': 1, gargoyle: 1, villager: 4 });
  startGame(game, host, game.phaseId);
  finishDeal(game);
  const wolf = players.find(({ role }) => role === 'wolf');
  const beauty = players.find(({ role }) => role === 'wolf-beauty');
  const gargoyle = players.find(({ role }) => role === 'gargoyle');
  const [first, second] = players.filter(({ role }) => role === 'villager');
  const night = game.phaseId;
  assert.throws(() => setWolfDraft(game, gargoyle, night, first.id), /只有在場的狼隊成員/);
  assert.throws(() => setWolfDraft(game, first, night, second.id), /只有在場的狼隊成員/);
  assert.throws(() => setWolfDraft(game, wolf, night, beauty.id), /可指定的玩家/);

  setWolfDraft(game, wolf, night, first.id);
  assert.deepEqual(viewFor(game, beauty).you.teamDrafts, [{ id: wolf.id, targetId: first.id }]);
  assert.deepEqual(viewFor(game, beauty).you.teamMoves, []);
  assert.deepEqual(viewFor(game, gargoyle).you.teamDrafts, []);
  assert.deepEqual(viewFor(game, first).you.teamDrafts, []);
  assert.equal(viewFor(game, wolf).you.action.submitted, false);
  setWolfDraft(game, wolf, night, second.id);
  assert.deepEqual(viewFor(game, beauty).you.teamDrafts, [{ id: wolf.id, targetId: second.id }]);

  submitMove(game, wolf, night, second.id);
  assert.deepEqual(viewFor(game, beauty).you.teamDrafts, []);
  setWolfDraft(game, wolf, night, first.id);
  assert.deepEqual(viewFor(game, beauty).you.teamMoves, [{ id: wolf.id, targetId: second.id }]);
  setWolfDraft(game, wolf, night, null);
  assert.deepEqual(viewFor(game, beauty).you.teamDrafts, []);
  setWolfDraft(game, beauty, night, first.id);
  assert.deepEqual(viewFor(game, wolf).you.teamDrafts, [{ id: beauty.id, targetId: first.id }]);
  submitMove(game, beauty, night, first.id, 'night-skill');
  assert.deepEqual(viewFor(game, wolf).you.teamDrafts, [{ id: beauty.id, targetId: first.id }]);
  assert.equal(game.phase, 'night');

  advancePhase(game);
  assert.equal(first.alive, true);
  assert.equal(second.alive, false);
  assert.deepEqual(viewFor(game, beauty).you.teamDrafts, []);
  assert.throws(() => setWolfDraft(game, wolf, night, first.id), /目前階段/);
});

test('狼隊可查看彼此的最新襲擊票，最高票平手時從並列對象中選一位', () => {
  const { game, players, host } = makeRoom(7);
  startGame(game, host, game.phaseId);
  finishDeal(game);
  const [firstWolf, secondWolf] = players.filter(({ role }) => role === 'wolf');
  const [firstTarget, secondTarget] = players.filter(({ role }) => role === 'villager');
  const seer = players.find(({ role }) => role === 'seer');
  const guard = players.find(({ role }) => role === 'guard');
  const night = game.phaseId;

  submitMove(game, firstWolf, night, firstTarget.id);
  assert.deepEqual(viewFor(game, secondWolf).you.teamMoves, [{ id: firstWolf.id, targetId: firstTarget.id }]);
  assert.deepEqual(viewFor(game, seer).you.teamMoves, []);
  submitMove(game, firstWolf, night, null);
  assert.deepEqual(viewFor(game, secondWolf).you.teamMoves, [{ id: firstWolf.id, targetId: null }]);
  submitMove(game, firstWolf, night, firstTarget.id);
  submitMove(game, secondWolf, night, secondTarget.id);
  assert.deepEqual(viewFor(game, firstWolf).you.teamMoves, [
    { id: firstWolf.id, targetId: firstTarget.id },
    { id: secondWolf.id, targetId: secondTarget.id },
  ]);

  submitMove(game, seer, night, null);
  submitMove(game, guard, night, null);
  assert.equal(game.phase, 'discussion');
  const victims = players.filter(({ alive }) => !alive);
  assert.equal(victims.length, 1);
  assert.ok([firstTarget, secondTarget].includes(victims[0]));
  assert.deepEqual(viewFor(game, firstWolf).you.teamMoves, []);
});

test('狼隊票數有唯一最高時，即使隊友選不同目標也會襲擊最高票者', () => {
  const { game, host, players } = makeRoom(8);
  setMode(game, host, game.phaseId, 'custom', { wolf: 3, villager: 5 });
  startGame(game, host, game.phaseId);
  finishDeal(game);
  const [firstWolf, secondWolf, thirdWolf] = players.filter(({ role }) => role === 'wolf');
  const [firstTarget, secondTarget] = players.filter(({ role }) => role === 'villager');
  const night = game.phaseId;
  submitMove(game, firstWolf, night, firstTarget.id);
  submitMove(game, secondWolf, night, secondTarget.id);
  submitMove(game, thirdWolf, night, firstTarget.id);
  assert.equal(game.phase, 'discussion');
  assert.equal(firstTarget.alive, false);
  assert.equal(secondTarget.alive, true);
});

test('只有狼人的襲擊票有效，全隊不襲擊或未投票時結算為平安夜', () => {
  for (const skip of [true, false]) {
    const { game, host, players } = makeRoom(7);
    startGame(game, host, game.phaseId);
    finishDeal(game);
    const [protectedTarget, draftTarget] = players.filter(({ role }) => role === 'villager');
    const night = game.phaseId;
    for (const player of players.filter(({ role }) => role === 'seer' || role === 'guard')) {
      submitMove(game, player, night, protectedTarget.id);
    }
    const wolves = players.filter(({ role }) => role === 'wolf');
    for (const wolf of wolves) setWolfDraft(game, wolf, night, draftTarget.id);
    if (skip) {
      for (const wolf of wolves) submitMove(game, wolf, night, null);
    } else {
      assert.equal(game.phase, 'night');
      advancePhase(game);
    }
    assert.equal(game.phase, 'discussion');
    assert.match(game.note, /平安夜/);
    assert.ok(players.every(({ alive }) => alive));
  }
});

test('依進階模式的八到十人配置發牌', () => {
  for (const [count, wolfCount] of [[8, 2], [9, 2], [10, 3]]) {
    const { players, wolves, witch, hunter, seer } = advancedRoom(count);
    assert.equal(wolves.length, wolfCount);
    assert.ok(witch && hunter && seer);
    assert.equal(players.filter(({ role }) => role === 'villager').length, count - wolfCount - 3);
    assert.ok(players.every(({ role }) => role !== 'guard'));
  }
});

test('女巫私下選藥並可更改選擇，兩種藥各結算一次', () => {
  const { game, players, witch, wolves, seer } = advancedRoom();
  endWolfActions(game, wolves, seer, witch.id);
  const phaseId = game.phaseId;
  assert.equal(viewFor(game, witch).you.action.attackedId, witch.id);
  assert.equal(viewFor(game, seer).you.action, null);
  assert.equal(viewFor(game, seer).you.potions, undefined);
  assert.ok(viewFor(game, seer).players.every((player) => !Object.hasOwn(player, 'role')));
  assert.throws(() => submitPotion(game, seer, phaseId, 'save'), /無法用藥/);
  assert.throws(() => submitPotion(game, witch, phaseId, 'poison', witch.id), /可下毒/);
  submitPotion(game, witch, phaseId, 'poison', wolves[0].id);
  submitPotion(game, witch, phaseId, 'save');
  assert.equal(game.phase, 'witch');
  advancePhase(game);
  assert.equal(witch.alive, true);
  assert.equal(wolves[0].alive, true);
  assert.deepEqual(witch.potions, { save: false, poison: true });

  advancePhase(game);
  advancePhase(game);
  const victim = players.find(({ role }) => role === 'villager');
  endWolfActions(game, wolves, seer, victim.id);
  assert.equal(viewFor(game, witch).you.action.attackedId, null);
  assert.throws(() => submitPotion(game, witch, game.phaseId, 'save'), /解藥/);
  submitPotion(game, witch, game.phaseId, 'poison', wolves[0].id);
  advancePhase(game);
  assert.equal(victim.alive, false);
  assert.equal(wolves[0].alive, false);
  assert.deepEqual(witch.potions, { save: false, poison: false });

  advancePhase(game);
  advancePhase(game);
  endWolfActions(game, wolves, seer);
  assert.equal(viewFor(game, witch).you.action, null);
  assert.throws(() => submitPotion(game, witch, game.phaseId, 'poison', wolves[1].id), /無法用藥/);
});

test('解藥目標離開時，女巫可以改用其他行動', () => {
  const { game, players, witch, wolves, seer } = advancedRoom();
  const victim = players.find(({ role }) => role === 'villager');
  endWolfActions(game, wolves, seer, victim.id);
  submitPotion(game, witch, game.phaseId, 'save');
  removePlayer(game, victim);
  assert.equal(viewFor(game, witch).you.action.potion, null);
  assert.equal(viewFor(game, witch).you.action.attackedId, null);
  advancePhase(game);
  assert.equal(witch.potions.save, true);
});

test('獵人被放逐時，反擊結算後才判定狼人數是否達到勝利門檻', () => {
  const { game, players, hunter, wolves, seer } = advancedRoom();
  endWolfActions(game, wolves, seer);
  advancePhase(game);
  for (const player of players.filter(({ role }) => role === 'villager')) removePlayer(game, player);
  beginVote(game, players.find(({ id }) => id === game.hostId), game.phaseId);
  const voteId = game.phaseId;
  for (const player of players.filter(({ alive }) => alive)) {
    submitMove(game, player, voteId, player === hunter ? null : hunter.id);
  }

  assert.equal(hunter.alive, false);
  assert.equal(game.phase, 'last-words');
  assert.equal(game.winner, null);
  assert.equal(viewFor(game, hunter).you.action, null);
  advancePhase(game);
  assert.equal(game.phase, 'hunter');
  assert.equal(game.winner, null);
  assert.equal(viewFor(game, hunter).you.action.kind, 'hunter');
  assert.equal(viewFor(game, seer).you.action, null);
  assert.throws(() => submitMove(game, hunter, voteId, wolves[0].id), /階段已切換/);

  submitMove(game, hunter, game.phaseId, wolves[0].id);
  assert.equal(wolves[0].alive, false);
  assert.equal(game.winner, null);
  assert.equal(game.phase, 'night');
  assert.equal(game.round, 2);
});

test('中毒出局的獵人可反擊，倒數結束自動回到白天', () => {
  const { game, witch, hunter, wolves, seer } = advancedRoom();
  endWolfActions(game, wolves, seer);
  submitPotion(game, witch, game.phaseId, 'poison', hunter.id);
  advancePhase(game);
  assert.equal(game.phase, 'hunter');
  assert.equal(viewFor(game, hunter).you.action.kind, 'hunter');
  advancePhase(game);
  assert.equal(game.phase, 'discussion');
  assert.equal(game.round, 1);
  assert.equal(viewFor(game, hunter).you.action, null);
  assert.equal(seer.alive, true);
});

test('固定板子依所選人數和角色發牌', () => {
  const cases = [
    ['six-guard', 6, { wolf: 2, seer: 1, guard: 1, villager: 2 }],
    ['six-hunter', 6, { wolf: 2, seer: 1, hunter: 1, villager: 2 }],
    ['eight-knight', 8, { wolf: 3, seer: 1, guard: 1, knight: 1, villager: 2 }],
    ['nine-classic', 9, { wolf: 3, seer: 1, witch: 1, hunter: 1, villager: 3 }],
    ['ten-classic', 10, { wolf: 3, seer: 1, witch: 1, hunter: 1, villager: 4 }],
    ['ten-fool', 10, { wolf: 3, seer: 1, witch: 1, hunter: 1, fool: 1, villager: 3 }],
    ['twelve-classic', 12, { wolf: 4, seer: 1, witch: 1, hunter: 1, fool: 1, villager: 4 }],
    ['wolf-beauty-knight', 12, { wolf: 3, 'wolf-beauty': 1, seer: 1, witch: 1, knight: 1, guard: 1, villager: 4 }],
    ['gargoyle-gravekeeper', 12, { wolf: 3, gargoyle: 1, seer: 1, witch: 1, hunter: 1, gravekeeper: 1, villager: 4 }],
    ['snow-hidden-wolf', 12, { wolf: 2, 'snow-wolf': 1, 'hidden-wolf': 1, seer: 1, witch: 1, hunter: 1, knight: 1, villager: 4 }],
    ['fourteen-snow-knight', 14, { wolf: 3, 'snow-wolf': 1, seer: 1, witch: 1, hunter: 1, guard: 1, knight: 1, villager: 5 }],
    ['fifteen-king-hidden', 15, { wolf: 3, 'wolf-king': 1, 'hidden-wolf': 1, seer: 1, witch: 1, hunter: 1, guard: 1, silencer: 1, villager: 5 }],
    ['sixteen-wolf-pack', 16, { wolf: 2, 'white-wolf-king': 1, 'snow-wolf': 1, 'hidden-wolf': 1, seer: 1, witch: 1, hunter: 1, guard: 1, knight: 1, 'bear-tamer': 1, villager: 5 }],
  ];
  for (const [mode, size, expected] of cases) {
    const { game, host } = makeRoom(1);
    setMode(game, host, game.phaseId, mode);
    for (let index = 1; index < size; index++) addPlayer(game, `新玩家 ${index}`).connected = true;
    assert.throws(() => addPlayer(game, '額外座位'), /座位已滿/);
    game.players.at(-1).connected = false;
    assert.throws(() => startGame(game, host, game.phaseId), new RegExp(`正好 ${size}`));
    game.players.at(-1).connected = true;
    startGame(game, host, game.phaseId);
    const dealt = {};
    for (const { role } of game.players) dealt[role] = (dealt[role] ?? 0) + 1;
    assert.deepEqual(dealt, expected);
  }
});

test('自訂板子檢查陣營、角色上限及現有座位', () => {
  const { game, host, players } = makeRoom(6);
  const setCustom = (roles) => setMode(game, host, game.phaseId, 'custom', roles);
  assert.throws(() => setMode(game, players[1], game.phaseId, 'custom', { wolf: 1, villager: 5 }), /只有房主/);
  assert.throws(() => setCustom({ villager: 6 }), /至少需要 1 張狼人陣營牌/);
  assert.throws(() => setCustom({ wolf: 3, villager: 3 }), /狼人須少於/);
  assert.throws(() => setCustom({ wolf: 1, 'wolf-beauty': 1, gargoyle: 1, villager: 3 }), /狼人須少於/);
  assert.throws(() => setCustom({ gargoyle: 2, villager: 4 }), /石像鬼最多配置 1 張/);
  assert.throws(() => setCustom({ wolf: 1, knight: 2, villager: 3 }), /騎士最多配置 1 張/);
  assert.throws(() => setCustom({ wolf: 1, other: 1, villager: 4 }), /無法辨識的角色/);
  assert.throws(() => setCustom({ wolf: 1, villager: 3 }), /已有 6 人入座/);
  assert.equal(viewFor(game, host).mode, 'basic');

  const roles = { wolf: 1, guard: 1, knight: 1, villager: 3 };
  setCustom(roles);
  assert.deepEqual(viewFor(game, players[1]).customRoles, roles);
  startGame(game, host, game.phaseId);
  assert.equal(players.filter(({ role }) => role === 'knight').length, 1);
  assert.equal(players.filter(({ role }) => role === 'guard').length, 1);
});

test('狼美人可分別襲擊與魅惑，狼隊看不到魅惑且陪同出局的獵人無法反擊', () => {
  const { game, host, players } = makeRoom(6);
  setMode(game, host, game.phaseId, 'custom', { wolf: 1, 'wolf-beauty': 1, hunter: 1, villager: 3 });
  startGame(game, host, game.phaseId);
  finishDeal(game);
  const beauty = players.find(({ role }) => role === 'wolf-beauty');
  const wolf = players.find(({ role }) => role === 'wolf');
  const hunter = players.find(({ role }) => role === 'hunter');
  const villager = players.find(({ role }) => role === 'villager');
  const firstNight = game.phaseId;
  assert.ok(viewFor(game, wolf).you.team.includes(beauty.id));
  assert.equal(viewFor(game, beauty).you.channel, 'wolf');
  assert.throws(() => submitMove(game, wolf, firstNight, villager.id, 'night-skill'), /無法執行/);
  postMessage(game, beauty, 'wolf', '狼隊訊息', firstNight);
  assert.equal(viewFor(game, wolf).messages.at(-1).message, '狼隊訊息');
  assert.deepEqual(viewFor(game, villager).messages, []);

  submitMove(game, beauty, firstNight, villager.id, 'night-skill');
  assert.equal(viewFor(game, beauty).you.nightSkill.targetId, villager.id);
  assert.equal(viewFor(game, wolf).you.nightSkill, null);
  assert.deepEqual(viewFor(game, wolf).you.teamMoves, []);
  submitMove(game, beauty, firstNight, null);
  assert.deepEqual(viewFor(game, wolf).you.teamMoves, [{ id: beauty.id, targetId: null }]);
  submitMove(game, wolf, firstNight, null);
  assert.equal(game.phase, 'discussion');
  assert.equal(viewFor(game, beauty).you.charmedPlayerId, villager.id);
  assert.equal(viewFor(game, wolf).you.charmedPlayerId, undefined);

  beginVote(game, host, game.phaseId);
  advancePhase(game);
  const nextNight = game.phaseId;
  assert.throws(() => submitMove(game, beauty, nextNight, villager.id, 'night-skill'), /可指定的玩家/);
  submitMove(game, beauty, nextNight, hunter.id, 'night-skill');
  submitMove(game, beauty, nextNight, null);
  submitMove(game, wolf, nextNight, null);
  beginVote(game, host, game.phaseId);
  submitMove(game, villager, game.phaseId, beauty.id);
  advancePhase(game);
  assert.equal(game.phase, 'last-words');
  assert.equal(game.lastWordsPlayerId, beauty.id);
  assert.equal(hunter.alive, false);
  finishLastWords(game, beauty, game.phaseId);
  assert.equal(game.phase, 'night');
  assert.equal(viewFor(game, hunter).you.action, null);
});

test('騎士決鬥找出狼美人時，魅惑對象留在場上', () => {
  const { game, host, players } = makeRoom(5);
  setMode(game, host, game.phaseId, 'custom', { 'wolf-beauty': 1, knight: 1, villager: 3 });
  startGame(game, host, game.phaseId);
  finishDeal(game);
  const beauty = players.find(({ role }) => role === 'wolf-beauty');
  const knight = players.find(({ role }) => role === 'knight');
  const target = players.find(({ role }) => role === 'villager');
  submitMove(game, beauty, game.phaseId, target.id, 'night-skill');
  submitMove(game, beauty, game.phaseId, null);
  submitMove(game, knight, game.phaseId, beauty.id);
  assert.equal(beauty.alive, false);
  assert.equal(knight.alive, true);
  assert.equal(target.alive, true);
  assert.equal(game.winner, 'village');
});

test('狼美人被毒出局時先結算魅惑，再判定勝負', () => {
  const { game, host, players } = makeRoom(5);
  setMode(game, host, game.phaseId, 'custom', { 'wolf-beauty': 1, witch: 1, hunter: 1, villager: 2 });
  startGame(game, host, game.phaseId);
  finishDeal(game);
  const beauty = players.find(({ role }) => role === 'wolf-beauty');
  const witch = players.find(({ role }) => role === 'witch');
  const hunter = players.find(({ role }) => role === 'hunter');
  submitMove(game, beauty, game.phaseId, hunter.id, 'night-skill');
  submitMove(game, beauty, game.phaseId, null);
  submitPotion(game, witch, game.phaseId, 'poison', beauty.id);
  advancePhase(game);
  assert.equal(beauty.alive, false);
  assert.equal(hunter.alive, false);
  assert.equal(game.phase, 'finished');
  assert.equal(game.winner, 'village');
});

test('石像鬼私下查驗，接手襲擊後仍可查驗，守墓人只得知白天放逐者的陣營', () => {
  const { game, host, players } = makeRoom(6);
  setMode(game, host, game.phaseId, 'custom', { wolf: 1, gargoyle: 1, seer: 1, gravekeeper: 1, villager: 2 });
  startGame(game, host, game.phaseId);
  finishDeal(game);
  const wolf = players.find(({ role }) => role === 'wolf');
  const gargoyle = players.find(({ role }) => role === 'gargoyle');
  const seer = players.find(({ role }) => role === 'seer');
  const keeper = players.find(({ role }) => role === 'gravekeeper');
  const villager = players.find(({ role }) => role === 'villager');
  const firstNight = game.phaseId;
  assert.equal(viewFor(game, gargoyle).you.action, null);
  assert.deepEqual(viewFor(game, gargoyle).you.team, []);
  assert.ok(viewFor(game, wolf).you.action.targets.includes(gargoyle.id));
  assert.deepEqual(viewFor(game, wolf).you.team, [wolf.id]);
  assert.deepEqual(viewFor(game, keeper).you.visions, []);
  postMessage(game, wolf, 'wolf', '只有狼隊可見', firstNight);
  assert.deepEqual(viewFor(game, gargoyle).messages, []);
  assert.throws(() => postMessage(game, gargoyle, 'wolf', '加入狼隊', firstNight), /無法在此頻道/);
  submitMove(game, gargoyle, firstNight, keeper.id, 'night-skill');
  submitMove(game, wolf, firstNight, null);
  submitMove(game, seer, firstNight, gargoyle.id);
  assert.deepEqual(viewFor(game, gargoyle).you.visions, [{ round: 1, name: keeper.name, role: 'gravekeeper' }]);
  assert.deepEqual(viewFor(game, seer).you.visions, [{ round: 1, name: gargoyle.name, wolf: true }]);

  beginVote(game, host, game.phaseId);
  submitMove(game, seer, game.phaseId, wolf.id);
  advancePhase(game);
  finishLastWords(game, wolf, game.phaseId);
  assert.equal(game.winner, null);
  const exileResult = { round: 1, name: wolf.name, wolf: true };
  assert.deepEqual(viewFor(game, keeper).you.visions, [exileResult]);
  assert.deepEqual(viewFor(game, villager).you.visions, []);
  assert.equal(viewFor(game, gargoyle).you.action.kind, 'wolf');
  assert.equal(viewFor(game, gargoyle).you.nightSkill.kind, 'inspect');

  const nextNight = game.phaseId;
  submitMove(game, gargoyle, nextNight, seer.id, 'night-skill');
  submitMove(game, gargoyle, nextNight, villager.id);
  submitMove(game, seer, nextNight, null);
  assert.equal(villager.alive, false);
  assert.deepEqual(viewFor(game, gargoyle).you.visions.at(-1), { round: 2, name: seer.name, role: 'seer' });
  beginVote(game, host, game.phaseId);
  advancePhase(game);
  assert.deepEqual(viewFor(game, keeper).you.visions, [exileResult]);
});

test('最後一個同伴離席時，石像鬼先前提交的查驗仍是查驗', () => {
  const { game, host, players } = makeRoom(5);
  setMode(game, host, game.phaseId, 'custom', { wolf: 1, gargoyle: 1, villager: 3 });
  startGame(game, host, game.phaseId);
  finishDeal(game);
  const wolf = players.find(({ role }) => role === 'wolf');
  const gargoyle = players.find(({ role }) => role === 'gargoyle');
  const villager = players.find(({ role }) => role === 'villager');
  const night = game.phaseId;
  submitMove(game, gargoyle, night, villager.id, 'night-skill');
  removePlayer(game, wolf);
  assert.equal(game.phase, 'night');
  assert.equal(viewFor(game, gargoyle).you.action.submitted, false);
  assert.equal(viewFor(game, gargoyle).you.nightSkill.targetId, villager.id);
  submitMove(game, gargoyle, night, null);
  assert.equal(game.phase, 'discussion');
  assert.equal(villager.alive, true);
  assert.equal(viewFor(game, gargoyle).you.visions.at(-1).role, 'villager');
});

test('自訂局守衛先抵擋狼襲，再交給女巫用藥', () => {
  const { game, host, players } = makeRoom(6);
  setMode(game, host, game.phaseId, 'custom', { wolf: 2, witch: 1, guard: 1, villager: 2 });
  startGame(game, host, game.phaseId);
  finishDeal(game);
  const guard = players.find(({ role }) => role === 'guard');
  const witch = players.find(({ role }) => role === 'witch');
  const wolves = players.filter(({ role }) => role === 'wolf');
  for (const wolf of wolves) submitMove(game, wolf, game.phaseId, witch.id);
  submitMove(game, guard, game.phaseId, witch.id);
  assert.equal(game.phase, 'witch');
  assert.equal(viewFor(game, witch).you.action.attackedId, null);
  assert.throws(() => submitPotion(game, witch, game.phaseId, 'save'), /沒有可救/);
  advancePhase(game);
  assert.equal(witch.alive, true);
  assert.equal(witch.potions.save, true);
});

function startKnightDiscussion() {
  const { game, host, players } = makeRoom(8);
  setMode(game, host, game.phaseId, 'eight-knight');
  startGame(game, host, game.phaseId);
  finishDeal(game);
  advancePhase(game);
  return { game, host, players, knight: players.find(({ role }) => role === 'knight') };
}

test('騎士決鬥找出狼人後公開身分並進入下一夜', () => {
  const { game, players, knight } = startKnightDiscussion();
  const wolf = players.find(({ role }) => role === 'wolf');
  assert.equal(viewFor(game, knight).you.action.kind, 'knight');
  assert.equal(viewFor(game, wolf).you.action, null);
  assert.throws(() => submitMove(game, knight, game.phaseId, null), /選擇一位/);
  submitMove(game, knight, game.phaseId, wolf.id);
  assert.equal(wolf.alive, false);
  assert.equal(knight.alive, true);
  assert.equal(game.phase, 'night');
  assert.equal(game.round, 2);
  assert.equal(viewFor(game, wolf).players.find(({ id }) => id === knight.id).role, 'knight');
  advancePhase(game);
  assert.equal(viewFor(game, knight).you.action, null);
});

test('騎士選中村民陣營時，騎士出局且仍在討論', () => {
  const { game, players, knight } = startKnightDiscussion();
  const villager = players.find(({ role }) => role === 'villager');
  submitMove(game, knight, game.phaseId, villager.id);
  assert.equal(villager.alive, true);
  assert.equal(knight.alive, false);
  assert.equal(game.phase, 'discussion');
  assert.equal(viewFor(game, villager).players.find(({ id }) => id === villager.id).role, undefined);
});

test('目前發言的騎士出局後由下一個座位接手', () => {
  const { game, host, players } = makeRoom(8);
  setMode(game, host, game.phaseId, 'eight-knight');
  setDiscussion(game, host, game.phaseId, 'turns', 30);
  startGame(game, host, game.phaseId);
  finishDeal(game);
  advancePhase(game);
  const knightIndex = players.findIndex(({ role }) => role === 'knight');
  const knight = players[knightIndex];
  const villager = players.find(({ role }) => role === 'villager');
  for (let index = 0; index < knightIndex; index++) advancePhase(game);

  assert.equal(viewFor(game, host).speech.playerId, knight.id);
  submitMove(game, knight, game.phaseId, villager.id);
  assert.equal(knight.alive, false);
  const next = players[knightIndex + 1];
  if (next) assert.equal(viewFor(game, host).speech.playerId, next.id);
  else assert.equal(game.phase, 'vote');
});

test('愚者首次免於放逐，之後不計入投票進度', () => {
  const { game, host, players } = makeRoom(5);
  setMode(game, host, game.phaseId, 'custom', { wolf: 1, fool: 1, villager: 3 });
  startGame(game, host, game.phaseId);
  finishDeal(game);
  const fool = players.find(({ role }) => role === 'fool');
  advancePhase(game);
  advancePhase(game);
  const vote = game.phaseId;
  for (const player of players) submitMove(game, player, vote, player === fool ? null : fool.id);
  assert.equal(fool.alive, true);
  assert.equal(viewFor(game, host).players.find(({ id }) => id === fool.id).role, 'fool');
  assert.equal(game.lastWordsPlayerId, null);
  assert.match(viewFor(game, host).voteHistory[0].outcome, /免於放逐/);

  advancePhase(game);
  advancePhase(game);
  assert.equal(viewFor(game, fool).you.channel, 'village');
  assert.equal(viewFor(game, fool).you.action, null);
  assert.equal(viewFor(game, host).voterCount, 4);
  const nextVote = game.phaseId;
  for (const player of players.filter((member) => member !== fool)) submitMove(game, player, nextVote, fool.id);
  assert.equal(fool.alive, false);
  assert.equal(game.lastWordsPlayerId, fool.id);
  assert.equal(viewFor(game, host).voteHistory[1].ballots.length, 4);
  advancePhase(game);
  assert.equal(game.phase, 'night');
});

test('發言不限時由發言者或房主推進，離線的玩家仍保有發言機會', () => {
  const { game, players, host } = makeRoom(6);
  assert.throws(() => setDiscussion(game, host, game.phaseId, 'turns', 30, 'yes'), /是否限時/);
  setDiscussion(game, host, game.phaseId, 'turns', 30, true);
  startGame(game, host, game.phaseId);
  finishDeal(game);
  assert.ok(game.deadline);
  players[1].connected = false;
  advancePhase(game);
  assert.equal(game.phase, 'discussion');
  assert.equal(game.deadline, null);
  assert.throws(() => finishSpeech(game, players[2], game.phaseId), /其他玩家發言/);
  finishSpeech(game, host, game.phaseId);
  assert.equal(viewFor(game, host).speech.playerId, players[1].id);
  finishSpeech(game, host, game.phaseId);
  assert.equal(viewFor(game, host).speech.playerId, players[2].id);

  beginVote(game, host, game.phaseId);
  assert.ok(game.deadline);
  const target = players.find((player) => player !== host && player.role === 'villager');
  submitMove(game, players.find((player) => player !== target), game.phaseId, target.id);
  advancePhase(game);
  assert.equal(game.phase, 'last-words');
  assert.equal(game.deadline, null);
  const other = players.find((player) => player !== host && player !== target);
  assert.throws(() => finishLastWords(game, other, game.phaseId), /只有被放逐/);
  finishLastWords(game, host, game.phaseId);
  assert.notEqual(game.phase, 'last-words');
});

test('限時局的房主不能替其他人結束發言', () => {
  const { game, host, players } = makeRoom(4);
  setDiscussion(game, host, game.phaseId, 'turns', 30);
  startGame(game, host, game.phaseId);
  finishDeal(game);
  advancePhase(game);
  finishSpeech(game, host, game.phaseId);
  assert.equal(viewFor(game, host).speech.playerId, players[1].id);
  assert.throws(() => finishSpeech(game, host, game.phaseId), /其他玩家發言/);
});

function tableRoom(count, mode) {
  const game = createGame('ABCD23', true);
  const { narrator } = game;
  narrator.connected = true;
  setMode(game, narrator, game.phaseId, mode);
  const players = Array.from({ length: count }, (_, index) => addPlayer(game, `玩家 ${index + 1}`));
  for (const player of players) player.connected = true;
  startGame(game, narrator, game.phaseId);
  finishDeal(game);
  return { game, narrator, players, role: (name) => players.find((player) => player.role === name) };
}

function goTo(game, step) {
  for (let guard = 0; viewFor(game, game.narrator).nightStep !== step; guard++) {
    assert.ok(guard < 12, `沒有叫到 ${step}`);
    advancePhase(game);
  }
}

test('主機當天神時不占座位，由主機控制流程，玩家看不到房主操作', () => {
  const game = createGame('ABCD23', true);
  const { narrator } = game;
  narrator.connected = true;
  const players = ['甲', '乙', '丙', '丁'].map((name) => addPlayer(game, name));
  for (const player of players) player.connected = true;
  assert.equal(game.hostId, narrator.id);
  assert.equal(viewFor(game, narrator).players.length, 4);
  assert.throws(() => startGame(game, players[0], game.phaseId), /只有房主/);
  startGame(game, narrator, game.phaseId);
  assert.equal(game.players.length, 4);
  assert.equal(game.deadline, null);
  assert.throws(() => advanceTable(game, players[0], game.phaseId), /只有房主/);
  advanceTable(game, narrator, game.phaseId);
  assert.equal(game.phase, 'night');
  assert.throws(() => advanceTable(game, narrator, game.phaseId), /不適用/);

  narrator.connected = false;
  narrator.away = true;
  chooseHost(game);
  assert.equal(game.hostId, players[0].id);
  narrator.connected = true;
  narrator.away = false;
  chooseHost(game);
  assert.equal(game.hostId, narrator.id);
});

test('主機當天神時依序叫角色，只有被叫到的人能行動', () => {
  const { game, narrator, players, role } = tableRoom(12, 'wolf-beauty-knight');
  assert.deepEqual(viewFor(game, narrator).nightSteps, ['close', 'guard', 'wolf', 'wolf-beauty', 'seer', 'witch']);
  assert.ok(players.every((player) => !viewFor(game, player).you.action && !viewFor(game, player).you.nightSkill));
  const seer = role('seer');
  const wolves = players.filter((player) => ['wolf', 'wolf-beauty'].includes(player.role));
  assert.throws(() => submitMove(game, seer, game.phaseId, wolves[0].id), /目前無法執行/);

  goTo(game, 'wolf');
  assert.throws(() => submitMove(game, seer, game.phaseId, wolves[0].id), /目前無法執行/);
  assert.throws(() => submitMove(game, role('wolf-beauty'), game.phaseId, seer.id, 'night-skill'), /目前無法執行/);
  const victim = role('villager');
  for (const wolf of wolves) submitMove(game, wolf, game.phaseId, victim.id);
  assert.equal(viewFor(game, narrator).nightStep, 'wolf');

  goTo(game, 'seer');
  submitMove(game, seer, game.phaseId, wolves[0].id);
  assert.deepEqual(viewFor(game, seer).you.visions, [{ round: 1, name: wolves[0].name, wolf: true }]);
  assert.throws(() => submitMove(game, seer, game.phaseId, victim.id), /已經查驗過/);

  goTo(game, 'witch');
  assert.equal(viewFor(game, role('witch')).you.action.attackedId, victim.id);
  submitPotion(game, role('witch'), game.phaseId, 'skip');
  advancePhase(game);
  assert.equal(game.phase, 'dawn');
  assert.match(game.note, new RegExp(victim.name));
  assert.equal(seer.visions.length, 1);
  advanceTable(game, narrator, game.phaseId);
  assert.equal(game.phase, 'discussion');
  assert.ok(game.speech);
});

test('主機和其他玩家的畫面不會透露誰在行動、剩餘時間或誰已出局', () => {
  const { game, narrator, players, role } = tableRoom(9, 'nine-classic');
  goTo(game, 'seer');
  const seer = role('seer');
  const others = players.filter((player) => player !== seer);
  const hidden = (viewer) => {
    const { deadline, pausedRemainingMs, players: seats, you } = viewFor(game, viewer);
    return { deadline, pausedRemainingMs, roles: seats.map((seat) => seat.role), action: you.action };
  };
  const before = [narrator, ...others].map(hidden);
  assert.ok(viewFor(game, seer).deadline);
  assert.ok(before.every(({ deadline, action, roles }) => deadline === null && action === null && roles.every((id) => !id)));
  submitMove(game, seer, game.phaseId, others[0].id);
  assert.deepEqual([narrator, ...others].map(hidden), before);

  setPaused(game, narrator, game.phaseId, true);
  assert.equal(viewFor(game, narrator).pausedRemainingMs, 0);
  setPaused(game, narrator, game.phaseId, false);
  assert.ok(game.deadline > Date.now());

  seer.alive = false;
  goTo(game, 'witch');
  for (let guard = 0; game.phase !== 'night'; guard++) {
    assert.ok(guard < 40);
    advancePhase(game);
  }
  assert.ok(viewFor(game, narrator).nightSteps.includes('seer'));
  goTo(game, 'seer');
  assert.ok(game.deadline);
});

test('主機公布投票結果後才進入遺言，平手時才輪到候選人發言', () => {
  const { game, narrator, players } = tableRoom(6, 'six-guard');
  while (game.phase !== 'dawn') advancePhase(game);
  advanceTable(game, narrator, game.phaseId);
  beginVote(game, narrator, game.phaseId);
  const [first, second] = players;
  submitMove(game, first, game.phaseId, second.id);
  submitMove(game, second, game.phaseId, first.id);
  advancePhase(game);
  assert.equal(game.phase, 'verdict');
  assert.equal(viewFor(game, narrator).voteHistory.length, 1);
  advanceTable(game, narrator, game.phaseId);
  assert.equal(game.phase, 'tie-speech');
  advanceTable(game, narrator, game.phaseId);
  advanceTable(game, narrator, game.phaseId);
  assert.equal(game.phase, 'vote');
  const target = players.slice(0, 2).find(({ role }) => role !== 'wolf') ?? first;
  submitMove(game, players[2], game.phaseId, target.id);
  advancePhase(game);
  assert.equal(game.phase, 'verdict');
  removePlayer(game, players[5]);
  assert.equal(game.phase, 'verdict');
  advanceTable(game, narrator, game.phaseId);
  assert.equal(game.lastWordsPlayerId, target.id);
});

test('夜裡出局的獵人在天亮公布後才反擊', () => {
  const { game, narrator, players, role } = tableRoom(6, 'six-hunter');
  goTo(game, 'wolf');
  for (const wolf of players.filter((player) => player.role === 'wolf')) submitMove(game, wolf, game.phaseId, role('hunter').id);
  while (game.phase !== 'dawn') advancePhase(game);
  assert.equal(viewFor(game, role('hunter')).you.action, null);
  advanceTable(game, narrator, game.phaseId);
  assert.equal(game.phase, 'hunter');
  assert.equal(viewFor(game, role('hunter')).you.action.kind, 'hunter');
});

test('旁白依序唸出閉眼、睜眼和結果，不重複已公布的內容', () => {
  const { game, narrator, players, role } = tableRoom(6, 'six-hunter');
  const say = (move) => {
    const before = viewFor(game, narrator);
    move();
    return linesFor(before, viewFor(game, narrator)).map(({ text }) => text);
  };
  const next = () => say(() => advancePhase(game));
  assert.deepEqual(linesFor(null, viewFor(game, narrator)), []);
  assert.deepEqual(next(), ['狼人請睜眼。請確認隊友，並選擇今晚要襲擊的人。']);
  const hunter = role('hunter');
  for (const wolf of players.filter((player) => player.role === 'wolf')) {
    assert.deepEqual(say(() => submitMove(game, wolf, game.phaseId, hunter.id)), []);
  }
  assert.deepEqual(say(() => setPaused(game, narrator, game.phaseId, true)), []);
  assert.deepEqual(say(() => setPaused(game, narrator, game.phaseId, false)), ['狼人請睜眼。請確認隊友，並選擇今晚要襲擊的人。']);
  assert.deepEqual(next(), ['狼人請閉眼。', '預言家請睜眼。請選擇今晚要查驗的人。']);
  assert.deepEqual(next(), ['預言家請閉眼。', '天亮了，請大家睜眼。', `昨夜，${hunter.name} 出局。`]);
  assert.deepEqual(next(), ['獵人出局。請在手機上決定是否反擊。']);
  const target = role('villager');
  const spoken = say(() => submitMove(game, hunter, game.phaseId, target.id));
  assert.equal(spoken[0], `獵人反擊，${target.name} 出局。`);
});

test('輪流發言從昨夜被狼殺死者的下一位開始，沒有狼刀時從第一個座位開始', () => {
  const night = (attack, poison = null, save = false) => {
    const { game, players, host } = makeRoom(9);
    setMode(game, host, game.phaseId, 'nine-classic');
    setDiscussion(game, host, game.phaseId, 'turns', 30);
    startGame(game, host, game.phaseId);
    const roles = ['villager', 'wolf', 'wolf', 'witch', 'villager', 'wolf', 'seer', 'hunter', 'villager'];
    players.forEach((player, seat) => {
      player.role = roles[seat];
      player.potions = player.role === 'witch' ? { save: true, poison: true } : null;
    });
    finishDeal(game);
    if (attack !== null) submitMove(game, players[1], game.phaseId, players[attack].id);
    advancePhase(game);
    if (save) submitPotion(game, players[3], game.phaseId, 'save');
    if (poison !== null) submitPotion(game, players[3], game.phaseId, 'poison', players[poison].id);
    advancePhase(game);
    return { game, players };
  };
  const order = ({ game, players }) => game.speech.order.map((id) => players.findIndex((player) => player.id === id));

  assert.deepEqual(order(night(4)), [5, 6, 7, 8, 0, 1, 2, 3]);
  assert.deepEqual(order(night(8)), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(order(night(4, 5)), [6, 7, 8, 0, 1, 2, 3]);
  assert.deepEqual(order(night(4, 0)), [5, 6, 7, 8, 1, 2, 3]);
  assert.deepEqual(order(night(null, 4)), [0, 1, 2, 3, 5, 6, 7, 8]);
  assert.deepEqual(order(night(4, null, true)), [0, 1, 2, 3, 4, 5, 6, 7, 8]);

  const shot = night(7);
  assert.equal(shot.game.phase, 'hunter');
  submitMove(shot.game, shot.players[7], shot.game.phaseId, shot.players[8].id);
  assert.deepEqual(order(shot), [0, 1, 2, 3, 4, 5, 6]);
});

// Seats: 0-2 wolves, 3 wolf king, 4 seer, 5 witch, 6 hunter, 7 silencer, 8-11 villagers.
function wolfKingRoom() {
  return boardRoom('wolf-king-silencer',
    ['wolf', 'wolf', 'wolf', 'wolf-king', 'seer', 'witch', 'hunter', 'silencer', 'villager', 'villager', 'villager', 'villager']);
}

function bearRoom() {
  return boardRoom('bear-white-wolf',
    ['wolf', 'wolf', 'villager', 'bear-tamer', 'villager', 'wolf', 'white-wolf-king', 'seer', 'witch', 'guard', 'villager', 'villager']);
}

function boardRoom(mode, roles) {
  const { game, players, host } = makeRoom(10);
  setMode(game, host, game.phaseId, mode);
  while (players.length < roles.length) players.push(addPlayer(game, `玩家 ${players.length + 1}`));
  for (const player of players) player.connected = true;
  setDiscussion(game, host, game.phaseId, 'turns', 30);
  startGame(game, host, game.phaseId);
  players.forEach((player, seat) => {
    player.role = roles[seat];
    player.potions = player.role === 'witch' ? { save: true, poison: true } : null;
  });
  finishDeal(game);
  return { game, host, players };
}

function exile(game, host, target) {
  beginVote(game, host, game.phaseId);
  submitMove(game, game.players.find((player) => player.alive && player !== target), game.phaseId, target.id);
  advancePhase(game);
  assert.equal(game.phase, 'last-words');
  finishLastWords(game, target, game.phaseId);
}

test('黑狼王和狼隊一起襲擊，被放逐後可帶走一人，被帶走的獵人能再反擊', () => {
  const { game, host, players } = wolfKingRoom();
  const [wolf, , , king, , , hunter, , villager, other] = players;
  assert.deepEqual(viewFor(game, king).you.team, players.slice(0, 4).map(({ id }) => id));
  assert.throws(() => submitMove(game, king, game.phaseId, wolf.id), /可指定的玩家/);
  submitMove(game, king, game.phaseId, villager.id);
  advancePhase(game);
  advancePhase(game);
  assert.equal(villager.alive, false);

  exile(game, host, king);
  assert.equal(game.phase, 'hunter');
  assert.deepEqual(viewFor(game, other).avenger, { playerId: king.id, role: 'wolf-king' });
  assert.equal(viewFor(game, king).you.action.kind, 'hunter');
  assert.equal(viewFor(game, hunter).you.action, null);
  const before = viewFor(game, other);
  submitMove(game, king, game.phaseId, hunter.id);
  assert.equal(game.phase, 'hunter');
  assert.deepEqual(viewFor(game, other).avenger, { playerId: hunter.id, role: 'hunter' });
  assert.deepEqual(linesFor(before, viewFor(game, other)).map(({ text }) => text),
    [`黑狼王反擊，${hunter.name} 出局。`, '獵人出局。請在手機上決定是否反擊。']);
  submitMove(game, hunter, game.phaseId, wolf.id);
  assert.equal(wolf.alive, false);
  assert.equal(game.phase, 'night');
  assert.equal(viewFor(game, other).avenger, null);
});

test('獵人和黑狼王同一夜出局時依序反擊，離場的人不再反擊', () => {
  for (const leaves of [false, true]) {
    const { game, players } = wolfKingRoom();
    const [wolf, , , king, , witch, hunter, , villager] = players;
    submitMove(game, wolf, game.phaseId, hunter.id);
    advancePhase(game);
    submitPotion(game, witch, game.phaseId, 'poison', king.id);
    advancePhase(game);
    assert.equal(game.hunterTurn.playerId, king.id);
    if (leaves) removePlayer(game, hunter);
    submitMove(game, king, game.phaseId, villager.id);
    if (!leaves) {
      assert.equal(game.hunterTurn.playerId, hunter.id);
      submitMove(game, hunter, game.phaseId, null);
    }
    assert.equal(villager.alive, false);
    assert.equal(game.phase, 'discussion');
  }
});

test('黑狼王是最後一狼時，反擊結束後才判定勝負', () => {
  const { game, host, players } = wolfKingRoom();
  advancePhase(game);
  advancePhase(game);
  for (const wolf of players.slice(0, 3)) wolf.alive = false;
  exile(game, host, players[3]);
  assert.equal(game.winner, null);
  submitMove(game, players[3], game.phaseId, null);
  assert.equal(game.winner, 'village');
});

test('禁言長老的對象天亮後公布，當天跳過發言但仍可投票，也不能連續兩晚選同一人', () => {
  const { game, host, players } = wolfKingRoom();
  const [wolf, , , , seer, , , silencer, villager, target] = players;
  assert.throws(() => submitMove(game, silencer, game.phaseId, silencer.id), /可指定的玩家/);
  submitMove(game, silencer, game.phaseId, target.id);
  advancePhase(game);
  assert.equal(game.phase, 'witch');
  assert.equal(viewFor(game, target).silencedPlayerId, null);
  assert.equal(viewFor(game, seer).you.lastSilenced, null);
  advancePhase(game);
  assert.equal(viewFor(game, seer).silencedPlayerId, target.id);
  assert.match(game.note, new RegExp(`${target.name} 今天被禁言。$`));
  assert.equal(game.speech.order.length, 11);
  assert.ok(!game.speech.order.includes(target.id));

  beginVote(game, host, game.phaseId);
  assert.equal(viewFor(game, target).you.channel, null);
  assert.equal(viewFor(game, seer).you.channel, 'village');
  submitMove(game, target, game.phaseId, villager.id);
  submitMove(game, villager, game.phaseId, target.id);
  advancePhase(game);
  assert.equal(game.phase, 'tie-speech');
  assert.deepEqual(game.speech.order, [villager.id]);
  finishSpeech(game, villager, game.phaseId);
  submitMove(game, seer, game.phaseId, target.id);
  advancePhase(game);
  assert.equal(game.phase, 'last-words');
  assert.equal(viewFor(game, target).you.channel, 'village');
  target.alive = true;
  finishLastWords(game, target, game.phaseId);

  assert.equal(game.phase, 'night');
  assert.equal(viewFor(game, seer).silencedPlayerId, null);
  assert.throws(() => submitMove(game, silencer, game.phaseId, target.id), /可指定的玩家/);
  submitMove(game, silencer, game.phaseId, villager.id);
  submitMove(game, wolf, game.phaseId, villager.id);
  advancePhase(game);
  advancePhase(game);
  assert.equal(viewFor(game, seer).silencedPlayerId, null);
  assert.doesNotMatch(game.note, /禁言/);
});

test('自由討論時被禁言的人不能在廣場發言', () => {
  const { game, players } = wolfKingRoom();
  game.discussion = { mode: 'free', seconds: 90, untimed: false };
  submitMove(game, players[7], game.phaseId, players[8].id);
  advancePhase(game);
  advancePhase(game);
  assert.equal(game.phase, 'discussion');
  assert.throws(() => postMessage(game, players[8], 'village', '我想說話', game.phaseId), /無法在此頻道/);
  postMessage(game, players[9], 'village', '我可以說話', game.phaseId);
});

test('主機會叫禁言長老，黑狼王跟著狼人一起睜眼', () => {
  const { game, narrator, role } = tableRoom(12, 'wolf-king-silencer');
  assert.deepEqual(viewFor(game, narrator).nightSteps, ['close', 'wolf', 'seer', 'silencer', 'witch']);
  goTo(game, 'wolf');
  assert.equal(viewFor(game, role('wolf-king')).you.action.kind, 'wolf');
  goTo(game, 'silencer');
  assert.equal(viewFor(game, role('silencer')).you.action.kind, 'silencer');
  assert.equal(viewFor(game, narrator).you.action, null);
});

test('房主可在大廳照實際座位排序，發言依新順序進行', () => {
  const { game, host, players } = makeRoom(4);
  const order = [2, 0, 3, 1].map((seat) => players[seat].id);
  assert.throws(() => setSeats(game, players[1], game.phaseId, order), /只有房主/);
  for (const wrong of [undefined, order.slice(1), [...order.slice(1), order[1]], [...order.slice(1), 'x'], [...order, 'x']]) {
    assert.throws(() => setSeats(game, host, game.phaseId, wrong), /座位名單/);
  }
  setSeats(game, host, game.phaseId, order);
  assert.deepEqual(viewFor(game, host).players.map(({ id }) => id), order);
  assert.equal(game.hostId, host.id);
  setDiscussion(game, host, game.phaseId, 'turns', 30);
  startGame(game, host, game.phaseId);
  assert.throws(() => setSeats(game, host, game.phaseId, order), /不適用/);
  finishDeal(game);
  advancePhase(game);
  assert.deepEqual(game.speech.order, order);
});

function nightKill(game, wolf, target) {
  submitMove(game, wolf, game.phaseId, target?.id ?? null);
  advancePhase(game);
  assert.equal(game.phase, 'witch');
  advancePhase(game);
}

test('熊依左右最近的存活玩家判斷，頭尾相接，天亮時公開且不透露馴熊師', () => {
  const { game, players } = bearRoom();
  const [wolf, , left, tamer, right, , , seer] = players;
  assert.equal(viewFor(game, tamer).you.action, null);
  nightKill(game, wolf, null);
  assert.equal(viewFor(game, seer).bear, 'quiet');
  assert.equal(game.note, '昨夜是平安夜，沒有人出局。 熊沒有咆哮。');
  assert.equal(viewFor(game, seer).players.find(({ id }) => id === tamer.id).role, undefined);

  // The seat beside the tamer empties, so the next living player counts.
  openNextNight(game);
  assert.equal(viewFor(game, seer).bear, null);
  nightKill(game, wolf, right);
  assert.equal(viewFor(game, seer).bear, 'growl');
  assert.match(game.note, /熊咆哮了！$/);
  assert.match(game.history.at(-1).text, /熊咆哮了！$/);

  right.alive = true;
  for (const [order, expected] of [
    [[tamer, left, seer, wolf], 'growl'],
    [[wolf, left, seer, tamer], 'growl'],
    [[tamer, left, wolf, seer], 'quiet'],
  ]) {
    game.players = [...order, ...players.filter((player) => !order.includes(player))];
    for (const player of game.players) player.alive = order.includes(player);
    openNextNight(game);
    nightKill(game, wolf, null);
    assert.equal(game.bear, expected);
  }
});

function openNextNight(game) {
  while (game.phase !== 'vote') advancePhase(game);
  while (game.phase !== 'night') advancePhase(game);
}

test('馴熊師出局後每天仍公布熊沒有咆哮', () => {
  const { game, players } = bearRoom();
  const [wolf, , , tamer, right] = players;
  nightKill(game, wolf, right);
  assert.equal(game.bear, 'growl');
  openNextNight(game);
  nightKill(game, wolf, tamer);
  assert.equal(tamer.alive, false);
  assert.equal(game.bear, 'quiet');
  assert.match(game.note, /熊沒有咆哮。$/);
});

test('熊咆哮時線上房間播放熊吼，天神模式由主機唸完結果再播放', () => {
  const { game, players } = bearRoom();
  const [wolf, , , , right, , , seer] = players;
  submitMove(game, wolf, game.phaseId, right.id);
  advancePhase(game);
  const before = viewFor(game, seer);
  advancePhase(game);
  assert.equal(cueFor(before, viewFor(game, seer)), 'growl');
  const morning = viewFor(game, seer);
  advancePhase(game);
  assert.equal(cueFor(morning, viewFor(game, seer)), 'turn');

  const table = tableRoom(12, 'bear-white-wolf');
  const tamer = table.role('bear-tamer');
  const beast = table.role('white-wolf-king');
  table.game.players = [tamer, beast, ...table.players.filter((player) => player !== tamer && player !== beast)];
  assert.deepEqual(viewFor(table.game, table.narrator).nightSteps, ['close', 'guard', 'wolf', 'seer', 'witch']);
  goTo(table.game, 'wolf');
  assert.equal(viewFor(table.game, beast).you.action.kind, 'wolf');
  goTo(table.game, 'witch');
  const night = viewFor(table.game, table.narrator);
  advancePhase(table.game);
  const dawn = viewFor(table.game, table.narrator);
  assert.equal(cueFor(night, dawn), 'day');
  assert.deepEqual(linesFor(night, dawn).map(({ text, cue }) => text ?? cue),
    ['女巫請閉眼。', '天亮了，請大家睜眼。', '昨夜是平安夜，沒有人出局。 熊咆哮了！', 'growl']);
  advancePhase(table.game);
  assert.ok(!linesFor(dawn, viewFor(table.game, table.narrator)).some(({ cue }) => cue));
});

test('白狼王在討論時自爆帶走一人，跳過投票直接入夜', () => {
  const { game, players } = bearRoom();
  const [wolf, , villager, , , , king, seer] = players;
  assert.deepEqual(viewFor(game, king).you.team, [0, 1, 5, 6].map((seat) => players[seat].id));
  assert.equal(viewFor(game, king).you.action.kind, 'wolf');
  nightKill(game, wolf, null);
  assert.equal(viewFor(game, king).you.action.kind, 'explode');
  assert.equal(viewFor(game, seer).you.action, null);
  assert.throws(() => submitMove(game, king, game.phaseId, null), /選擇一位/);
  assert.throws(() => submitMove(game, king, game.phaseId, wolf.id), /可指定的玩家/);
  assert.throws(() => submitMove(game, king, game.phaseId, king.id), /可指定的玩家/);
  assert.throws(() => submitMove(game, king, game.phaseId - 1, villager.id), /階段已切換/);
  submitMove(game, king, game.phaseId, villager.id);
  assert.equal(king.alive, false);
  assert.equal(villager.alive, false);
  assert.equal(game.phase, 'night');
  assert.equal(game.round, 2);
  assert.deepEqual(game.voteHistory, []);
  assert.equal(game.note, `白狼王 ${king.name} 自爆，帶走 ${villager.name}。`);
  const seen = viewFor(game, seer).players;
  assert.equal(seen.find(({ id }) => id === king.id).role, 'white-wolf-king');
  assert.equal(seen.find(({ id }) => id === villager.id).role, undefined);
});

test('白狼王在投票時不能自爆，被放逐時不能帶人', () => {
  const { game, host, players } = bearRoom();
  const [wolf, , villager, , , , king] = players;
  nightKill(game, wolf, null);
  beginVote(game, host, game.phaseId);
  assert.equal(viewFor(game, king).you.action.kind, 'vote');
  submitMove(game, king, game.phaseId, villager.id);
  assert.equal(villager.alive, true);
  submitMove(game, villager, game.phaseId, king.id);
  submitMove(game, wolf, game.phaseId, king.id);
  advancePhase(game);
  assert.equal(game.lastWordsPlayerId, king.id);
  finishLastWords(game, king, game.phaseId);
  assert.equal(game.phase, 'night');
});

test('被白狼王帶走的獵人可反擊，之後才判定勝負', () => {
  const { game, players } = makeRoom(5);
  setMode(game, players[0], game.phaseId, 'custom', { wolf: 1, 'white-wolf-king': 1, hunter: 1, villager: 2 });
  startGame(game, players[0], game.phaseId);
  ['white-wolf-king', 'wolf', 'hunter', 'villager', 'villager'].forEach((role, seat) => { players[seat].role = role; });
  finishDeal(game);
  advancePhase(game);
  assert.equal(game.phase, 'discussion');
  submitMove(game, players[0], game.phaseId, players[2].id);
  assert.equal(game.phase, 'hunter');
  assert.equal(game.winner, null);
  submitMove(game, players[2], game.phaseId, players[1].id);
  assert.equal(game.winner, 'village');
});

test('天神模式先公布自爆結果再入夜，沒有投票', () => {
  const { game, narrator, role } = tableRoom(12, 'bear-white-wolf');
  goTo(game, 'witch');
  advancePhase(game);
  advanceTable(game, narrator, game.phaseId);
  assert.equal(game.phase, 'discussion');
  const before = viewFor(game, narrator);
  const [king, target] = [role('white-wolf-king'), role('seer')];
  submitMove(game, king, game.phaseId, target.id);
  assert.equal(game.phase, 'verdict');
  assert.deepEqual(linesFor(before, viewFor(game, narrator)).map(({ text }) => text), [game.note]);
  advanceTable(game, narrator, game.phaseId);
  assert.equal(game.phase, 'night');
  assert.equal(game.round, 2);
});

// Seats: 0-1 wolves, 2 snow wolf, 3 hidden wolf, 4 seer, 5 witch, 6 hunter, 7 knight, 8-11 villagers.
function snowRoom() {
  return boardRoom('snow-hidden-wolf',
    ['wolf', 'wolf', 'snow-wolf', 'hidden-wolf', 'seer', 'witch', 'hunter', 'knight', 'villager', 'villager', 'villager', 'villager']);
}

test('每副固定板子都符合自訂板子的陣營規則', () => {
  for (const [mode, { name, roles }] of Object.entries(MODES)) {
    if (roles) assert.equal(customRoleError(roles), '', `${mode} ${name}`);
  }
});

test('自訂板子最多 16 人', () => {
  const { game, players, host } = makeRoom(10);
  assert.throws(() => setMode(game, host, game.phaseId, 'custom', { wolf: 5, villager: 12 }), /4–16 張/);
  setMode(game, host, game.phaseId, 'custom', { wolf: 5, seer: 1, villager: 10 });
  while (players.length < 16) players.push(addPlayer(game, `玩家 ${players.length + 1}`));
  assert.throws(() => addPlayer(game, '第十七位'), /16 個座位已滿/);
  for (const player of players) player.connected = true;
  setSeats(game, host, game.phaseId, players.map(({ id }) => id).reverse());
  startGame(game, host, game.phaseId);
  finishDeal(game);
  assert.equal(viewFor(game, host).players.length, 16);
});

test('雪狼和狼隊一起襲擊，預言家查驗為好人，騎士決鬥仍算狼人', () => {
  const { game, players } = snowRoom();
  const [wolf, , snow, , seer, , , knight, villager] = players;
  assert.deepEqual(viewFor(game, snow).you.team, players.slice(0, 3).map(({ id }) => id));
  assert.deepEqual(viewFor(game, wolf).you.team, viewFor(game, snow).you.team);
  assert.throws(() => submitMove(game, wolf, game.phaseId, snow.id), /可指定的玩家/);
  submitMove(game, snow, game.phaseId, villager.id);
  submitMove(game, seer, game.phaseId, snow.id);
  advancePhase(game);
  assert.deepEqual(viewFor(game, seer).you.visions, [{ round: 1, name: snow.name, wolf: false }]);
  advancePhase(game);
  assert.equal(villager.alive, false);
  submitMove(game, knight, game.phaseId, snow.id);
  assert.equal(snow.alive, false);
  assert.equal(knight.alive, true);
  assert.match(game.note, /決鬥成功/);
});

test('隱狼認得狼隊，狼隊不知道隱狼，狼隊全部出局後才接手襲擊', () => {
  const { game, players } = snowRoom();
  const [wolf, partner, snow, hidden, seer, witch, , , villager, other] = players;
  const pack = [wolf, partner, snow].map(({ id }) => id);
  assert.deepEqual(viewFor(game, hidden).you.allies, pack);
  assert.deepEqual(viewFor(game, hidden).you.team, []);
  assert.equal(viewFor(game, hidden).you.action, null);
  assert.equal(viewFor(game, hidden).you.channel, null);
  assert.ok(viewFor(game, wolf).you.action.targets.includes(hidden.id));
  for (const player of players) {
    if (player === hidden) continue;
    const { you, players: seats } = viewFor(game, player);
    assert.deepEqual(you.allies, []);
    assert.ok(!you.team.includes(hidden.id));
    assert.equal(seats.find(({ id }) => id === hidden.id).role, undefined);
  }
  postMessage(game, wolf, 'wolf', '只有狼隊可見', game.phaseId);
  assert.deepEqual(viewFor(game, hidden).messages, []);
  assert.throws(() => submitMove(game, hidden, game.phaseId, villager.id), /無法執行/);
  submitMove(game, seer, game.phaseId, hidden.id);
  advancePhase(game);
  assert.equal(viewFor(game, seer).you.visions[0].wolf, false);
  advancePhase(game);

  for (const member of [wolf, partner]) member.alive = false;
  openNextNight(game);
  assert.equal(viewFor(game, hidden).you.action, null);
  advancePhase(game);
  advancePhase(game);
  snow.alive = false;
  openNextNight(game);
  assert.equal(game.winner, null);
  assert.equal(viewFor(game, hidden).you.action.kind, 'wolf');
  assert.throws(() => setWolfDraft(game, hidden, game.phaseId, villager.id), /狼隊成員/);
  submitMove(game, hidden, game.phaseId, villager.id);
  advancePhase(game);
  assert.equal(viewFor(game, witch).you.action.attackedId, villager.id);
  advancePhase(game);
  assert.equal(villager.alive, false);
  hidden.alive = true;
  while (game.phase !== 'vote') advancePhase(game);
  submitMove(game, other, game.phaseId, hidden.id);
  advancePhase(game);
  finishLastWords(game, hidden, game.phaseId);
  assert.equal(game.winner, 'village');
});

test('發牌階段隱狼還看不到狼隊', () => {
  const { game, players, host } = makeRoom(5);
  setMode(game, host, game.phaseId, 'custom', { wolf: 1, 'hidden-wolf': 1, villager: 3 });
  startGame(game, host, game.phaseId);
  const hidden = players.find(({ role }) => role === 'hidden-wolf');
  revealRole(game, hidden, game.deal.id);
  assert.deepEqual(viewFor(game, hidden).you.allies, []);
});

test('熊不對雪狼和隱狼咆哮，守墓人看到的雪狼是好人，石像鬼仍看到確切身分', () => {
  for (const [neighbour, expected] of [['snow-wolf', 'quiet'], ['hidden-wolf', 'quiet'], ['gargoyle', 'growl']]) {
    const { game, players, host } = makeRoom(9);
    setMode(game, host, game.phaseId, 'custom', { wolf: 1, [neighbour]: 1, 'bear-tamer': 1, gravekeeper: 1, villager: 5 });
    startGame(game, host, game.phaseId);
    ['bear-tamer', neighbour, 'gravekeeper', 'wolf', 'villager', 'villager', 'villager', 'villager', 'villager']
      .forEach((role, seat) => { players[seat].role = role; });
    finishDeal(game);
    advancePhase(game);
    assert.equal(game.bear, expected, neighbour);
    exile(game, host, players[1]);
    assert.equal(viewFor(game, players[2]).you.visions[0].wolf, neighbour === 'gargoyle');
  }

  const { game, players, host } = makeRoom(6);
  setMode(game, host, game.phaseId, 'custom', { gargoyle: 1, 'snow-wolf': 1, villager: 4 });
  startGame(game, host, game.phaseId);
  finishDeal(game);
  const [gargoyle, snow] = ['gargoyle', 'snow-wolf'].map((name) => players.find(({ role }) => role === name));
  submitMove(game, gargoyle, game.phaseId, snow.id, 'night-skill');
  advancePhase(game);
  assert.equal(viewFor(game, gargoyle).you.visions[0].role, 'snow-wolf');
});

test('天神模式不單獨叫隱狼，狼隊出局後叫到狼人時由隱狼行動', () => {
  const { game, narrator, role, players } = tableRoom(16, 'sixteen-wolf-pack');
  assert.deepEqual(viewFor(game, narrator).nightSteps, ['close', 'guard', 'wolf', 'seer', 'witch']);
  const hidden = role('hidden-wolf');
  goTo(game, 'wolf');
  assert.equal(viewFor(game, role('snow-wolf')).you.action.kind, 'wolf');
  assert.equal(viewFor(game, hidden).you.action, null);
  for (const player of players) if (['wolf', 'snow-wolf', 'white-wolf-king'].includes(player.role)) player.alive = false;
  goTo(game, 'witch');
  advancePhase(game);
  openNextNight(game);
  goTo(game, 'wolf');
  assert.equal(viewFor(game, hidden).you.action.kind, 'wolf');
  assert.equal(viewFor(game, narrator).you.action, null);
});
