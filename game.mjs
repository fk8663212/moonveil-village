import { randomInt, randomUUID } from 'node:crypto';
import {
  DISCUSSION_MODES, MESSAGE_LIMIT, MODES, NAME_LIMIT, PHASE_SECONDS, TABLE_SECONDS,
  ROLES, appearsWolf, boardLimits, customRoleError, discussionError, isWolfRole, roleCounts,
} from './public/rules.mjs';

const CHANNELS = {
  lobby: 'village',
  deal: null,
  night: 'wolf',
  witch: null,
  dawn: null,
  verdict: null,
  discussion: 'village',
  vote: 'village',
  'tie-speech': 'village',
  'last-words': 'village',
  hunter: null,
  finished: 'village',
};

const NIGHT_ROLES = new Set(['seer', 'guard', 'silencer']);
// These roles may take another player with them when they are eliminated.
const AVENGERS = new Set(['hunter', 'wolf-king']);
// Face to face, roles open their eyes one at a time. The witch follows in her own phase.
const TABLE_NIGHT = ['guard', 'wolf', 'wolf-beauty', 'gargoyle', 'gravekeeper', 'seer', 'silencer'];
// These wolves work apart from the pack and only attack once it is gone.
const LONE_WOLVES = new Set(['gargoyle', 'hidden-wolf']);
const TABLE_ADVANCE = new Set(['deal', 'dawn', 'verdict', 'discussion', 'tie-speech', 'last-words']);

export class GameError extends Error {
  constructor(message, status = 409) {
    super(message);
    this.status = status;
  }
}

// A table game is played face to face. The shared screen narrates and holds no seat or secret.
export function createGame(code, table = false) {
  const narrator = table ? {
    id: randomUUID(), connected: false, away: false, left: false, alive: false, role: null, roleRevealed: false, visions: [],
  } : null;
  return {
    code,
    narrator,
    turn: null,
    proceed: null,
    players: [],
    hostId: narrator?.id ?? null,
    mode: 'basic',
    customRoles: null,
    discussion: table
      ? { mode: 'turns', seconds: DISCUSSION_MODES.turns.defaultSeconds, untimed: true }
      : { mode: 'free', seconds: DISCUSSION_MODES.free.defaultSeconds, untimed: false },
    speech: null,
    phase: 'lobby',
    phaseId: 0,
    deadline: null,
    pausedRemainingMs: null,
    round: 0,
    winner: null,
    note: '',
    deal: null,
    moves: new Map(),
    wolfDrafts: new Map(),
    nightSkillMoves: new Map(),
    charmedPlayerId: null,
    exiledPlayerId: null,
    wolfVictimId: null,
    silencedPlayerId: null,
    bear: null,
    witchTurn: null,
    hunterTurn: null,
    lastWordsPlayerId: null,
    runoffCandidateIds: null,
    voteHistory: [],
    history: [],
    messages: [],
    nextSeat: 0,
    sequence: 0,
  };
}

function cleanName(input) {
  return typeof input === 'string' ? input.trim().normalize('NFC') : '';
}

export function playerNamed(game, input) {
  const name = cleanName(input).toLowerCase();
  return game.players.find((player) => !player.left && player.name.toLowerCase() === name);
}

export function addPlayer(game, input) {
  if (game.phase !== 'lobby') {
    throw new GameError(playerNamed(game, input)
      ? '這個座位目前仍在線。請先關閉原本的遊戲分頁，等約半分鐘再試。'
      : '這個房間已經開局。要回到原本的座位，請輸入開局時的暱稱。');
  }
  const { maximum } = boardLimits(game.mode, game.customRoles);
  if (game.players.length >= maximum) throw new GameError(`這副板子的 ${maximum} 個座位已滿。`);

  const name = cleanName(input);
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
    away: false,
    left: false,
    alive: true,
    role: null,
    roleRevealed: false,
    publicRole: false,
    visions: [],
    lastProtected: null,
    lastSilenced: null,
    potions: null,
    lastMessageAt: 0,
  };
  game.players.push(player);
  game.hostId ??= player.id;
  log(game, `${name} 加入了村莊。`, 'join');
  return player;
}

export function chooseHost(game, preferOnline = false) {
  if (game.narrator && (game.narrator.connected || !game.narrator.away)) {
    game.hostId = game.narrator.id;
    return;
  }
  const current = game.players.find((player) => player.id === game.hostId && !player.left);
  if (current?.connected || (current && !current.away && !preferOnline && game.pausedRemainingMs === null)) return;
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
    if (game.phase === 'deal') game.deal.ready.delete(player.id);
    for (const moves of [game.moves, game.wolfDrafts, game.nightSkillMoves]) {
      for (const [actor, target] of moves) {
        if (actor === player.id || target === player.id) moves.delete(actor);
      }
    }
    if (player.role === 'wolf-beauty' || game.charmedPlayerId === player.id) game.charmedPlayerId = null;
    log(game, `${player.name} 離開房間並退出本局。`, 'out');
    if (game.phase === 'witch') {
      const turn = game.witchTurn;
      if (turn.attackedId === player.id) turn.attackedId = null;
      if (turn.choice?.targetId === player.id) turn.choice = null;
    }
  }

  chooseHost(game);
  settleAfterDeparture(game);
}

