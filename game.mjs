import { randomInt, randomUUID } from 'node:crypto';
import { MAX_PLAYERS, MESSAGE_LIMIT, MIN_PLAYERS, NAME_LIMIT, PHASE_SECONDS, roleCounts } from './public/rules.mjs';

const CHANNELS = {
  lobby: 'village',
  night: 'wolf',
  discussion: 'village',
  vote: 'village',
  finished: 'village',
};

export class GameError extends Error {
  constructor(message, status = 409) {
    super(message);
    this.status = status;
  }
}

export function createGame(code) {
  return {
    code,
    players: [],
    hostId: null,
    phase: 'lobby',
    phaseId: 0,
    deadline: null,
    round: 0,
    winner: null,
    note: '',
    moves: new Map(),
    history: [],
    messages: [],
    nextSeat: 0,
    sequence: 0,
  };
}

export function addPlayer(game, input) {
  if (game.phase !== 'lobby') throw new GameError('這個房間已經開局，請等下一局。');
  if (game.players.length >= MAX_PLAYERS) throw new GameError('這個房間已經坐滿了。');

  const name = typeof input === 'string' ? input.trim().normalize('NFC') : '';
  if (!name || [...name].length > NAME_LIMIT || /[\p{Cc}\u2028\u2029]/u.test(name)) {
    throw new GameError(`請輸入 1–${NAME_LIMIT} 字的暱稱。`, 400);
  }
  if (game.players.some((player) => player.name.toLowerCase() === name.toLowerCase())) {
    throw new GameError('這個暱稱已有人使用。');
  }

  const player = {
    id: randomUUID(),
    seat: game.nextSeat++,
    name,
    connected: false,
    left: false,
    alive: true,
    role: null,
    visions: [],
    lastProtected: null,
    lastMessageAt: 0,
  };
  game.players.push(player);
  game.hostId ??= player.id;
  log(game, `${name} 加入了村莊。`, 'join');
  return player;
}

export function chooseHost(game, preferOnline = false) {
  const current = game.players.find((player) => player.id === game.hostId && !player.left);
  if (current?.connected || (current && !preferOnline)) return;
  const next = game.players.find((player) => player.connected && !player.left)
    ?? game.players.find((player) => !player.left);
  game.hostId = next?.id ?? null;
}

export function removePlayer(game, player) {
  if (player.left) return;
  player.connected = false;
  player.left = true;

  if (game.phase === 'lobby') {
    game.players = game.players.filter(({ id }) => id !== player.id);
  } else if (game.phase !== 'finished' && player.alive) {
    player.alive = false;
    for (const [actor, target] of game.moves) {
      if (actor === player.id || target === player.id) game.moves.delete(actor);
    }
    log(game, `${player.name} 離開房間並退出本局。`, 'out');
    checkWinner(game);
  }

  chooseHost(game);
  if (game.phase === 'lobby' || game.phase === 'finished') return;
  advanceIfReady(game);
}

export function startGame(game, player, phaseId) {
  requireHost(game, player);
  requirePhase(game, 'lobby', phaseId);
  const present = game.players.filter((member) => member.connected);
  if (present.length < MIN_PLAYERS) throw new GameError(`需要至少 ${MIN_PLAYERS} 位玩家在線才能開始。`);

  game.players = present;
  const deck = Object.entries(roleCounts(present.length))
    .flatMap(([role, count]) => Array(count).fill(role));
  for (let index = deck.length - 1; index > 0; index--) {
    const other = randomInt(index + 1);
    [deck[index], deck[other]] = [deck[other], deck[index]];
  }
  present.forEach((member, index) => { member.role = deck[index]; });
  game.round = 1;
  game.note = '';
  enterPhase(game, 'night');
  log(game, '身分已分配。第 1 夜開始。', 'night');
}

