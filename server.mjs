import { randomBytes, randomInt } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import {
  GameError, addPlayer, advancePhase, advanceTable, beginVote, chooseHost, createGame, finishLastWords, finishSpeech, isPackWolf,
  playerNamed, postMessage, readyForNight, rematch, removePlayer, revealRole, setDiscussion, setMode, setPaused,
  setSeats, setWolfDraft, startGame, submitMove, submitPotion, viewFor,
} from './game.mjs';
import { ROLES, ROOM_CODE } from './public/rules.mjs';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_LIMIT = 200;
const ROOM_IDLE_MS = 2 * 60 * 60 * 1000;
const SEAT_GRACE_MS = 90 * 1000;
const HOST_GRACE_MS = 15 * 1000;
const STREAM_LIMIT = 3;
const HEARTBEAT_MS = 5 * 1000;
const SEAT_SILENCE_MS = 20 * 1000;
const rooms = new Map();

const files = await Promise.all([
  ['/', 'index.html', 'text/html; charset=utf-8'],
  ['/styles.css', 'styles.css', 'text/css; charset=utf-8'],
  ['/app.mjs', 'app.mjs', 'text/javascript; charset=utf-8'],
  ['/rules.mjs', 'rules.mjs', 'text/javascript; charset=utf-8'],
  ['/sound.mjs', 'sound.mjs', 'text/javascript; charset=utf-8'],
  ['/narrator.mjs', 'narrator.mjs', 'text/javascript; charset=utf-8'],
  ['/icons.mjs', 'icons.mjs', 'text/javascript; charset=utf-8'],
  ['/vendor/qrcode.mjs', 'vendor/qrcode.mjs', 'text/javascript; charset=utf-8'],
  ['/assets/icon.svg', 'assets/icon.svg', 'image/svg+xml'],
  ['/assets/moonveil.webp', 'assets/moonveil.webp', 'image/webp'],
  ...Object.values(ROLES).map(({ card }) => [card, card.slice(1), 'image/webp']),
].map(async ([path, file, type]) => [path, {
  type,
  data: await readFile(new URL(`./public/${file}`, import.meta.url)),
  cache: path.startsWith('/assets/') ? 'public, max-age=86400' : 'no-cache',
}]));
const staticFiles = new Map(files);