export function setMode(game, player, phaseId, mode, customRoles) {
  requireHost(game, player);
  requirePhase(game, 'lobby', phaseId);
  if (typeof mode !== 'string' || !Object.hasOwn(MODES, mode)) throw new GameError('無法辨識這個遊戲模式。', 400);
  if (mode === 'custom') {
    const error = customRoleError(customRoles);
    if (error) throw new GameError(error, 400);
  }
  const { minimum, maximum } = boardLimits(mode, customRoles);
  const { name } = MODES[mode];
  if (mode === 'advanced' && onlinePlayers(game).length < minimum) {
    throw new GameError(`至少 ${minimum} 位玩家在線才能選擇${name}。`);
  }
  if (game.players.length > maximum) throw new GameError(`已有 ${game.players.length} 人入座，請選擇能容納所有玩家的板子。`);
  if (game.mode === mode && mode !== 'custom') return;
  game.mode = mode;
  game.customRoles = mode === 'custom' ? { ...customRoles } : null;
  log(game, mode === 'custom' ? '房主套用了自訂角色配置。' : `房主切換為${name}。`, 'join');
}

// Seats start in join order. The host can match them to where everyone really sits.
export function setSeats(game, player, phaseId, order) {
  requireHost(game, player);
  requirePhase(game, 'lobby', phaseId);
  const seated = new Map(game.players.map((member) => [member.id, member]));
  if (!Array.isArray(order) || order.length !== seated.size || new Set(order).size !== seated.size
    || !order.every((id) => seated.has(id))) {
    throw new GameError('座位名單剛剛有變動，請重新確認順序。');
  }
  if (game.players.every(({ id }, index) => id === order[index])) return;
  game.players = order.map((id) => seated.get(id));
  log(game, '房主調整了座位順序。', 'join');
}

export function setDiscussion(game, player, phaseId, mode, seconds, untimed = false) {
  requireHost(game, player);
  requirePhase(game, 'lobby', phaseId);
  const error = discussionError(mode, seconds);
  if (error) throw new GameError(error, 400);
  if (typeof untimed !== 'boolean') throw new GameError('請選擇是否限時。', 400);
  const current = game.discussion;
  if (current.mode === mode && current.seconds === seconds && current.untimed === untimed) return;
  game.discussion = { mode, seconds, untimed };
  const duration = untimed ? '發言不限時' : mode === 'turns' ? `每人 ${seconds} 秒` : `${seconds} 秒`;
  log(game, `房主設定白天為${DISCUSSION_MODES[mode].name}，${duration}。`, 'join');
}

export function startGame(game, player, phaseId) {
  requireHost(game, player);
  requirePhase(game, 'lobby', phaseId);
  const present = onlinePlayers(game);
  const { minimum, maximum } = boardLimits(game.mode, game.customRoles);
  const { name } = MODES[game.mode];
  if (present.length < minimum || present.length > maximum) {
    const needed = minimum === maximum ? `正好 ${minimum}` : `${minimum}–${maximum}`;
    throw new GameError(`${name}需要 ${needed} 位玩家在線才能開始。`);
  }

  game.players = present;
  const deck = Object.entries(roleCounts(present.length, game.mode, game.customRoles))
    .flatMap(([role, count]) => Array(count).fill(role));
  for (let index = deck.length - 1; index > 0; index--) {
    const other = randomInt(index + 1);
    [deck[index], deck[other]] = [deck[other], deck[index]];
  }
  present.forEach((member, index) => {
    member.role = deck[index];
    member.roleRevealed = false;
    member.publicRole = false;
    member.potions = member.role === 'witch' ? { save: true, poison: true } : null;
  });
  game.round = 1;
  game.note = '';
  enterPhase(game, 'deal', game.narrator ? null : PHASE_SECONDS.deal);
  game.deal = { id: game.phaseId, ready: new Set() };
  log(game, '身分牌已發放。請翻開自己的牌。', 'deal');
}

export function revealRole(game, player, dealId) {
  requireRunning(game);
  if (!player.role || player.left || dealId !== game.deal?.id) throw new GameError('這張身分牌已經失效。');
  player.roleRevealed = true;
}

export function readyForNight(game, player, phaseId) {
  requirePhase(game, 'deal', phaseId);
  if (!living(player) || !player.roleRevealed) throw new GameError('請先翻開你的身分牌。');
  game.deal.ready.add(player.id);
  advanceIfReady(game);
}

export function rematch(game, player, phaseId) {
  requireHost(game, player);
  requirePhase(game, 'finished', phaseId);
  game.players = game.players.filter((member) => member.connected && !member.left);
  for (const member of game.players) {
    member.alive = true;
    member.role = null;
    member.roleRevealed = false;
    member.publicRole = false;
    member.visions = [];
    member.lastProtected = null;
    member.lastSilenced = null;
    member.potions = null;
  }
  game.history = [];
  game.messages = [];
  game.voteHistory = [];
  game.round = 0;
  game.winner = null;
  game.note = '';
  game.deal = null;
  game.charmedPlayerId = null;
  game.exiledPlayerId = null;
  game.silencedPlayerId = null;
  game.bear = null;
  enterPhase(game, 'lobby');
  log(game, '新一局準備中。', 'join');
}