export function rematch(game, player, phaseId) {
  requireHost(game, player);
  requirePhase(game, 'finished', phaseId);
  game.players = game.players.filter((member) => member.connected && !member.left);
  for (const member of game.players) {
    member.alive = true;
    member.role = null;
    member.visions = [];
    member.lastProtected = null;
  }
  game.history = [];
  game.messages = [];
  game.round = 0;
  game.winner = null;
  game.note = '';
  enterPhase(game, 'lobby');
  log(game, '新一局準備中。', 'join');
}

export function beginVote(game, player, phaseId) {
  requireHost(game, player);
  requirePhase(game, 'discussion', phaseId);
  advancePhase(game);
}

export function submitMove(game, player, phaseId, targetId) {
  if (phaseId !== game.phaseId) throw new GameError('階段已切換，請重新確認行動。');
  const kind = actionKind(game, player);
  if (!kind) throw new GameError('目前無法執行這個行動。');
  if (targetId !== null && !eligibleTargets(game, player, kind).some(({ id }) => id === targetId)) {
    throw new GameError('請選擇一位可指定的玩家。', 400);
  }
  game.moves.set(player.id, targetId);
  advanceIfReady(game);
}

export function postMessage(game, player, channel, input) {
  const allowed = writableChannel(game, player);
  if (!allowed || allowed !== channel) throw new GameError('這個階段無法在此頻道發言。');
  const message = typeof input === 'string' ? input.trim() : '';
  if (!message || [...message].length > MESSAGE_LIMIT || /[\p{Cc}\u2028\u2029]/u.test(message)) {
    throw new GameError(`請輸入 1–${MESSAGE_LIMIT} 字的訊息。`, 400);
  }
  const now = Date.now();
  if (now - player.lastMessageAt < 650) throw new GameError('訊息送得太快，請稍候再試。', 429);
  player.lastMessageAt = now;
  const entry = { id: ++game.sequence, channel, name: player.name, seat: player.seat, message, time: now };
  game.messages.push(entry);
  const sameChannel = game.messages.filter((item) => item.channel === channel);
  if (sameChannel.length > 90) game.messages = game.messages.filter((item) => item !== sameChannel[0]);
}

export function advancePhase(game) {
  if (game.phase === 'night') {
    resolveNight(game);
  } else if (game.phase === 'discussion') {
    enterPhase(game, 'vote');
    log(game, `第 ${game.round} 天開始投票。`, 'vote');
  } else if (game.phase === 'vote') {
    resolveVote(game);
  }
}

export function viewFor(game, player) {
  const kind = actionKind(game, player);
  const team = player.role === 'wolf' ? game.players.filter((member) => member.role === 'wolf') : [];
  return {
    code: game.code,
    hostId: game.hostId,
    phase: game.phase,
    phaseId: game.phaseId,
    deadline: game.deadline,
    sentAt: Date.now(),
    round: game.round,
    winner: game.winner,
    note: game.note,
    history: game.history,
    messages: game.messages.filter(({ channel }) => channel === 'village' || player.role === 'wolf'),
    voteCount: game.phase === 'vote' ? game.moves.size : null,
    players: game.players.map(({ id, seat, name, connected, alive, left, role }) => ({
      id, seat, name, connected, alive, left,
      ...(game.phase === 'finished' ? { role } : {}),
    })),
    you: {
      id: player.id,
      role: player.role,
      visions: player.visions,
      lastProtected: player.lastProtected,
      team: team.map(({ id }) => id),
      teamMoves: game.phase === 'night'
        ? team.filter(({ id }) => game.moves.has(id)).map(({ id }) => ({ id, targetId: game.moves.get(id) }))
        : [],
      channel: writableChannel(game, player),
      action: kind ? {
        kind,
        targets: eligibleTargets(game, player, kind).map(({ id }) => id),
        submitted: game.moves.has(player.id),
        targetId: game.moves.get(player.id) ?? null,
      } : null,
    },
  };
}

function requireHost(game, player) {
  if (game.hostId !== player.id) throw new GameError('只有房主能執行這個操作。', 403);
}

function requirePhase(game, phase, phaseId) {
  if (game.phase !== phase || game.phaseId !== phaseId) throw new GameError('這個操作已不適用於目前階段。');
}