const server = createServer(async (request, response) => {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader('Content-Security-Policy', "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
  try {
    if (!URL.canParse(request.url, 'http://localhost')) throw new GameError('網址格式不正確。', 400);
    const { pathname } = new URL(request.url, 'http://localhost');
    const file = staticFiles.get(pathname);
    if (file && (request.method === 'GET' || request.method === 'HEAD')) {
      response.writeHead(200, { 'Content-Type': file.type, 'Cache-Control': file.cache, 'Content-Length': file.data.length });
      response.end(request.method === 'HEAD' ? undefined : file.data);
      return;
    }
    await handleApi(request, response, pathname);
  } catch (error) {
    if (response.destroyed) return;
    if (response.headersSent) {
      response.end();
      return;
    }
    if (error instanceof GameError) {
      reply(response, error.status, { error: error.message });
    } else {
      console.error(error);
      reply(response, 500, { error: '伺服器暫時無法處理，請稍後再試。' });
    }
  }
});

async function handleApi(request, response, path) {
  if (request.method === 'POST' && path === '/api/rooms') {
    const { name, table = false } = await readJson(request);
    if (typeof table !== 'boolean') throw new GameError('請選擇房間類型。', 400);
    if (rooms.size >= ROOM_LIMIT) throw new GameError('目前房間太多，請稍後再試。', 503);
    let code;
    do {
      code = Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
    } while (rooms.has(code));
    const room = { game: createGame(code, table), sessions: new Map(), timer: null, lastActivity: Date.now() };
    const entry = table ? openSession(room, room.game.narrator) : register(room, name);
    rooms.set(code, room);
    reply(response, 201, entry);
    return;
  }

  const match = /^\/api\/rooms\/([^/]+)\/(join|stream|action)$/.exec(path);
  if (!match || !ROOM_CODE.test(match[1])) throw new GameError('找不到這個頁面。', 404);
  const [, code, operation] = match;
  const body = request.method === 'POST' ? await readJson(request) : null;
  const room = rooms.get(code);
  if (!room) throw new GameError('找不到這個房間，請確認房間碼。', 404);

  if (request.method === 'POST' && operation === 'join') {
    const entry = reclaimSeat(room, body.name) ?? register(room, body.name);
    publish(room);
    reply(response, 201, entry);
    return;
  }

  const token = request.headers.authorization?.match(/^Bearer ([\w-]{43})$/)?.[1];
  const session = room.sessions.get(token);
  if (!session) throw new GameError('你的座位已失效，請重新加入房間。', 401);

  if (request.method === 'GET' && operation === 'stream') {
    stream(room, session, response);
    return;
  }

  if (request.method === 'POST' && operation === 'action') {
    handleAction(room, session, body);
    reply(response, 200, { ok: true });
    return;
  }

  throw new GameError('不支援這個操作。', 405);
}

function handleAction(room, session, body) {
  const { game } = room;
  session.lastSeen = Date.now();
  if (body.type === 'alive') return;
  if (game.deadline && game.deadline <= Date.now()) {
    advancePhase(game);
    publish(room);
  }
  const { player } = session;
  const { type, phaseId, dealId, targetId, channel, message, mode, potion, customRoles, seconds, untimed, order } = body;
  if (type === 'leave' && player === game.narrator) {
    closeRoom(room);
    return;
  }
  if (type === 'leave') {
    dropSession(room, session);
    removePlayer(game, player);
    if (room.sessions.size === 0) closeRoom(room);
    else publish(room);
    return;
  }

  if (!player.connected) throw new GameError('正在恢復連線，請稍後重試。');
  switch (type) {
    case 'set-mode':
      setMode(game, player, phaseId, mode, customRoles);
      break;
    case 'set-discussion':
      setDiscussion(game, player, phaseId, mode, seconds, untimed);
      break;
    case 'set-seats':
      setSeats(game, player, phaseId, order);
      break;
    case 'start':
      startGame(game, player, phaseId);
      break;
    case 'reveal-role':
      revealRole(game, player, dealId);
      break;
    case 'deal-ready':
      readyForNight(game, player, phaseId);
      break;
    case 'rematch':
      rematch(game, player, phaseId);
      break;
    case 'begin-vote':
      beginVote(game, player, phaseId);
      break;
    case 'advance':
      advanceTable(game, player, phaseId);
      break;
    case 'finish-speech':
      finishSpeech(game, player, phaseId);
      break;
    case 'finish-last-words':
      finishLastWords(game, player, phaseId);
      break;
    case 'pause':
    case 'resume':
      setPaused(game, player, phaseId, type === 'pause');
      break;
    case 'wolf-draft':
      if (setWolfDraft(game, player, phaseId, targetId)) publishWolfDrafts(room);
      return;
    case 'move':
    case 'night-skill':
      submitMove(game, player, phaseId, targetId, type);
      break;
    case 'potion':
      submitPotion(game, player, phaseId, potion, targetId);
      break;
    case 'message':
      postMessage(game, player, channel, message, phaseId);
      break;
    default:
      throw new GameError('無法辨識這個操作。', 400);
  }

  if (type === 'start' || type === 'rematch') {
    const seats = new Set([game.narrator?.id, ...game.players.map(({ id }) => id)]);
    for (const member of room.sessions.values()) {
      if (!seats.has(member.player.id)) dropSession(room, member);
    }
  }
  publish(room);
}

function register(room, name) {
  return openSession(room, addPlayer(room.game, name));
}

function openSession(room, player) {
  const token = randomBytes(32).toString('base64url');
  const session = { token, player, streams: new Set(), graceTimer: null, opened: false, lastSeen: 0 };
  room.sessions.set(token, session);
  holdSeat(room, session);
  return { code: room.game.code, token, state: viewFor(room.game, player) };
}

// Friends often return from another browser or phone, where the old token is missing.
// An offline seat can be taken back by its nickname, which retires the old token.
function reclaimSeat(room, name) {
  const player = playerNamed(room.game, name);
  const session = player && [...room.sessions.values()].find((entry) => entry.player === player);
  if (!session?.opened || player.connected) return null;
  room.sessions.delete(session.token);
  session.token = randomBytes(32).toString('base64url');
  room.sessions.set(session.token, session);
  holdSeat(room, session);
  return { code: room.game.code, token: session.token, state: viewFor(room.game, player) };
}

function stream(room, session, response) {
  clearTimeout(session.graceTimer);
  response.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-store, no-transform',
    'X-Accel-Buffering': 'no',
  });
  response.write(': connected\n\n');
  session.streams.add(response);
  // Dropped mobile connections can look open for minutes, so a new one replaces the oldest.
  if (session.streams.size > STREAM_LIMIT) {
    const [oldest] = session.streams;
    session.streams.delete(oldest);
    oldest.end('event: replaced\ndata: {}\n\n');
  }
  session.player.connected = true;
  session.player.away = false;
  session.opened = true;
  session.lastSeen = Date.now();
  chooseHost(room.game, room.game.phase === 'finished');
  publish(room);

  response.on('close', () => {
    session.streams.delete(response);
    if (!room.sessions.has(session.token) || session.streams.size) return;
    session.player.connected = false;
    holdSeat(room, session);
    chooseHost(room.game, room.game.phase === 'finished');
    publish(room);
  });
}