export function beginVote(game, player, phaseId) {
  requireHost(game, player);
  requirePhase(game, 'discussion', phaseId);
  openVoting(game);
}

export function advanceTable(game, player, phaseId) {
  requireHost(game, player);
  requireRunning(game);
  if (!game.narrator || !TABLE_ADVANCE.has(game.phase) || phaseId !== game.phaseId) {
    throw new GameError('這個操作已不適用於目前階段。');
  }
  advancePhase(game);
}

export function finishSpeech(game, player, phaseId) {
  requirePhase(game, game.runoffCandidateIds ? 'tie-speech' : 'discussion', phaseId);
  const speakerId = currentSpeakerId(game);
  const ownTurn = speakerId === player.id && living(player);
  if (!speakerId || (!ownTurn && !canEndSpeech(game, player))) throw new GameError('目前輪到其他玩家發言。');
  nextSpeaker(game);
}

export function finishLastWords(game, player, phaseId) {
  requirePhase(game, 'last-words', phaseId);
  if ((game.lastWordsPlayerId !== player.id || player.left) && !canEndSpeech(game, player)) throw new GameError('只有被放逐的玩家能結束遺言。');
  resolveLastWords(game);
}

export function setPaused(game, player, phaseId, paused) {
  requireHost(game, player);
  if (phaseId !== game.phaseId) throw new GameError('階段已切換，請重新確認行動。');
  if (paused) {
    if (game.deadline === null) throw new GameError('目前無法暫停遊戲。');
    game.pausedRemainingMs = Math.max(0, game.deadline - Date.now());
    shiftTurn(game, -Date.now());
    game.deadline = null;
    game.phaseId++;
    log(game, '房主暫停了遊戲。', 'pause');
  } else {
    if (game.pausedRemainingMs === null) throw new GameError('遊戲目前沒有暫停。');
    game.deadline = Date.now() + game.pausedRemainingMs;
    game.pausedRemainingMs = null;
    shiftTurn(game, Date.now());
    game.phaseId++;
    log(game, '房主繼續了遊戲。', 'resume');
    settleAfterDeparture(game);
  }
}

export function setWolfDraft(game, player, phaseId, targetId) {
  requirePhase(game, 'night', phaseId);
  if (actionKind(game, player) !== 'wolf' || !player.roleRevealed || !isPackWolf(player.role)) {
    throw new GameError('只有在場的狼隊成員能分享襲擊暫選。', 403);
  }
  if (targetId !== null && !eligibleTargets(game, player, 'wolf').some(({ id }) => id === targetId)) {
    throw new GameError('請選擇一位可指定的玩家。', 400);
  }
  if (targetId === null || targetId === game.moves.get(player.id)) return game.wolfDrafts.delete(player.id);
  if (game.wolfDrafts.get(player.id) === targetId) return false;
  game.wolfDrafts.set(player.id, targetId);
  return true;
}

export function submitMove(game, player, phaseId, targetId, type = 'move') {
  requireRunning(game);
  if (phaseId !== game.phaseId) throw new GameError('階段已切換，請重新確認行動。');
  const isNightSkill = type === 'night-skill';
  const kind = isNightSkill ? nightSkillKind(game, player) : actionKind(game, player);
  if (!kind || kind === 'witch') throw new GameError('目前無法執行這個行動。');
  if (!player.roleRevealed) throw new GameError('請先翻開你的身分牌。');
  const target = targetId === null ? null : eligibleTargets(game, player, kind).find(({ id }) => id === targetId);
  if (!target && (targetId !== null || kind === 'knight' || kind === 'explode')) {
    throw new GameError('請選擇一位可指定的玩家。', 400);
  }
  if (kind === 'knight') {
    resolveDuel(game, player, target);
    return;
  }
  if (kind === 'explode') {
    resolveExplosion(game, player, target);
    return;
  }
  const moves = isNightSkill ? game.nightSkillMoves : game.moves;
  const inspects = kind === 'seer' || kind === 'inspect';
  if (game.turn && inspects) {
    // At the table the result is shown while the eyes are open, so the choice is final.
    if (moves.has(player.id)) throw new GameError('今晚已經查驗過了。');
    if (target) recordVision(game, player, target);
  }
  moves.set(player.id, targetId);
  if (kind === 'wolf') game.wolfDrafts.delete(player.id);
  advanceIfReady(game);
}

export function submitPotion(game, player, phaseId, potion, targetId) {
  requirePhase(game, 'witch', phaseId);
  if (actionKind(game, player) !== 'witch' || !player.roleRevealed) throw new GameError('目前無法用藥。');

  const turn = game.witchTurn;
  if (potion === 'save') {
    if (!player.potions.save || !turn.attackedId) throw new GameError('目前沒有可救的對象，或解藥已用完。');
    turn.choice = { potion, targetId: turn.attackedId };
  } else if (potion === 'poison') {
    const eligible = eligibleTargets(game, player, 'witch');
    if (!player.potions.poison || !eligible.some(({ id }) => id === targetId)) {
      throw new GameError('請選擇一位可下毒的玩家，並確認毒藥尚未使用。', 400);
    }
    turn.choice = { potion, targetId };
  } else if (potion === 'skip') {
    turn.choice = { potion, targetId: null };
  } else {
    throw new GameError('無法辨識這個用藥操作。', 400);
  }
  if (game.turn) closeTurnSoon(game);
}