function enterPhase(game, phase) {
  game.phase = phase;
  game.phaseId++;
  game.moves.clear();
  const duration = PHASE_SECONDS[phase];
  game.deadline = duration ? Date.now() + duration * 1000 : null;
}

function log(game, text, kind) {
  game.history.push({ id: ++game.sequence, text, kind });
  if (game.history.length > 100) game.history.shift();
}

function living(player) {
  return player.alive && !player.left;
}

function actionKind(game, player) {
  if (!living(player)) return null;
  if (game.phase === 'vote') return 'vote';
  if (game.phase === 'night' && player.role !== 'villager') return player.role;
  return null;
}

function eligibleTargets(game, player, kind) {
  const alive = game.players.filter(living);
  if (kind === 'wolf') return alive.filter((target) => target.role !== 'wolf');
  if (kind === 'guard') return alive.filter((target) => target.id !== player.lastProtected);
  return alive.filter((target) => target.id !== player.id);
}

function writableChannel(game, player) {
  if (player.left) return null;
  if (game.phase === 'lobby' || game.phase === 'finished') return 'village';
  if (!living(player) || (game.phase === 'night' && player.role !== 'wolf')) return null;
  return CHANNELS[game.phase];
}

function advanceIfReady(game) {
  const actors = game.players.filter((player) => actionKind(game, player));
  if (actors.length && actors.every(({ id }) => game.moves.has(id))) advancePhase(game);
}

function tally(targets) {
  const counts = new Map();
  for (const target of targets) {
    if (target) counts.set(target, (counts.get(target) ?? 0) + 1);
  }
  const ranked = [...counts].sort((a, b) => b[1] - a[1]);
  if (!ranked.length) return { targetId: null, tied: false, count: 0 };
  const [[first, count], second] = ranked;
  return { targetId: second?.[1] === count ? null : first, tied: second?.[1] === count, count };
}

function resolveNight(game) {
  const alive = game.players.filter(living);
  const attacker = alive.filter(({ role }) => role === 'wolf');
  const { targetId } = tally(attacker.map(({ id }) => game.moves.get(id)));
  const guard = alive.find(({ role }) => role === 'guard');
  const protectedId = guard ? game.moves.get(guard.id) ?? null : null;
  if (guard) guard.lastProtected = protectedId;

  const seer = alive.find(({ role }) => role === 'seer');
  const inspected = seer && alive.find(({ id }) => id === game.moves.get(seer.id));
  if (inspected) {
    seer.visions.push({ round: game.round, name: inspected.name, wolf: inspected.role === 'wolf' });
  }

  const victim = targetId !== protectedId && alive.find(({ id }) => id === targetId);
  if (victim) victim.alive = false;
  game.note = victim ? `昨夜，${victim.name} 出局。` : '昨夜平安，沒有人出局。';
  log(game, `第 ${game.round} 天。${game.note}`, victim ? 'out' : 'day');
  if (!checkWinner(game)) enterPhase(game, 'discussion');
}

function resolveVote(game) {
  const { targetId, tied, count } = tally(game.moves.values());
  const target = game.players.find(({ id }) => id === targetId);
  if (target) target.alive = false;
  if (target) game.note = `${target.name} 以 ${count} 票出局。`;
  else game.note = tied ? '最高票平手，本輪無人出局。' : '本輪無有效票，無人出局。';
  log(game, game.note, target ? 'out' : 'vote');
  if (!checkWinner(game)) {
    game.round++;
    enterPhase(game, 'night');
    log(game, `第 ${game.round} 夜開始。`, 'night');
  }
}

function checkWinner(game) {
  const alive = game.players.filter(living);
  const wolves = alive.filter(({ role }) => role === 'wolf').length;
  if (wolves === 0) game.winner = 'village';
  else if (wolves >= alive.length - wolves) game.winner = 'wolf';
  else return false;

  enterPhase(game, 'finished');
  chooseHost(game, true);
  log(game, game.winner === 'wolf' ? '狼人陣營獲勝！' : '村民陣營獲勝！', 'win');
  return true;
}