function holdSeat(room, session) {
  clearTimeout(session.graceTimer);
  const keepsSeat = () => room.game.phase !== 'lobby' || session.player === room.game.narrator;
  session.graceTimer = setTimeout(() => {
    if (session.player.connected) return;
    if (keepsSeat()) {
      session.player.away = true;
      chooseHost(room.game);
      publish(room, false);
      return;
    }
    dropSession(room, session);
    removePlayer(room.game, session.player);
    if (room.sessions.size === 0) closeRoom(room);
    else publish(room);
  }, keepsSeat() ? HOST_GRACE_MS : SEAT_GRACE_MS);
  session.graceTimer.unref();
}

function publish(room, playerActivity = true) {
  const { game } = room;
  if (playerActivity) room.lastActivity = Date.now();
  clearTimeout(room.timer);
  if (game.deadline) {
    room.timer = setTimeout(() => {
      advancePhase(game);
      publish(room, false);
    }, Math.max(0, game.deadline - Date.now()));
    room.timer.unref();
  }
  for (const session of room.sessions.values()) sendSnapshot(game, session);
}

function publishWolfDrafts(room) {
  room.lastActivity = Date.now();
  for (const session of room.sessions.values()) {
    const { player } = session;
    if (player.roleRevealed && isPackWolf(player.role)) sendSnapshot(room.game, session);
  }
}

function sendSnapshot(game, { player, streams }) {
  if (!streams.size) return;
  const frame = `data: ${JSON.stringify(viewFor(game, player))}\n\n`;
  for (const response of streams) writeStream(response, frame);
}

function writeStream(response, frame) {
  if (response.writableEnded || response.destroyed) return;
  if (response.writableLength > 512 * 1024) response.destroy();
  else response.write(frame);
}

function dropSession(room, session) {
  room.sessions.delete(session.token);
  clearTimeout(session.graceTimer);
  for (const response of session.streams) response.end();
}

function closeRoom(room) {
  clearTimeout(room.timer);
  rooms.delete(room.game.code);
  for (const session of room.sessions.values()) dropSession(room, session);
}

const keepAlive = setInterval(() => {
  for (const room of rooms.values()) {
    let connected = false;
    for (const { streams, lastSeen } of room.sessions.values()) {
      // A phone that changes network never closes its old connection. Closing it here frees the seat.
      const silent = Date.now() - lastSeen > SEAT_SILENCE_MS;
      for (const response of streams) {
        if (silent) {
          response.destroy();
          continue;
        }
        connected = true;
        writeStream(response, ': heartbeat\n\n');
      }
    }
    if (!connected && Date.now() - room.lastActivity > ROOM_IDLE_MS) closeRoom(room);
  }
}, HEARTBEAT_MS);
keepAlive.unref();

async function readJson(request) {
  if (!request.headers['content-type']?.startsWith('application/json')) {
    throw new GameError('請使用 JSON 格式送出資料。', 415);
  }
  const maxBytes = 4096;
  if (Number(request.headers['content-length']) > maxBytes) throw new GameError('送出的資料太長。', 413);
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxBytes) throw new GameError('送出的資料太長。', 413);
    chunks.push(chunk);
  }
  let body;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new GameError('無法讀取送出的資料。', 400);
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new GameError('資料格式不正確。', 400);
  return body;
}

function reply(response, status, value) {
  // An idle connection kept for reuse would stall the first request after a phone changes network.
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'close',
  });
  response.end(JSON.stringify(value));
}

const host = process.env.HOST || '0.0.0.0';
const port = Number(process.env.PORT ?? 3000);
server.listen(port, host, () => {
  const address = host === '0.0.0.0' ? 'localhost' : host;
  console.log(`霧月村已啟動 http://${address}:${server.address().port}`);
});