export function postMessage(game, player, channel, input, phaseId) {
  requireRunning(game);
  const allowed = writableChannel(game, player);
  if (!allowed || allowed !== channel) throw new GameError('這個階段無法在此頻道發言。');
  const restricted = game.speech || game.lastWordsPlayerId;
  if ((restricted || phaseId !== undefined) && phaseId !== game.phaseId) {
    throw new GameError('發言順序已切換，請確認目前的發言者。');
  }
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
  if (game.pausedRemainingMs !== null) return;
  if (game.phase === 'deal') {
    beginNight(game);
  } else if (game.proceed) {
    game.proceed();
  } else if (game.phase === 'night') {
    const next = game.turn?.steps[game.turn.index + 1];
    if (next && next !== 'witch') openTurn(game);
    else resolveNight(game);
  } else if (game.phase === 'witch') {
    resolveWitch(game);
  } else if (game.speech) {
    nextSpeaker(game);
  } else if (game.phase === 'discussion') {
    openVoting(game);
  } else if (game.phase === 'vote') {
    resolveVote(game);
  } else if (game.phase === 'last-words') {
    resolveLastWords(game);
  } else if (game.phase === 'hunter') {
    resolveHunter(game);
  }
}

export function viewFor(game, player) {
  const role = player.roleRevealed ? player.role : null;
  const packMember = isPackWolf(role);
  const pack = game.phase === 'deal' ? [] : game.players.filter((member) => isPackWolf(member.role));
  const team = packMember ? pack : [];
  const action = role ? actionFor(game, player, actionKind(game, player)) : null;
  const nightSkill = role ? actionFor(game, player, nightSkillKind(game, player), game.nightSkillMoves) : null;
  // A turn without a living actor is shorter, so only the acting player may see the time left.
  const hideTime = game.turn !== null && !action && !nightSkill;
  return {
    code: game.code,
    narratorId: game.narrator?.id ?? null,
    nightSteps: game.turn?.steps ?? null,
    nightStep: game.turn?.steps[game.turn.index] ?? null,
    hostId: game.hostId,
    mode: game.mode,
    customRoles: game.customRoles,
    discussion: game.discussion,
    speech: game.speech ? {
      playerId: currentSpeakerId(game),
      number: game.speech.index + 1,
      total: game.speech.order.length,
    } : null,
    phase: game.phase,
    phaseId: game.phaseId,
    dealId: game.deal?.id ?? null,
    readyCount: game.phase === 'deal' ? game.deal.ready.size : null,
    deadline: hideTime ? null : game.deadline,
    pausedRemainingMs: hideTime && game.pausedRemainingMs !== null ? 0 : game.pausedRemainingMs,
    sentAt: Date.now(),
    round: game.round,
    winner: game.winner,
    note: game.note,
    history: game.history,
    messages: game.messages.filter(({ channel }) => channel === 'village' || packMember),
    voteCount: game.phase === 'vote' ? game.moves.size : null,
    voterCount: game.phase === 'vote' ? game.players.filter((member) => actionKind(game, member) === 'vote').length : null,
    runoffCandidateIds: game.runoffCandidateIds,
    voteHistory: game.voteHistory,
    lastWordsPlayerId: game.lastWordsPlayerId,
    silencedPlayerId: game.silencedPlayerId,
    bear: game.bear,
    avenger: game.hunterTurn ? { playerId: game.hunterTurn.playerId, role: game.hunterTurn.role } : null,
    players: game.players.map(({ id, seat, name, connected, alive, left, role, publicRole }) => ({
      id, seat, name, connected, alive, left,
      ...(game.phase === 'finished' || publicRole ? { role } : {}),
    })),
    you: {
      id: player.id,
      role,
      ready: game.phase === 'deal' && game.deal.ready.has(player.id),
      visions: role ? player.visions : [],
      lastProtected: role ? player.lastProtected : null,
      lastSilenced: role ? player.lastSilenced : null,
      team: team.map(({ id }) => id),
      allies: role === 'hidden-wolf' ? pack.map(({ id }) => id) : [],
      teamMoves: game.phase === 'night'
        ? team.filter(({ id }) => game.moves.has(id)).map(({ id }) => ({ id, targetId: game.moves.get(id) }))
        : [],
      teamDrafts: game.phase === 'night'
        ? team.filter(({ id }) => game.wolfDrafts.has(id)).map(({ id }) => ({ id, targetId: game.wolfDrafts.get(id) }))
        : [],
      channel: writableChannel(game, player),
      ...(role === 'witch' ? { potions: player.potions } : {}),
      ...(role === 'wolf-beauty' ? { charmedPlayerId: game.charmedPlayerId } : {}),
      action,
      nightSkill,
    },
  };
}

function requireHost(game, player) {
  if (game.hostId !== player.id) throw new GameError('只有房主能執行這個操作。', 403);
}

function requirePhase(game, phase, phaseId) {
  requireRunning(game);
  if (game.phase !== phase || game.phaseId !== phaseId) throw new GameError('這個操作已不適用於目前階段。');
}

function requireRunning(game) {
  if (game.pausedRemainingMs !== null) throw new GameError('遊戲已暫停，請等待房主繼續。');
}

function enterPhase(game, phase, duration = PHASE_SECONDS[phase]) {
  game.phase = phase;
  game.phaseId++;
  game.moves.clear();
  game.wolfDrafts.clear();
  game.nightSkillMoves.clear();
  game.proceed = null;
  if (phase !== 'night' && phase !== 'witch') game.turn = null;
  if (phase !== 'discussion' && phase !== 'tie-speech') game.speech = null;
  if (phase !== 'vote' && phase !== 'tie-speech') game.runoffCandidateIds = null;
  if (phase !== 'witch') game.witchTurn = null;
  if (phase !== 'hunter') game.hunterTurn = null;
  if (phase !== 'last-words') game.lastWordsPlayerId = null;
  game.deadline = duration ? Date.now() + duration * 1000 : null;
}

function log(game, text, kind) {
  game.history.push({ id: ++game.sequence, text, kind });
  if (game.history.length > 100) game.history.shift();
}

function living(player) {
  return player.alive && !player.left;
}

function onlinePlayers(game) {
  return game.players.filter((player) => player.connected && !player.left);
}

export function isPackWolf(role) {
  return ['wolf', 'wolf-beauty', 'wolf-king', 'white-wolf-king', 'snow-wolf'].includes(role);
}

function canAttack(game, player) {
  return isPackWolf(player.role) || (LONE_WOLVES.has(player.role)
    && !game.players.some((member) => living(member) && isPackWolf(member.role)));
}

function actionKind(game, player) {
  if (game.hunterTurn?.playerId === player.id && !player.left) return 'hunter';
  if (!living(player)) return null;
  if (game.phase === 'discussion' && player.role === 'knight' && !player.publicRole) return 'knight';
  if (game.phase === 'discussion' && player.role === 'white-wolf-king') return 'explode';
  if (game.phase === 'vote' && (player.role !== 'fool' || !player.publicRole)) return 'vote';
  if (game.phase === 'night') {
    if (canAttack(game, player) && isTurnOf(game, 'wolf')) return 'wolf';
    if (!isTurnOf(game, player.role)) return null;
    if (NIGHT_ROLES.has(player.role)) return player.role;
  }
  if (game.phase === 'witch' && (player.potions?.save || player.potions?.poison)) return 'witch';
  return null;
}

function isTurnOf(game, step) {
  return !game.turn || game.turn.steps[game.turn.index] === step;
}

function nightSkillKind(game, player) {
  if (game.phase !== 'night' || !living(player) || !isTurnOf(game, player.role)) return null;
  if (player.role === 'wolf-beauty') return 'charm';
  if (player.role === 'gargoyle') return 'inspect';
  return null;
}

function actionFor(game, player, kind, moves = game.moves) {
  if (!kind) return null;
  const targets = eligibleTargets(game, player, kind).map(({ id }) => id);
  if (kind === 'witch') {
    const { attackedId, choice } = game.witchTurn;
    return {
      kind,
      targets: player.potions.poison ? targets : [],
      attackedId: player.potions.save ? attackedId : null,
      potion: choice?.potion ?? null,
      targetId: choice?.potion === 'poison' ? choice.targetId : null,
    };
  }
  return {
    kind,
    targets,
    submitted: moves.has(player.id),
    targetId: moves.get(player.id) ?? null,
  };
}

function eligibleTargets(game, player, kind) {
  const alive = game.players.filter(living);
  if (kind === 'wolf' || kind === 'explode') return alive.filter((target) => target.id !== player.id && !isPackWolf(target.role));
  if (kind === 'guard') return alive.filter((target) => target.id !== player.lastProtected);
  if (kind === 'silencer') return alive.filter(({ id }) => id !== player.id && id !== player.lastSilenced);
  if (kind === 'charm') return alive.filter(({ id }) => id !== player.id && id !== game.charmedPlayerId);
  if (kind === 'vote' && game.runoffCandidateIds) {
    return alive.filter(({ id }) => id !== player.id && game.runoffCandidateIds.includes(id));
  }
  return alive.filter((target) => target.id !== player.id);
}

function writableChannel(game, player) {
  if (game.narrator || player.left || game.pausedRemainingMs !== null) return null;
  if (game.phase === 'lobby' || game.phase === 'finished') return 'village';
  if (game.phase === 'last-words') return game.lastWordsPlayerId === player.id ? CHANNELS[game.phase] : null;
  if (!living(player) || (game.phase === 'night' && (!isPackWolf(player.role) || !player.roleRevealed))) return null;
  if (game.silencedPlayerId === player.id) return null;
  if (game.speech && currentSpeakerId(game) !== player.id) return null;
  return CHANNELS[game.phase];
}

function settleAfterDeparture(game) {
  if (game.pausedRemainingMs !== null || game.proceed || ['lobby', 'finished', 'witch'].includes(game.phase)) return;
  if (game.lastWordsPlayerId) {
    if (game.players.find(({ id }) => id === game.lastWordsPlayerId).left) resolveLastWords(game);
    return;
  }
  if (game.hunterTurn) {
    if (game.players.find(({ id }) => id === game.hunterTurn.playerId).left) resolveHunter(game);
    return;
  }
  if (!checkWinner(game)) advanceIfReady(game);
}

function advanceIfReady(game) {
  if (game.phase === 'witch') return;
  if (game.phase === 'deal') {
    const players = game.players.filter(living);
    if (players.every(({ id }) => game.deal.ready.has(id))) advancePhase(game);
    return;
  }
  if (game.speech) {
    const speaker = game.players.find(({ id }) => id === currentSpeakerId(game));
    if (!speaker || !living(speaker)) nextSpeaker(game);
    return;
  }
  const actors = game.players.filter((player) => actionKind(game, player));
  const nightActors = game.players.filter((player) => nightSkillKind(game, player));
  if ((actors.length || nightActors.length) && actors.every(({ id }) => game.moves.has(id))
    && nightActors.every(({ id }) => game.nightSkillMoves.has(id))) {
    if (game.turn) closeTurnSoon(game);
    else advancePhase(game);
  }
}

function openTurn(game) {
  const { turn } = game;
  const now = Date.now();
  turn.index++;
  game.phaseId++;
  const opening = turn.steps[turn.index] === 'close';
  // Missing roles are still called for a random time, so silence does not reveal who is out.
  const [shortest, longest] = TABLE_SECONDS.quiet;
  turn.quietUntil = now + (opening ? TABLE_SECONDS.close * 1000 : randomInt(shortest * 1000, longest * 1000));
  turn.latest = now + TABLE_SECONDS.turn * 1000;
  const acting = game.players.some((player) => actionKind(game, player) || nightSkillKind(game, player));
  game.deadline = acting ? turn.latest : turn.quietUntil;
}

function closeTurnSoon(game) {
  const { quietUntil, latest } = game.turn;
  game.deadline = Math.min(latest, Math.max(quietUntil, Date.now() + TABLE_SECONDS.settle * 1000));
}

function shiftTurn(game, amount) {
  if (!game.turn) return;
  game.turn.quietUntil += amount;
  game.turn.latest += amount;
}

// The table screen shows each result as its own step. Online games continue at once.
function announce(game, phase, proceed) {
  if (!game.narrator) {
    proceed();
    return;
  }
  enterPhase(game, phase, TABLE_SECONDS[phase]);
  game.proceed = proceed;
}

function canEndSpeech(game, player) {
  return (game.discussion.untimed || game.narrator !== null) && game.hostId === player.id;
}

function currentSpeakerId(game) {
  return game.speech?.order[game.speech.index] ?? null;
}

function beginDiscussion(game) {
  if (game.discussion.mode === 'free') {
    enterPhase(game, 'discussion', game.discussion.untimed ? null : game.discussion.seconds);
    return;
  }
  // Seats run in join order. Speech starts beside last night's wolf victim and goes around the table.
  const start = game.players.findIndex(({ id }) => id === game.wolfVictimId) + 1;
  const seats = [...game.players.slice(start), ...game.players.slice(0, start)];
  startSpeechTurns(game, seats.filter(living).map(({ id }) => id));
}

function startSpeechTurns(game, order) {
  game.speech = { order: order.filter((id) => id !== game.silencedPlayerId), index: -1 };
  nextSpeaker(game);
}

function nextSpeaker(game) {
  const { order } = game.speech;
  const phase = game.runoffCandidateIds ? 'tie-speech' : 'discussion';
  const { mode, seconds, untimed } = game.discussion;
  const timed = mode === 'turns' ? seconds : PHASE_SECONDS[phase];
  const duration = untimed ? null : timed;
  for (let index = game.speech.index + 1; index < order.length; index++) {
    const speaker = game.players.find(({ id }) => id === order[index]);
    // Untimed games are played face to face, so a sleeping phone must not cost its owner a turn.
    if (!speaker || !living(speaker) || (!speaker.connected && !untimed && !game.narrator)) continue;
    game.speech.index = index;
    enterPhase(game, phase, duration);
    return;
  }
  openVoting(game);
}

function openVoting(game) {
  enterPhase(game, 'vote');
  log(game, `第 ${game.round} 天開始${game.runoffCandidateIds ? '重投' : '投票'}。`, 'vote');
}

function tally(targets) {
  const counts = new Map();
  for (const target of targets) {
    if (target) counts.set(target, (counts.get(target) ?? 0) + 1);
  }
  const count = Math.max(0, ...counts.values());
  const leaders = [...counts.keys()].filter((id) => counts.get(id) === count);
  return { leaders, count };
}

function recordVision(game, player, { name, role }) {
  player.visions.push({ round: game.round, name, ...(player.role === 'gargoyle' ? { role } : { wolf: appearsWolf(role) }) });
}

function resolveNight(game) {
  const alive = game.players.filter(living);
  const wolves = alive.filter((player) => canAttack(game, player));
  const { leaders } = tally(wolves.map(({ id }) => game.moves.get(id)));
  const targetId = leaders.length > 1 ? leaders[randomInt(leaders.length)] : leaders[0] ?? null;
  const guard = alive.find(({ role }) => role === 'guard');
  const protectedId = guard ? game.moves.get(guard.id) ?? null : null;
  if (guard) guard.lastProtected = protectedId;

  const silencer = game.players.find(({ role }) => role === 'silencer');
  if (silencer) silencer.lastSilenced = game.moves.get(silencer.id) ?? null;

  const seer = alive.find(({ role }) => role === 'seer');
  const inspected = seer && alive.find(({ id }) => id === game.moves.get(seer.id));
  if (inspected && !game.turn) recordVision(game, seer, inspected);

  const gargoyle = alive.find(({ role }) => role === 'gargoyle');
  const identified = gargoyle && alive.find(({ id }) => id === game.nightSkillMoves.get(gargoyle.id));
  if (identified && !game.turn) recordVision(game, gargoyle, identified);

  const beauty = alive.find(({ role }) => role === 'wolf-beauty');
  game.charmedPlayerId = beauty ? game.nightSkillMoves.get(beauty.id) ?? null : null;

  const attackedId = targetId === protectedId ? null : targetId;
  if (game.players.some(({ role }) => role === 'witch')) {
    game.witchTurn = { attackedId, choice: null };
    enterPhase(game, 'witch');
    if (game.turn) openTurn(game);
    return;
  }
  finishNight(game, attackedId);
}

function resolveWitch(game) {
  const { attackedId, choice } = game.witchTurn;
  const witch = game.players.find((player) => player.role === 'witch' && living(player));
  if (!choice || !witch || choice.potion === 'skip') {
    finishNight(game, attackedId);
    return;
  }

  witch.potions[choice.potion] = false;
  if (choice.potion === 'save') finishNight(game, null);
  else finishNight(game, attackedId, choice.targetId);
}

function finishNight(game, attackedId, poisonedId = null) {
  const victims = game.players.filter((player) => living(player) && [attackedId, poisonedId].includes(player.id));
  game.wolfVictimId = victims.find(({ id }) => id === attackedId)?.id ?? null;
  for (const victim of victims) victim.alive = false;
  const charmed = eliminateCharmedPlayer(game, victims);
  const names = victims.map(({ name }) => name);
  if (charmed) names.push(charmed.name);
  game.note = names.length ? `昨夜，${names.join('、')} 出局。` : '昨夜是平安夜，沒有人出局。';
  const silencer = game.players.find(({ role }) => role === 'silencer');
  const silenced = game.players.find((player) => player.id === silencer?.lastSilenced && living(player));
  if (silenced) {
    game.silencedPlayerId = silenced.id;
    game.note += ` ${silenced.name} 今天被禁言。`;
  }
  game.bear = listenToBear(game);
  if (game.bear) game.note += game.bear === 'growl' ? ' 熊咆哮了！' : ' 熊沒有咆哮。';
  log(game, `第 ${game.round} 天。${game.note}`, victims.length ? 'out' : 'day');
  announce(game, 'dawn', () => finishElimination(game, victims.filter(({ left }) => !left), 'discussion'));
}

// The result is announced every day, so a quiet bear does not reveal that its tamer is out.
function listenToBear(game) {
  const tamer = game.players.find(({ role }) => role === 'bear-tamer');
  if (!tamer) return null;
  const circle = game.players.filter(living);
  const seat = circle.indexOf(tamer);
  if (seat === -1) return 'quiet';
  const neighbours = [circle.at(seat - 1), circle[(seat + 1) % circle.length]];
  return neighbours.some(({ role }) => appearsWolf(role)) ? 'growl' : 'quiet';
}

function resolveVote(game) {
  const ballots = game.players.filter((player) => actionKind(game, player) === 'vote').map(({ id }) => ({
    voterId: id,
    targetId: game.moves.get(id) ?? null,
    submitted: game.moves.has(id),
  }));
  const { leaders, count } = tally(ballots.map(({ targetId }) => targetId));
  const runoff = game.runoffCandidateIds !== null;
  const needsRunoff = !runoff && leaders.length > 1;
  const target = leaders.length === 1 ? game.players.find(({ id }) => id === leaders[0]) : null;
  const spared = target?.role === 'fool' && !target.publicRole;
  if (needsRunoff) {
    game.note = `最高票平手（${count} 票），並列玩家發言後重投。`;
  } else if (spared) {
    target.publicRole = true;
    game.note = `${target.name} 亮出愚者牌並免於放逐，往後只保留發言權。`;
  } else if (target) {
    target.alive = false;
    game.exiledPlayerId = target.id;
    game.note = `${target.name} 以 ${count} 票出局。`;
    const charmed = eliminateCharmedPlayer(game, [target]);
    if (charmed) game.note += ` ${charmed.name} 隨狼美人出局。`;
  } else {
    game.note = leaders.length > 1 ? '重投最高票仍平手，無人出局。' : '本輪無有效票，無人出局。';
  }
  game.voteHistory.push({ round: game.round, runoff, ballots, outcome: game.note });
  log(game, game.note, target && !spared ? 'out' : 'vote');
  announce(game, 'verdict', () => {
    if (needsRunoff) {
      game.runoffCandidateIds = game.players.filter(({ id }) => leaders.includes(id)).map(({ id }) => id);
      startSpeechTurns(game, game.runoffCandidateIds);
    } else if (target && !spared && !target.left) {
      game.lastWordsPlayerId = target.id;
      enterPhase(game, 'last-words', game.discussion.untimed ? null : PHASE_SECONDS['last-words']);
    } else {
      continueGame(game, 'night');
    }
  });
}

function resolveLastWords(game) {
  const player = game.players.find(({ id }) => id === game.lastWordsPlayerId);
  finishElimination(game, player.left ? [] : [player], 'night');
}

function resolveDuel(game, knight, opponent) {
  knight.publicRole = true;
  if (isWolfRole(opponent.role)) {
    opponent.alive = false;
    opponent.publicRole = true;
    if (opponent.role === 'wolf-beauty') game.charmedPlayerId = null;
    game.note = `騎士 ${knight.name} 決鬥成功，狼人 ${opponent.name} 出局。`;
    log(game, game.note, 'out');
    announce(game, 'verdict', () => continueGame(game, 'night'));
    return;
  }

  knight.alive = false;
  const result = `騎士 ${knight.name} 選中村民陣營的 ${opponent.name}，騎士出局。`;
  game.note += ` ${result}`;
  log(game, result, 'out');
  if (!checkWinner(game)) advanceIfReady(game);
}

function resolveExplosion(game, wolf, target) {
  wolf.alive = false;
  wolf.publicRole = true;
  target.alive = false;
  game.note = `白狼王 ${wolf.name} 自爆，帶走 ${target.name}。`;
  log(game, game.note, 'out');
  announce(game, 'verdict', () => finishElimination(game, [target], 'night'));
}

function eliminateCharmedPlayer(game, victims) {
  if (!game.charmedPlayerId || !victims.some(({ role }) => role === 'wolf-beauty')) return null;
  const target = game.players.find((player) => player.id === game.charmedPlayerId && living(player));
  game.charmedPlayerId = null;
  if (target) target.alive = false;
  return target;
}

function finishElimination(game, victims, nextPhase) {
  const [avenger, ...waiting] = victims.filter(({ role, left }) => AVENGERS.has(role) && !left);
  if (avenger) {
    game.hunterTurn = { playerId: avenger.id, role: avenger.role, waiting, nextPhase };
    enterPhase(game, 'hunter');
    log(game, `${ROLES[avenger.role].name} ${avenger.name} 可以反擊。`, 'hunter');
    return;
  }
  continueGame(game, nextPhase);
}

function resolveHunter(game) {
  const { playerId, role, waiting, nextPhase } = game.hunterTurn;
  const { name } = ROLES[role];
  const target = game.players.find((player) => player.id === game.moves.get(playerId) && living(player));
  if (target) {
    target.alive = false;
    const charmed = eliminateCharmedPlayer(game, [target]);
    const result = `${name}反擊，${target.name} 出局。${charmed ? ` ${charmed.name} 隨狼美人出局。` : ''}`;
    game.note += ` ${result}`;
    log(game, result, 'out');
  } else {
    log(game, `${name}放棄反擊。`, 'hunter');
  }
  // The player just shot may be able to strike back too.
  finishElimination(game, target ? [...waiting, target] : waiting, nextPhase);
}

function beginNight(game) {
  const gravekeeper = game.players.find((player) => player.role === 'gravekeeper' && living(player));
  const exiled = game.players.find(({ id }) => id === game.exiledPlayerId);
  if (gravekeeper && exiled) {
    gravekeeper.visions.push({ round: game.round - 1, name: exiled.name, wolf: appearsWolf(exiled.role) });
  }
  game.exiledPlayerId = null;
  game.silencedPlayerId = null;
  game.bear = null;
  enterPhase(game, 'night');
  if (game.narrator) {
    const roles = new Set(game.players.map(({ role }) => role));
    const called = TABLE_NIGHT.filter((step) => step === 'wolf' || (roles.has(step) && (step !== 'gravekeeper' || game.round > 1)));
    game.turn = { steps: ['close', ...called, ...(roles.has('witch') ? ['witch'] : [])], index: -1, quietUntil: 0, latest: 0 };
    openTurn(game);
  }
  log(game, `第 ${game.round} 夜開始。`, 'night');
}

function continueGame(game, nextPhase) {
  if (checkWinner(game)) return;
  if (nextPhase === 'discussion') {
    beginDiscussion(game);
    return;
  }
  if (nextPhase === 'night') {
    game.round++;
    beginNight(game);
    return;
  }
  enterPhase(game, nextPhase);
}

function checkWinner(game) {
  const alive = game.players.filter(living);
  const wolves = alive.filter(({ role }) => isWolfRole(role)).length;
  if (wolves === 0) game.winner = 'village';
  else if (wolves >= alive.length - wolves) game.winner = 'wolf';
  else return false;

  enterPhase(game, 'finished');
  chooseHost(game, true);
  log(game, game.winner === 'wolf' ? '狼人陣營獲勝！' : '村民陣營獲勝！', 'win');
  return true;
}
