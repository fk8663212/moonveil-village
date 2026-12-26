import { icon } from './icons.mjs';
import {
  DISCUSSION_MODES, DISCUSSION_SECONDS, MAX_PLAYERS, MIN_PLAYERS, MODES, NAME_LIMIT, PHASE_SECONDS, ROLES, ROOM_CODE,
  boardLimits, countRoles, customRoleError, discussionError, roleCounts,
} from './rules.mjs';
import { NIGHT_STEPS, linesFor, silence, speak } from './narrator.mjs';
import { cueFor, playCue, unlockSound } from './sound.mjs';
import qrcode from './vendor/qrcode.mjs';

const $ = (id) => document.getElementById(id);
const avatarColors = ['violet', 'teal', 'gold', 'rose'];
const sessionKey = 'moonveil-seat';
const lastSeatKey = 'moonveil-last-seat';
const soundKey = 'moonveil-sound';
// The server sends a heartbeat every 5 seconds.
const STREAM_SILENCE_MS = 15_000;
const REQUEST_TIMEOUT_MS = 8_000;
const timeFormat = new Intl.DateTimeFormat('zh-Hant', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const actionText = {
  wolf: ['點選座位後確認襲擊，也可以選擇不襲擊。', '確認襲擊', '不襲擊'],
  charm: ['可魅惑一位其他玩家，同一人須隔夜才能再次魅惑。', '確認魅惑', '不魅惑'],
  inspect: ['選擇一位其他玩家，查驗對方的確切身分。', '確認查驗', '跳過查驗'],
  seer: ['選擇一位其他玩家查驗。', '確認查驗', '跳過'],
  guard: ['選擇一位玩家保護。可保護自己，同一人須隔夜才能再守。', '確認保護', '跳過'],
  silencer: ['選擇一位其他玩家，對方明天白天不能發言。不能連續兩晚選同一人。', '確認禁言', '不禁言'],
  vote: ['選擇一位其他玩家投票放逐。', '確認投票', '棄票'],
  runoff: ['從平票候選人中選一位，或選擇棄票。', '確認重投', '棄票'],
  hunter: ['選擇一位存活玩家一起出局，或放棄反擊。', '確認反擊', '放棄反擊'],
  knight: ['你可以在討論時選擇一位玩家決鬥。本局限一次。', '確認決鬥'],
  explode: ['你可以在討論時自爆，帶走一位玩家並直接入夜。送出後不能取消。', '確認自爆'],
};
// Day skills are used openly, but offering one would give the role away.
const daySkills = ['knight', 'explode'];
const activityIcons = {
  join: 'users', deal: 'cards', night: 'moon', day: 'sun', out: 'flag', vote: 'vote', hunter: 'bow',
  pause: 'pause', resume: 'play', win: 'crown',
};
const rendered = new WeakMap();
const chatDrafts = new Map();

let mode = 'create';
let session = null;
let controller = null;
let room = null;
let connected = false;
let clockOffset = 0;
let targetDraft;
let activeMove = 'move';
let activeChannel = 'village';
let displayedChannel = null;
let actionPending = false;
let chatPending = false;
let entryPending = false;
let animateFlip = false;
let toastTimer;
let soundOn = getStorage('localStorage', soundKey) !== 'off';
let warningPhase = null;
let peeking = false;
let seatOrder = [];
let lastByteAt = 0;
let retryDelay = 500;
let dropStream = () => {};
let retryNow = () => {};
let wakeLock = null;

for (const element of document.querySelectorAll('[data-icon]')) element.innerHTML = icon(element.dataset.icon);
$('role-cards').innerHTML = roleCards();

const invitedCode = new URL(location.href).searchParams.get('room')?.trim().toUpperCase();
const previous = storedSession('sessionStorage', sessionKey);
const lastName = getStorage('localStorage', 'moonveil-name');
if (lastName) $('nickname').value = lastName;
if (ROOM_CODE.test(invitedCode ?? '')) setEntryMode('join', invitedCode);
if (previous && (!invitedCode || previous.code === invitedCode)) openRoom(previous);
else updateRejoin();

for (const type of ['pointerup', 'keydown']) document.addEventListener(type, unlockSound);
document.addEventListener('visibilitychange', resumeConnection);
window.addEventListener('online', resumeConnection);
$('rejoin-button').addEventListener('click', () => {
  const seat = storedSession('localStorage', lastSeatKey);
  if (seat) openRoom(seat);
  else updateRejoin();
});

$('entry-tabs').addEventListener('click', (event) => {
  const button = event.target.closest('[data-mode]');
  if (button) setEntryMode(button.dataset.mode);
});
$('entry-tabs').addEventListener('keydown', (event) => {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  event.preventDefault();
  let next = mode === 'create' ? 'join' : 'create';
  if (event.key === 'Home') next = 'create';
  if (event.key === 'End') next = 'join';
  setEntryMode(next);
  $(`${next}-tab`).focus();
});
$('room-code').addEventListener('input', (event) => {
  event.target.value = event.target.value.toUpperCase().replace(/[^A-Z2-9]/g, '');
});
$('entry-form').addEventListener('submit', enterRoom);
$('room-type').addEventListener('change', updateEntryFields);
$('chat-form').addEventListener('submit', sendChat);
$('rules-link').addEventListener('click', showRules);
$('roles-link').addEventListener('click', (event) => {
  if (!$('landing').hidden) return;
  event.preventDefault();
  showDialog('村莊的角色', `<div class="role-grid">${roleCards()}</div>`, 'role-dialog');
});
$('dialog-close').addEventListener('click', () => $('dialog').close());
$('home-link').addEventListener('click', (event) => {
  if (!session) return;
  event.preventDefault();
  if (room) askLeave();
  else closeRoom();
});
$('cancel-resume').addEventListener('click', () => closeRoom());

document.addEventListener('click', (event) => {
  const tab = event.target.closest('#chat-tabs [data-channel]');
  if (tab) {
    setChannel(tab.dataset.channel);
    renderChat();
    return;
  }
  const button = event.target.closest('button[data-command]');
  if (!button || button.disabled || !room) return;
  const { command, target } = button.dataset;
  switch (command) {
    case 'select':
      if (sharesWolfDraft(room.you)) {
        sendAction('wolf-draft', { targetId: draftTarget(room.you) === target ? null : target });
        break;
      }
      targetDraft = target;
      renderRoom();
      break;
    case 'choose-night-move':
      activeMove = target;
      targetDraft = undefined;
      renderRoom();
      break;
    case 'confirm':
      sendAction(activeMove, { targetId: draftTarget(room.you) });
      break;
    case 'skip':
      sendAction(activeMove, { targetId: null });
      break;
    case 'toggle-sound':
      soundOn = !soundOn;
      saveStorage('localStorage', soundKey, soundOn ? 'on' : 'off');
      if (soundOn) playCue('turn');
      else silence();
      renderRoom();
      break;
    case 'test-voice':
      speak([{ text: '天黑，請閉眼。' }]);
      break;
    case 'peek':
      peeking = !peeking;
      renderRoom();
      break;
    case 'pick-board':
      showBoardPicker();
      break;
    case 'pick-discussion':
      showDiscussionPicker();
      break;
    case 'pick-seats':
      showSeatPicker();
      break;
    case 'order-seat':
      seatOrder = seatOrder.includes(target) ? seatOrder.filter((id) => id !== target) : [...seatOrder, target];
      updateSeatPicker();
      break;
    case 'clear-seats':
      seatOrder = [];
      updateSeatPicker();
      break;
    case 'reveal-role':
      sendAction('reveal-role', { dealId: room.dealId });
      break;
    case 'potion-save':
      sendAction('potion', { potion: 'save' });
      break;
    case 'potion-poison':
      sendAction('potion', { potion: 'poison', targetId: targetDraft });
      break;
    case 'potion-skip':
      sendAction('potion', { potion: 'skip' });
      break;
    case 'copy-code':
      copy(room.code, '已複製房間碼。');
      break;
    case 'invite':
      showInvitation();
      break;
    case 'view-votes':
      showVoteHistory();
      break;
    case 'focus-chat':
      setChannel('village');
      renderChat();
      $('chat-input').focus();
      break;
    case 'copy-invite': {
      const input = $('invite-link');
      copy(input.value, '已複製邀請連結。', input);
      break;
    }
    case 'ask-leave':
      askLeave();
      break;
    case 'cancel-leave':
      $('dialog').close();
      break;
    case 'leave':
      $('dialog').close();
      sendAction('leave');
      break;
    case 'start':
    case 'deal-ready':
    case 'advance':
    case 'begin-vote':
    case 'finish-speech':
    case 'finish-last-words':
    case 'pause':
    case 'resume':
    case 'rematch':
      sendAction(command);
      break;
  }
});

setInterval(() => {
  updateCountdown();
  // After a network change a request can hang on a dead connection, so new attempts time out too.
  if (session && Date.now() - lastByteAt > (connected ? STREAM_SILENCE_MS : REQUEST_TIMEOUT_MS)) dropStream();
}, 250);

function setEntryMode(next, code) {
  mode = next;
  const joining = next === 'join';
  for (const tab of $('entry-tabs').querySelectorAll('button')) {
    const selected = tab.dataset.mode === mode;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
  }
  $('entry-panel').setAttribute('aria-labelledby', `${mode}-tab`);
  $('room-field').hidden = !joining;
  $('room-code').required = joining;
  $('room-type').hidden = joining;
  updateEntryFields();
  if (code) $('room-code').value = code;
  $('enter-label').textContent = joining ? '加入房間' : '建立房間';
  $('entry-note').hidden = joining;
  setEntryError('');
}

function createsTable() {
  return mode === 'create' && $('entry-form').elements.type.value === 'table';
}

function updateEntryFields() {
  const table = createsTable();
  $('name-field').hidden = table;
  $('nickname').required = !table;
}

function setEntryError(message) {
  $('entry-error').textContent = message;
  $('entry-error').hidden = !message;
}

async function enterRoom(event) {
  event.preventDefault();
  if (entryPending) return;
  const name = $('nickname').value.trim();
  const code = $('room-code').value.trim().toUpperCase();
  setEntryError('');
  const table = createsTable();
  if (!table && (!name || [...name].length > NAME_LIMIT)) {
    setEntryError(`暱稱須為 1–${NAME_LIMIT} 字。`);
    $('nickname').focus();
    return;
  }
  if (mode === 'join' && !ROOM_CODE.test(code)) {
    setEntryError('請輸入有效的 6 碼房間碼。');
    $('room-code').focus();
    return;
  }
  entryPending = true;
  $('enter-button').disabled = true;
  $('enter-label').textContent = '連線中…';
  try {
    const entry = await post(mode === 'join' ? `/api/rooms/${code}/join` : '/api/rooms', table ? { table } : { name });
    if (!table) saveStorage('localStorage', 'moonveil-name', name);
    openRoom(entry);
  } catch (error) {
    setEntryError(error.message);
  } finally {
    entryPending = false;
    $('enter-button').disabled = false;
    $('enter-label').textContent = mode === 'join' ? '加入房間' : '建立房間';
  }
}

function openRoom(entry) {
  controller?.abort();
  controller = new AbortController();
  session = { code: entry.code, token: entry.token };
  saveStorage('sessionStorage', sessionKey, JSON.stringify(session));
  saveStorage('localStorage', lastSeatKey, JSON.stringify(session));
  keepScreenOn();
  history.replaceState(null, '', inviteUrl(session.code));
  connected = false;
  room = null;
  activeChannel = 'village';
  displayedChannel = null;
  chatDrafts.clear();
  $('chat-input').value = '';
  showScreen(entry.state ? 'room' : 'resume');
  if (entry.state) applySnapshot(entry.state);
  watchRoom(session, controller.signal);
}

// Phones freeze background pages, so check the stream as soon as the player looks again.
function resumeConnection() {
  if (document.visibilityState !== 'visible' || !session) return;
  keepScreenOn();
  retryDelay = 500;
  if (!connected || Date.now() - lastByteAt > 7_000) dropStream();
  retryNow();
}

// Only available over HTTPS or localhost. Elsewhere the phone keeps its own sleep setting.
async function keepScreenOn() {
  if (!navigator.wakeLock || (wakeLock && !wakeLock.released)) return;
  try {
    wakeLock = await navigator.wakeLock.request('screen');
    if (!session) releaseScreen();
  } catch {
    // The game works without it.
  }
}

function releaseScreen() {
  wakeLock?.release().catch(() => {});
  wakeLock = null;
}

function forgetSeat(token) {
  if (storedSession('localStorage', lastSeatKey)?.token === token) saveStorage('localStorage', lastSeatKey, null);
}

function updateRejoin() {
  const seat = storedSession('localStorage', lastSeatKey);
  $('rejoin-button').hidden = !seat;
  if (seat) $('rejoin-label').textContent = `回到上一局 ${seat.code}`;
}

function closeRoom(message = '') {
  const code = session?.code;
  controller?.abort();
  controller = null;
  session = null;
  room = null;
  connected = false;
  saveStorage('sessionStorage', sessionKey, null);
  history.replaceState(null, '', '/');
  if ($('dialog').open) $('dialog').close();
  releaseScreen();
  silence();
  showScreen('landing');
  updateRejoin();
  setEntryMode(message ? 'join' : 'create', message ? code : null);
  setEntryError(message);
}

function showScreen(screen) {
  for (const name of ['landing', 'resume', 'room']) $(name).hidden = name !== screen;
  window.scrollTo(0, 0);
}

async function watchRoom(current, signal) {
  retryDelay = 500;
  while (!signal.aborted) {
    const attempt = new AbortController();
    const abort = () => attempt.abort();
    signal.addEventListener('abort', abort, { once: true });
    dropStream = abort;
    lastByteAt = Date.now();
    try {
      const response = await fetch(`/api/rooms/${current.code}/stream`, {
        headers: { Authorization: `Bearer ${current.token}` },
        cache: 'no-store',
        signal: attempt.signal,
      });
      if (response.status === 401 || response.status === 404) {
        const result = await response.json();
        if (!signal.aborted) {
          forgetSeat(current.token);
          closeRoom(result.error);
        }
        return;
      }
      if (!response.ok || !response.body) throw new Error('無法讀取房間狀態');

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      while (!signal.aborted) {
        const { value, done } = await reader.read();
        if (done || signal.aborted) break;
        lastByteAt = Date.now();
        buffer += decoder.decode(value, { stream: true });
        let boundary;
        while ((boundary = buffer.indexOf('\n\n')) !== -1) {
          const frame = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          if (frame.startsWith('event: replaced')) {
            closeRoom('你的座位已在其他分頁開啟，這個分頁已中斷連線。');
            return;
          }
          if (frame === ': heartbeat') {
            // Answering lets the server notice phones that vanished without closing the connection.
            post(`/api/rooms/${current.code}/action`, { type: 'alive' }, current.token).catch(() => {});
          }
          if (!frame.startsWith('data: ')) continue;
          connected = true;
          retryDelay = 500;
          applySnapshot(JSON.parse(frame.slice(6)));
        }
      }
    } catch {
      // A new stream will return a full snapshot after a network interruption.
    }
    signal.removeEventListener('abort', abort);
    if (signal.aborted) return;
    connected = false;
    if (room) renderRoom();
    await new Promise((resolve) => {
      retryNow = resolve;
      setTimeout(resolve, retryDelay);
    });
    retryDelay = Math.min(5000, retryDelay * 2);
  }
}

function applySnapshot(snapshot) {
  const enteringDeal = snapshot.phase === 'deal' && room?.dealId !== snapshot.dealId;
  if (enteringDeal) animateFlip = false;
  const cue = cueFor(room, snapshot);
  const narrating = snapshot.narratorId === snapshot.you.id;
  // Face to face, only the shared screen makes sound. A phone would point at its owner.
  if (cue && soundOn && (narrating || !snapshot.narratorId)) playCue(cue);
  if (narrating) {
    const lines = linesFor(room, snapshot);
    if (lines.length && soundOn) speak(lines);
    if (snapshot.pausedRemainingMs !== null) silence();
  }
  if (snapshot.phase === 'deal' && room?.dealId === snapshot.dealId && !room.you.role && snapshot.you.role) animateFlip = true;
  if (room?.phase !== snapshot.phase || room.nightStep !== snapshot.nightStep) peeking = false;
  if (!room || room.phase !== snapshot.phase || room.round !== snapshot.round
    || room.speech?.playerId !== snapshot.speech?.playerId || room.avenger?.playerId !== snapshot.avenger?.playerId || room.dealId !== snapshot.dealId || room.nightStep !== snapshot.nightStep) {
    targetDraft = undefined;
    activeMove = 'move';
    const speaking = snapshot.speech?.playerId === snapshot.you.id || snapshot.lastWordsPlayerId === snapshot.you.id;
    if (activeChannel !== 'history' || speaking) {
      setChannel(snapshot.phase === 'night' && snapshot.you.team.length ? 'wolf' : 'village');
    }
  }
  if (!selectedAction(snapshot.you)) {
    activeMove = snapshot.you.nightSkill ? 'night-skill' : 'move';
    targetDraft = undefined;
  }
  if (!selectedAction(snapshot.you)?.targets.includes(targetDraft)) targetDraft = undefined;
  room = snapshot;
  clockOffset = snapshot.sentAt - Date.now();
  if ($('room').hidden) showScreen('room');
  renderRoom();
  if (enteringDeal) window.scrollTo(0, 0);
}

async function post(path, body, token) {
  let response;
  let result;
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), REQUEST_TIMEOUT_MS);
  try {
    response = await fetch(path, {
      method: 'POST',
      signal: timeout.signal,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });
    result = await response.json().catch(() => ({}));
  } catch {
    throw new Error('無法連上伺服器，請確認網路後重試。');
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok) {
    const error = new Error(result.error ?? '這個操作暫時無法完成。');
    error.status = response.status;
    throw error;
  }
  return result;
}

async function sendAction(type, additional = {}) {
  if (!session || actionPending || (!connected && type !== 'leave')) return;
  const current = session;
  const phaseId = room.phaseId;
  const formId = { 'set-mode': 'board-form', 'set-discussion': 'discussion-form', 'set-seats': 'seats-form' }[type];
  const form = formId ? $(formId) : null;
  actionPending = true;
  renderRoom();
  try {
    await post(`/api/rooms/${current.code}/action`, { type, phaseId, ...additional }, current.token);
    if (session === current) {
      if (type === 'leave') {
        forgetSeat(current.token);
        closeRoom();
      }
      if (form?.isConnected && $('dialog').open) $('dialog').close();
      if (['move', 'night-skill', 'potion'].includes(type) && room.phaseId === phaseId) targetDraft = undefined;
    }
  } catch (error) {
    if (session === current) {
      const feedback = form?.querySelector('[data-settings-error]');
      if (type === 'leave' && [401, 404].includes(error.status)) {
        forgetSeat(current.token);
        closeRoom();
      }
      else if (feedback?.isConnected && $('dialog').open) {
        feedback.textContent = error.message;
        feedback.hidden = false;
      } else toast(error.message, true);
    }
  } finally {
    actionPending = false;
    if (room) renderRoom();
  }
}

async function sendChat(event) {
  event.preventDefault();
  if (!connected || chatPending || room?.you.channel !== activeChannel) return;
  const input = $('chat-input');
  const draft = input.value;
  const message = draft.trim();
  if (!message) return;
  const current = session;
  const channel = activeChannel;
  const phaseId = room.phaseId;
  chatPending = true;
  renderRoom();
  try {
    await post(`/api/rooms/${current.code}/action`, { type: 'message', channel, message, phaseId }, current.token);
    if (session === current && channel === activeChannel && input.value === draft) input.value = '';
    if (session === current && channel !== activeChannel && chatDrafts.get(channel) === draft) chatDrafts.delete(channel);
  } catch (error) {
    if (session === current) toast(error.message, true);
  } finally {
    chatPending = false;
    if (room) renderRoom();
  }
}

function renderRoom() {
  const host = room.hostId === room.you.id;
  const narrating = isNarrator();
  const online = room.players.filter(({ connected: present, left }) => present && !left).length;
  const alive = room.players.filter((player) => player.alive && !player.left).length;
  const me = playerById(room.you.id);
  const limits = boardLimits(room.mode, room.customRoles);
  const titles = {
    dawn: '天亮了', verdict: '白天結果', lobby: '村莊大廳', deal: '發放身分牌', night: '夜幕降臨', witch: '夜幕降臨', discussion: '天亮了',
    vote: room.runoffCandidateIds ? '平票重投' : '村民表決', 'tie-speech': '平票發言',
    'last-words': '放逐遺言', hunter: '出局結算', finished: '對局結束',
  };
  const paused = room.pausedRemainingMs !== null;
  const busy = !connected || actionPending;
  const disabled = busy || paused;
  $('connection-banner').hidden = connected;
  $('pause-banner').hidden = !paused;
  const pauseControl = host && (paused || room.deadline !== null || room.nightStep)
    ? `<button class="button${paused ? ' primary' : ''}" type="button" data-command="${paused ? 'resume' : 'pause'}" data-focus="pause-game"${busy ? ' disabled' : ''}>
      ${paused ? `${icon('play')}繼續遊戲` : `${icon('pause')}暫停遊戲`}</button>` : '';
  patch($('room-heading'), `<div class="room-heading">
    <div><p class="room-kicker"><i class="dot${connected ? ' online' : ''}"></i>${connected ? '已連線' : '連線中'}<span>·</span> ${MODES[room.mode].name}</p><h1>${titles[room.phase]}</h1></div>
    <div class="room-actions">
      <button class="button code-button" type="button" data-command="copy-code" data-focus="copy-code" aria-label="複製房間碼 ${room.code}" title="複製房間碼">${room.code}${icon('copy')}</button>
      ${command('invite', '邀請好友', 'link')}
      ${room.voteHistory.length ? command('view-votes', '投票紀錄', 'vote') : ''}
      ${atTable() && !narrating ? '' : command('toggle-sound', `${narrating ? '語音' : '提示音'}：${soundOn ? '開' : '關'}`, 'bell', soundOn ? '' : 'quiet')}
      ${pauseControl}
      ${command('ask-leave', '離開', 'leave', 'quiet', actionPending)}
    </div>
  </div>`);
  updateBoardPicker();
  updateDiscussionPicker();
  updateSeatPicker();

  $('room').classList.toggle('narrating', narrating);
  document.querySelector('.room-side').hidden = narrating;
  $('chat-title').hidden = atTable();
  const dealing = room.phase === 'deal' && !narrating;
  $('deal-panel').hidden = !dealing;
  $('room-grid').hidden = dealing;
  if (dealing) {
    renderDeal(alive, disabled, host);
    updateCountdown();
    return;
  }

  const phaseCard = $('phase-card');
  phaseCard.classList.toggle('daylight', ['dawn', 'verdict', 'discussion', 'vote', 'tie-speech', 'last-words'].includes(room.phase));
  const markup = narrating ? stageMarkup({ online, alive, disabled, limits }) : phaseMarkup({ host, online, me, disabled, limits });
  patch(phaseCard, markup);
  const qr = $('stage-qr');
  if (qr && !qr.dataset.drawn) {
    drawInviteQr(qr, inviteUrl(room.code));
    qr.dataset.drawn = 'yes';
  }
  // A dark, empty screen keeps closed eyes closed.
  $('seats-card').hidden = atTable() && !narrating && room.nightStep !== null && !isMyNightTurn();
  patch($('seats-card'), seatsMarkup({ online, alive, disabled, limits }));
  patch($('identity-card'), identityMarkup(disabled));
  renderChat();
  updateCountdown();
}

function renderDeal(alive, disabled, host) {
  const startNight = host && atTable() ? ` ${command('advance', '直接天黑', 'moon', '', disabled)}` : '';
  const role = ROLES[room.you.role];
  const card = $('deal-card');
  const focusedCard = card.contains(document.activeElement);
  if (role) {
    patch(card, `<div class="flip-card"><div class="flip-inner${animateFlip ? ' flipping' : ''}">
      ${cardBack('flip-back')}<div class="flip-front">${cardArt(role)}</div>
    </div></div>`);
    patch($('deal-details'), `<span class="badge ${role.color}">${icon(role.icon)}${role.faction}</span>
      <h2 id="deal-title" tabindex="-1">你是${role.name}</h2><p>${role.description}</p>`);
    patch($('deal-controls'), command('deal-ready', room.you.ready ? '已準備好' : '我準備好了', 'check', 'primary', disabled || room.you.ready) + startNight);
    if (focusedCard) $('deal-title').focus({ preventScroll: true });
  } else {
    patch(card, `<button class="flip-trigger" type="button" data-command="reveal-role" data-focus="reveal-role">
      ${cardBack()}<span class="flip-label">${icon('refresh')}翻開身分牌</span>
    </button>`);
    card.querySelector('button').disabled = disabled;
    patch($('deal-details'), `<h2 id="deal-title">查看你的身分</h2><p>點擊卡背翻牌。這張牌只會在你的畫面顯示。</p>`);
    patch($('deal-controls'), startNight);
  }
  const progress = `${room.readyCount} / ${alive} 人已準備 · ${atTable() ? '全員準備好後天黑' : '倒數結束後進入第一夜'}`;
  if ($('deal-progress').textContent !== progress) $('deal-progress').textContent = progress;
}

function phaseMarkup({ host, online, me, disabled, limits }) {
  if (room.phase === 'lobby') {
    const { minimum, maximum } = limits;
    const ready = online >= minimum && online <= maximum;
    const requirement = minimum === maximum ? `滿 ${minimum} 人開局` : `至少 ${minimum} 人開局`;
    const discussion = room.discussion;
    const timed = discussion.mode === 'turns' ? `每人 ${discussion.seconds} 秒` : `${discussion.seconds} 秒`;
    const duration = discussion.untimed ? '發言不限時' : timed;
    return `${phaseHeading('users', 'violet', ready ? '可以開始了' : '等待玩家入座', '分享房間碼或邀請連結，讓好友在自己的裝置加入。')}
      <div class="lobby-settings">
        <div class="lobby-setting"><div><span>本局板子</span><strong>${MODES[room.mode].name}</strong></div>
          ${host ? command('pick-board', '角色配置', 'cards', '', disabled) : ''}</div>
        <div class="lobby-setting"><div><span>白天討論</span><strong>${DISCUSSION_MODES[discussion.mode].name}</strong><span>${duration}</span></div>
          ${host ? command('pick-discussion', '討論設定', 'message', '', disabled) : ''}</div>
        ${host ? seatSetting(disabled) : ''}
      </div>
      <div class="phase-bottom"><small>${online} / ${maximum} 人在線 · ${requirement}</small>
      ${host ? command('start', '開始遊戲', 'arrow-right', 'primary', disabled || !ready) : `<small>等待${atTable() ? '主機' : '房主'}開始</small>`}</div>`;
  }
  if (room.phase === 'finished') {
    const wolf = room.winner === 'wolf';
    const reason = wolf ? '存活的狼人數達到村民陣營人數。' : '村莊已找出所有狼人。';
    return `${phaseHeading('crown', wolf ? 'rose' : 'gold', wolf ? '狼人陣營獲勝' : '村民陣營獲勝', reason)}
      <p class="phase-detail">${html(room.note || '所有玩家的身分已公開。')}</p>
      <div class="phase-bottom"><small>所有玩家的身分已公開</small>
      ${host ? command('rematch', '再開一局', 'refresh', 'primary', disabled) : '<small>等待房主開啟新一局</small>'}</div>`;
  }

  const untimed = room.deadline === null && room.pausedRemainingMs === null;
  const timer = `<span class="timer" role="timer" aria-label="階段剩餘時間">${icon('clock')}<span id="countdown">${untimed ? '不限時' : '--:--'}</span></span>`;
  const spectator = me && !me.alive ? '你已出局，可以觀看對局。' : '';
  const facedown = room.dealId !== null && !room.you.role ? '到「你的身分」翻牌後即可行動。' : '';
  const table = atTable();
  if (table && room.nightStep) return tableNightMarkup(timer, spectator || facedown);
  if (room.phase === 'dawn' || room.phase === 'verdict') {
    const dawn = room.phase === 'dawn';
    return `${phaseHeading(dawn ? 'sun' : 'vote', 'gold', dawn ? `第 ${room.round} 天 · 天亮了` : `第 ${room.round} 天 · 結果`, html(room.note), timer)}
      ${host ? `<div class="phase-actions">${command('advance', '繼續', 'arrow-right', 'primary', disabled)}</div>` : ''}`;
  }
  if (room.phase === 'night') {
    const action = selectedAction(room.you);
    const attackPrompt = room.you.role === 'gargoyle' ? '你已接手夜間襲擊，這一夜也可以查驗身分。'
      : room.you.role === 'hidden-wolf' ? '狼隊已全部出局，由你接手夜間襲擊。'
      : '點選座位後，隊友就會看到你的暫選。按「確認襲擊」後才計入票數。';
    const prompt = room.you.action?.kind === 'wolf' ? attackPrompt
      : action ? actionText[action.kind][0] : '村莊入睡中，請等待天亮。';
    const sub = spectator || facedown || prompt;
    return `${phaseHeading('moon', 'violet', `第 ${room.round} 夜`, sub, timer)}
      ${room.round > 1 && room.note ? `<p class="phase-detail">${html(room.note)}</p>` : ''}`;
  }
  if (room.phase === 'witch') {
    const action = room.you.action;
    if (action?.kind === 'witch') {
      const attacked = playerById(action.attackedId);
      const prompt = attacked ? `${html(attacked.name)} 遭到狼隊襲擊。` : '今晚沒有可使用解藥的目標。';
      return `${phaseHeading('flask', 'jade', `第 ${room.round} 夜 · 女巫用藥`, '每晚可用一瓶藥，倒數結束時生效。', timer)}<p class="phase-detail">${prompt}</p>`;
    }
    return phaseHeading('moon', 'violet', `第 ${room.round} 夜`, spectator || facedown || '夜間行動結算中，請等待天亮。', timer);
  }
  if (room.phase === 'hunter') {
    const canAct = room.you.action?.kind === 'hunter';
    const { name, icon: symbol, color } = ROLES[room.avenger.role];
    return `${phaseHeading(symbol, color, `${name}反擊`, canAct ? actionText.hunter[0] : facedown || `等待${name}決定是否反擊。`, timer)}
      <p class="phase-detail">${html(room.note)}</p>`;
  }
  if (room.phase === 'last-words') {
    const speaker = playerById(room.lastWordsPlayerId);
    const speaking = room.you.id === speaker.id;
    const subtitle = speaking ? `${table ? '請留下遺言' : '在村莊廣場留下遺言'}，說完後可以提前結束。` : `由 ${html(speaker.name)} 留下遺言。`;
    return `${phaseHeading('message', 'gold', `第 ${room.round} 天 · 遺言`, subtitle, timer)}
      <p class="phase-detail">${html(room.note)}</p>
      ${speaking ? `<div class="phase-actions">${table ? '' : command('focus-chat', '前往廣場', 'message', 'primary', disabled)}
        ${command('finish-last-words', '遺言完畢', 'check', table ? 'primary' : '', disabled || chatPending)}</div>` : ''}
      ${!speaking && host && (untimed || table) ? `<div class="phase-actions">${command('finish-last-words', '結束遺言', 'check', 'primary', disabled)}</div>` : ''}`;
  }
  const tieSpeech = room.phase === 'tie-speech';
  if (room.phase === 'discussion' || tieSpeech) {
    const prompt = daySkills.includes(room.you.action?.kind) && !isCovered() ? actionText[room.you.action.kind][0]
      : table ? '討論今天要放逐誰。' : '在村莊廣場分享線索，討論今天要放逐誰。';
    const turn = room.speech;
    const speaking = turn?.playerId === room.you.id;
    const title = tieSpeech ? '平票發言' : turn ? '輪流發言' : '討論';
    let subtitle = spectator || (room.silencedPlayerId === room.you.id ? '你今天被禁言，不能發言，但仍可投票。' : prompt);
    if (turn) subtitle = speaking ? '輪到你發言。講完後可以提前交棒。' : `輪到 ${html(playerById(turn.playerId)?.name)} 發言。`;
    let progress = untimed ? `由${table ? '主機' : '房主'}決定何時開始投票` : '倒數結束後會自動開始投票';
    if (turn) progress = `第 ${turn.number} / ${turn.total} 位 · ${untimed ? `發言者或${table ? '主機' : '房主'}可換下一位` : '時間到自動交棒'}`;
    return `${phaseHeading(tieSpeech ? 'message' : 'sun', 'gold', `第 ${room.round} 天 · ${title}`, subtitle, timer)}
      <p class="phase-detail">${html(room.note)}</p>
      <div class="phase-bottom"><small>${progress}</small><div class="phase-actions">
      ${speaking && tieSpeech && !table ? command('focus-chat', '前往廣場', 'message', '', disabled) : ''}
      ${speaking ? command('finish-speech', '發言完畢', 'check', 'primary', disabled || chatPending) : ''}
      ${!speaking && host && turn && (untimed || table) ? command('finish-speech', '換下一位', 'arrow-right', 'primary', disabled) : ''}
      ${host && !tieSpeech ? command('begin-vote', turn ? '提前投票' : '開始投票', 'vote', turn ? '' : 'primary', disabled) : ''}</div></div>`;
  }
  const runoff = room.runoffCandidateIds !== null;
  const voting = me?.role === 'fool' ? `你已公開愚者身分，這輪${table ? '不能投票' : '仍可在廣場發言'}。` : actionText[runoff ? 'runoff' : 'vote'][0];
  return `${phaseHeading('vote', 'gold', `第 ${room.round} 天 · ${runoff ? '重投' : '投票'}`, spectator || facedown || voting, timer)}
    <p class="phase-detail">已投票 ${room.voteCount} / ${room.voterCount} 人 · 結算後公開票型</p>`;
}

function atTable() {
  return room.narratorId !== null;
}

function isNarrator() {
  return room.narratorId === room.you.id;
}

function isMyNightTurn() {
  const { you, nightStep } = room;
  return Boolean(nightStep && playerById(you.id)?.alive && (you.action || you.nightSkill || you.role === nightStep));
}

// Neighbours can see the phone, so secrets stay face down until the owner looks or is called.
function isCovered() {
  return atTable() && !peeking && room.phase !== 'finished' && !isMyNightTurn();
}

function tableNightMarkup(timer, blocked) {
  const { you, nightStep, round } = room;
  if (!isMyNightTurn()) {
    return phaseHeading('moon', 'violet', '請閉眼', blocked || '請把手機面朝下，聽主機叫到你的角色再睜眼。');
  }
  const action = selectedAction(you);
  let detail = '';
  let prompt = action && action.kind !== 'witch' ? actionText[action.kind][0] : '';
  if (nightStep === 'witch') {
    const attacked = playerById(action?.attackedId);
    prompt = action ? '每晚可用一瓶藥。選好後請閉眼。' : '你的藥已經用完，請閉眼。';
    if (action) detail = attacked ? `${html(attacked.name)} 遭到狼隊襲擊。` : '今晚沒有可使用解藥的目標。';
  } else if (nightStep === 'gravekeeper') {
    const vision = you.visions.find((entry) => entry.round === round - 1);
    prompt = vision ? '看完後請閉眼。' : '上一個白天沒有人被放逐，請閉眼。';
    if (vision) detail = visionText(vision);
  } else if (action?.submitted && ['seer', 'inspect'].includes(action.kind)) {
    const vision = you.visions.find((entry) => entry.round === round);
    prompt = '看完後請閉眼。';
    detail = vision ? visionText(vision) : '今晚沒有查驗。';
  } else if (nightStep === 'wolf') {
    prompt = ['gargoyle', 'hidden-wolf'].includes(you.role) ? '你已接手夜間襲擊。' : '和隊友用手勢商量，再按「確認襲擊」。';
  }
  return `${phaseHeading('moon', 'violet', `${NIGHT_STEPS[nightStep].label}請行動`, prompt, timer)}
    ${detail ? `<p class="phase-detail night-result">${detail}</p>` : ''}`;
}

function visionText({ name, role, wolf }) {
  return `${html(name)} ${role ? `是 <strong>${ROLES[role].name}</strong>` : `屬於 <strong>${wolf ? '壞人陣營' : '好人陣營'}</strong>`}`;
}

// The shared screen lies on the table, so it only shows what everyone may know.
function stageMarkup({ online, alive, disabled, limits }) {
  const { phase, round, speech, nightStep } = room;
  if (phase === 'lobby') {
    const { minimum, maximum } = limits;
    const ready = online >= minimum && online <= maximum;
    const { mode: talk, seconds, untimed } = room.discussion;
    const duration = untimed ? '發言不限時' : talk === 'turns' ? `每人 ${seconds} 秒` : `${seconds} 秒`;
    return `<div class="stage-lobby">
      <div class="stage-invite"><canvas id="stage-qr" class="invite-qr" role="img" aria-label="加入房間 ${room.code} 的 QR Code"></canvas><strong>${room.code}</strong></div>
      <div class="stage-setup">${phaseHeading('users', 'violet', ready ? '可以開始了' : '等待玩家入座', '每位玩家用自己的手機掃描 QR Code，輸入暱稱加入。')}
        <div class="lobby-settings">
          <div class="lobby-setting"><div><span>本局板子</span><strong>${MODES[room.mode].name}</strong></div>${command('pick-board', '角色配置', 'cards', '', disabled)}</div>
          <div class="lobby-setting"><div><span>白天討論</span><strong>${DISCUSSION_MODES[talk].name}</strong><span>${duration}</span></div>${command('pick-discussion', '討論設定', 'message', '', disabled)}</div>
          ${seatSetting(disabled)}
        </div>
        <div class="phase-bottom"><small>${online} 人在線 · ${minimum === maximum ? `需要 ${minimum} 人` : `需要 ${minimum}–${maximum} 人`}</small>
          <div class="phase-actions">${command('test-voice', '試聽語音', 'bell')}${command('start', '開始遊戲', 'arrow-right', 'primary', disabled || !ready)}</div></div>
      </div></div>`;
  }

  const name = (id) => html(playerById(id)?.name);
  const next = (label) => command('advance', label, 'arrow-right', 'primary', disabled);
  const vote = command('begin-vote', speech ? '提前投票' : '開始投票', 'vote', speech ? '' : 'primary', disabled);
  const day = { dawn: '天亮', discussion: '發言', vote: '投票', verdict: '結果', 'last-words': '遺言' };
  let steps = Object.entries(day);
  let current = phase === 'tie-speech' ? 'discussion' : phase;
  let title = '';
  let detail = '';
  let actions = '';
  if (nightStep) {
    steps = [...room.nightSteps.map((step) => [step, NIGHT_STEPS[step].label]), ['dawn', '天亮']];
    current = nightStep;
    title = nightStep === 'close' ? '天黑，請閉眼' : `${NIGHT_STEPS[nightStep].label}請睜眼`;
    detail = nightStep === 'close' ? '所有人閉上眼睛，把手機面朝下。' : '其他人請保持閉眼。';
  } else if (phase === 'deal') {
    steps = [];
    title = '請查看身分牌';
    detail = `${room.readyCount} / ${alive} 人已準備，全員準備好就會天黑。`;
    actions = next('直接天黑');
  } else if (phase === 'dawn') {
    title = html(room.note);
    actions = next('繼續');
  } else if (phase === 'verdict') {
    title = html(room.note);
    const result = room.voteHistory.at(-1);
    if (result?.outcome === room.note) detail = ballotSummary(result.ballots);
    actions = next('繼續');
  } else if (phase === 'discussion' || phase === 'tie-speech') {
    title = speech ? `請 ${name(speech.playerId)} 發言` : '自由討論';
    detail = speech ? `${phase === 'tie-speech' ? '平票發言' : '輪流發言'} · 第 ${speech.number} / ${speech.total} 位` : '討論今天要放逐誰。';
    actions = `${phase === 'discussion' ? vote : ''}${speech ? next('下一位') : ''}`;
  } else if (phase === 'vote') {
    title = room.runoffCandidateIds ? '請重新投票' : '請投票';
    detail = `已投票 ${room.voteCount} / ${room.voterCount} 人`;
  } else if (phase === 'last-words') {
    title = `請 ${name(room.lastWordsPlayerId)} 留下遺言`;
    actions = next('結束遺言');
  } else if (phase === 'hunter') {
    steps = [];
    title = `${ROLES[room.avenger.role].name}請決定是否反擊`;
    detail = html(room.note);
  } else {
    steps = [];
    title = room.winner === 'wolf' ? '狼人陣營獲勝' : '村民陣營獲勝';
    detail = html(room.note);
    actions = command('rematch', '再開一局', 'refresh', 'primary', disabled);
  }
  const timed = room.deadline !== null || (room.pausedRemainingMs !== null && !nightStep);
  const rail = steps.length ? `<ol class="stage-steps">${steps.map(([id, label]) =>
    `<li${id === current ? ' aria-current="step"' : ''}>${label}</li>`).join('')}</ol>` : '';
  return `<div class="stage"><div class="stage-top"><span>第 ${round} ${nightStep ? '夜' : '天'}</span>
    ${timed ? `<span class="timer" role="timer" aria-label="階段剩餘時間">${icon('clock')}<span id="countdown">--:--</span></span>` : ''}</div>
    ${rail}<h2>${title}</h2>${detail ? `<div class="stage-detail">${detail}</div>` : ''}
    ${actions ? `<div class="phase-actions">${actions}</div>` : ''}</div>`;
}

function ballotSummary(ballots) {
  const groups = new Map();
  for (const { voterId, targetId } of ballots) groups.set(targetId, [...(groups.get(targetId) ?? []), voterId]);
  return [...groups].sort(([a, first], [b, second]) => Number(b !== null) - Number(a !== null) || second.length - first.length)
    .map(([targetId, voters]) => `<p><strong>${targetId ? `${html(playerById(targetId).name)} ${voters.length} 票` : '沒有投票'}</strong> ${voters.map((id) => html(playerById(id).name)).join('、')}</p>`).join('');
}

function showVoteHistory() {
  const results = room.voteHistory.toReversed().map(({ round, runoff, outcome, ballots }, index) => {
    const title = `第 ${round} 天 · ${runoff ? '重投' : '首輪投票'}`;
    return `
    <details class="vote-result"${index === 0 ? ' open' : ''}>
      <summary><strong>${title}</strong><span>${html(outcome)}</span></summary>
      <table aria-label="${title}的票型">
        <thead><tr><th scope="col">投票者</th><th scope="col">投給誰</th></tr></thead>
        <tbody>${ballots.map(({ voterId, targetId, submitted }) => {
          const voter = playerById(voterId);
          const target = playerById(targetId);
          const choice = target ? html(target.name) : submitted ? '棄票' : '未投票';
          return `<tr><th scope="row"><bdi>${html(voter.name)}</bdi></th><td><bdi>${choice}</bdi></td></tr>`;
        }).join('')}</tbody>
      </table>
    </details>`;
  });
  showDialog('投票紀錄', `<div class="vote-results">${results.join('')}</div>`);
}

function showBoardPicker() {
  const { minimum } = boardLimits(room.mode, room.customRoles);
  const online = room.players.filter(({ connected }) => connected).length;
  const lineup = roleCounts(Math.max(online, minimum), room.mode, room.customRoles);
  const options = Object.entries(MODES).map(([id, board]) => {
    const range = id === 'custom' ? '' : ` · ${boardSize(boardLimits(id))}`;
    return `<option value="${id}"${room.mode === id ? ' selected' : ''}>${board.name}${range}</option>`;
  }).join('');
  const fields = Object.entries(ROLES).map(([id, role]) => `<label class="board-field ${role.color}">
    <span>${icon(role.icon)}${role.name}</span><input type="number" name="${id}" value="${lineup[id] ?? 0}"
      min="0" max="${role.unique ? 1 : MAX_PLAYERS}" inputmode="numeric" required></label>`).join('');

  showDialog('角色配置', `<form id="board-form" class="settings-form" novalidate>
    <label class="field" for="board-choice"><span>板子</span><select id="board-choice">${options}</select></label>
    <div id="board-custom" class="board-fields" hidden>${fields}
      <p>每種特殊角色最多配置 1 張。</p></div>
    <div id="board-preview" class="board-preview" aria-live="polite"></div>
    <p id="board-validation" class="form-error" role="status" hidden></p>
    <p id="board-request-error" class="form-error" role="alert" data-settings-error hidden></p>
    <div class="dialog-actions"><button class="button primary" id="board-apply" type="submit">${icon('check')}套用板子</button></div>
    </form>`, 'board-dialog');

  const form = $('board-form');
  form.addEventListener('input', () => {
    $('board-request-error').hidden = true;
    updateBoardPicker();
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!$('board-apply').disabled) sendAction('set-mode', boardSelection(form));
  });
  updateBoardPicker();
}

function showDiscussionPicker() {
  const discussion = room.discussion;
  const { minimum, maximum } = DISCUSSION_SECONDS;
  const options = Object.entries(DISCUSSION_MODES).map(([id, entry]) =>
    `<option value="${id}"${discussion.mode === id ? ' selected' : ''}>${entry.name}</option>`).join('');
  showDialog('白天討論設定', `<form id="discussion-form" class="settings-form" novalidate>
    <label class="field" for="discussion-mode"><span>討論方式</span><select id="discussion-mode">${options}</select></label>
    <label class="check-field"><input id="discussion-untimed" type="checkbox"${discussion.untimed ? ' checked' : ''}><span>發言不限時（適合面對面玩）</span></label>
    <label class="field" id="discussion-time" for="discussion-seconds"><span id="discussion-time-label"></span>
      <input id="discussion-seconds" type="number" inputmode="numeric" min="${minimum}" max="${maximum}" value="${discussion.seconds}" required></label>
    <p id="discussion-hint" class="discussion-hint"></p>
    <p id="discussion-validation" class="form-error" role="status" hidden></p>
    <p id="discussion-request-error" class="form-error" role="alert" data-settings-error hidden></p>
    <div class="dialog-actions"><button class="button primary" id="discussion-apply" type="submit">${icon('check')}儲存設定</button></div>
    </form>`);

  const form = $('discussion-form');
  const select = $('discussion-mode');
  const input = $('discussion-seconds');
  select.addEventListener('change', () => {
    input.value = select.value === discussion.mode ? discussion.seconds : DISCUSSION_MODES[select.value].defaultSeconds;
    updateDiscussionPicker();
  });
  form.addEventListener('input', () => {
    $('discussion-request-error').hidden = true;
    updateDiscussionPicker();
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if ($('discussion-apply').disabled) return;
    const untimed = $('discussion-untimed').checked;
    sendAction('set-discussion', { mode: select.value, seconds: untimed ? discussion.seconds : input.valueAsNumber, untimed });
  });
  updateDiscussionPicker();
}

function seatSetting(disabled) {
  const { roles } = MODES[room.mode];
  const bear = (room.customRoles ?? roles)?.['bear-tamer'];
  return `<div class="lobby-setting"><div><span>座位順序</span><strong>照實際座位排</strong><span>決定發言順序${bear ? '和馴熊師的鄰座' : ''}</span></div>
    ${command('pick-seats', '調整座位', 'users', '', disabled || room.players.length < 2)}</div>`;
}

function showSeatPicker() {
  seatOrder = [];
  showDialog('調整座位', `<form id="seats-form" class="settings-form">
    <p>從任何一位開始，照實際坐的方向依序點每個人。再點一次可取消。</p>
    <div id="seat-order" class="seat-order"></div>
    <p class="form-error" role="alert" data-settings-error hidden></p>
    <div id="seat-order-actions" class="dialog-actions"></div>
    </form>`);
  $('seats-form').addEventListener('submit', (event) => {
    event.preventDefault();
    if (seatOrder.length === room.players.length) sendAction('set-seats', { order: seatOrder });
  });
  updateSeatPicker();
}

function updateSeatPicker() {
  if (!$('dialog').open || !$('seats-form')) return;
  if (room.phase !== 'lobby' || room.hostId !== room.you.id) {
    $('dialog').close();
    return;
  }
  seatOrder = seatOrder.filter(playerById);
  const { players } = room;
  patch($('seat-order'), players.map(({ id, name }) => {
    const position = seatOrder.indexOf(id) + 1;
    return `<button class="button" type="button" data-command="order-seat" data-target="${id}" data-focus="order-${id}" aria-pressed="${position > 0}">
      <span class="seat-number">${position || '·'}</span><bdi>${html(name)}</bdi></button>`;
  }).join(''));
  const missing = players.length - seatOrder.length;
  patch($('seat-order-actions'), `${command('clear-seats', '重排', 'refresh', 'quiet', !seatOrder.length)}
    <button class="button primary" type="submit" data-focus="seats-apply"${missing || !connected || actionPending ? ' disabled' : ''}>${icon('check')}${missing ? `還有 ${missing} 人` : '套用座位'}</button>`);
}

function updateDiscussionPicker() {
  if (!$('dialog').open || !$('discussion-form')) return;
  if (room.phase !== 'lobby' || room.hostId !== room.you.id) {
    $('dialog').close();
    return;
  }

  const mode = $('discussion-mode').value;
  const turns = mode === 'turns';
  $('discussion-time-label').textContent = turns ? '每人發言時間（秒）' : '全體討論時間（秒）';
  const untimed = $('discussion-untimed').checked;
  $('discussion-time').hidden = untimed;
  const timedHint = turns
    ? '依座位順序發言，從昨夜被狼殺死者的下一位開始。時間到或按下「發言完畢」就會交棒。'
    : '所有存活玩家一起討論，倒數結束就會開始投票。';
  const untimedHint = turns
    ? '依座位順序發言，從昨夜被狼殺死者的下一位開始，由發言者或房主換下一位。平票發言和遺言也不限時。'
    : '所有存活玩家一起討論，由房主開始投票。平票發言和遺言也不限時。';
  $('discussion-hint').textContent = untimed ? untimedHint : timedHint;
  const error = untimed ? '' : discussionError(mode, $('discussion-seconds').valueAsNumber);
  if ($('discussion-validation').textContent !== error) $('discussion-validation').textContent = error;
  $('discussion-validation').hidden = !error;
  $('discussion-apply').disabled = Boolean(error) || !connected || actionPending;
}

function boardSelection(form) {
  const mode = $('board-choice').value;
  const customRoles = mode === 'custom'
    ? Object.fromEntries(Object.keys(ROLES).map((id) => [id, form.elements.namedItem(id).valueAsNumber]))
    : null;
  return { mode, customRoles };
}

function updateBoardPicker() {
  const form = $('board-form');
  if (!$('dialog').open || !form) return;
  if (room.phase !== 'lobby' || room.hostId !== room.you.id) {
    $('dialog').close();
    return;
  }

  const { mode, customRoles } = boardSelection(form);
  $('board-custom').hidden = mode !== 'custom';
  const online = room.players.filter(({ connected }) => connected).length;
  const occupied = room.players.length;
  let error = mode === 'custom' ? customRoleError(customRoles) : '';
  const limits = boardLimits(mode, error ? null : customRoles);
  if (!error && occupied > limits.maximum) error = `已有 ${occupied} 人入座，這副板子容納 ${limits.maximum} 人。`;
  if (!error && mode === 'advanced' && online < limits.minimum) error = `進階模式開放給至少 ${limits.minimum} 人在線的房間。`;
  const lineup = customRoles ?? roleCounts(Math.min(limits.maximum, Math.max(online, limits.minimum)), mode);
  const total = countRoles(lineup);
  const summary = mode === 'custom' ? `${Number.isFinite(total) ? total : '—'} 張牌` : boardSize(limits);
  patch($('board-preview'), `<div><strong>${summary}</strong><span>${occupied} 人已入座 · ${online} 人在線</span></div>
    <div class="role-counts" aria-label="板子預覽">${roleBadges(lineup)}</div>`);
  if ($('board-validation').textContent !== error) $('board-validation').textContent = error;
  $('board-validation').hidden = !error;
  $('board-apply').disabled = Boolean(error) || !connected || actionPending;
}

function boardSize({ minimum, maximum }) {
  return minimum === maximum ? `固定 ${minimum} 人` : `${minimum}–${maximum} 人`;
}

function roleBadges(lineup) {
  return Object.entries(lineup).filter(([, count]) => Number.isInteger(count) && count > 0)
    .map(([id, count]) => `<span class="badge ${ROLES[id].color}">${ROLES[id].name} × ${count}</span>`).join('');
}

function phaseHeading(symbol, tone, title, subtitle, right = '') {
  return `<div class="phase-top"><div class="phase-heading"><span class="glyph ${tone}">${icon(symbol)}</span><div><h2>${title}</h2><p>${subtitle}</p></div></div>${right}</div>`;
}

function selectedAction(you) {
  return activeMove === 'night-skill' ? you.nightSkill : you.action;
}

function sharesWolfDraft(you) {
  return activeMove === 'move' && you.action?.kind === 'wolf' && you.team.length > 0;
}

function draftTarget(you) {
  if (sharesWolfDraft(you)) return you.teamDrafts.find(({ id }) => id === you.id)?.targetId;
  return targetDraft;
}

function seatsMarkup({ online, alive, disabled, limits }) {
  const { players, phase, you } = room;
  const covered = isCovered();
  const offered = selectedAction(you);
  // At the table an inspection shows its result at once, so it cannot be changed.
  const locked = atTable() && offered?.submitted && ['seer', 'inspect'].includes(offered.kind);
  const action = locked || (covered && daySkills.includes(offered?.kind)) ? null : offered;
  const chosen = draftTarget(you) ?? action?.targetId;
  const showWolfBallots = phase === 'night' && you.team.length > 0;
  const wolfBallots = new Map();
  const wolfVoteCounts = new Map();
  const wolfDrafts = new Map();
  const wolfDraftCounts = new Map();
  if (showWolfBallots) {
    for (const { id, targetId } of you.teamMoves) {
      wolfBallots.set(id, targetId);
      if (targetId) wolfVoteCounts.set(targetId, (wolfVoteCounts.get(targetId) ?? 0) + 1);
    }
    for (const { id, targetId } of you.teamDrafts) {
      wolfDrafts.set(id, targetId);
      wolfDraftCounts.set(targetId, (wolfDraftCounts.get(targetId) ?? 0) + 1);
    }
  }
  const current = players.map((player) => {
    const selectable = action?.targets.includes(player.id) ?? false;
    const selected = selectable && chosen === player.id;
    const out = player.left || !player.alive;
    const candidate = !out && room.runoffCandidateIds?.includes(player.id);
    const lastWords = room.lastWordsPlayerId === player.id;
    const speaking = lastWords || room.speech?.playerId === player.id;
    const teammate = !covered && you.team.includes(player.id);
    const ally = !covered && you.allies.includes(player.id);
    const revealed = player.role ?? (teammate || ally ? (player.id === you.id ? you.role : 'wolf') : null);
    const status = player.left ? '已離場' : !player.alive ? '已出局' : player.connected ? '在線' : '離線';
    const wolfVotes = wolfVoteCounts.get(player.id);
    const wolfDraftCount = wolfDraftCounts.get(player.id);
    const wolfDraft = playerById(wolfDrafts.get(player.id));
    let ballot = '';
    if (showWolfBallots && teammate && !out) {
      const target = playerById(wolfBallots.get(player.id));
      if (target) ballot = `投給 <strong><bdi>${html(target.name)}</bdi></strong>`;
      else if (wolfBallots.has(player.id)) ballot = '不襲擊';
      else if (!wolfDraft) ballot = '尚未投票';
    }
    const details = `<span class="avatar ${avatarColors[player.seat % avatarColors.length]}">${initial(player.name)}</span>
      <span class="seat-info"><span class="seat-name"><b dir="auto">${html(player.name)}</b>${player.id === room.hostId ? `<span title="房主">${icon('crown')}</span>` : ''}</span>
      <span class="seat-status"><i class="dot${player.connected && !out ? ' online' : ''}"></i>${status}${player.id === you.id ? ' · 你' : ''}
      ${revealed ? `<span class="badge ${ROLES[revealed].color}">${ROLES[revealed].name}</span>` : ''}
      ${speaking ? `<span class="badge violet">${lastWords ? '遺言中' : '發言中'}</span>` : ''}
      ${!out && room.silencedPlayerId === player.id ? '<span class="badge sky">今天禁言</span>' : ''}
      ${candidate ? '<span class="badge gold">平票候選</span>' : ''}
      ${wolfVotes ? `<span class="badge rose">${wolfVotes} 張狼票</span>` : ''}
      ${wolfDraftCount ? `<span class="badge violet">${wolfDraftCount} 人暫選</span>` : ''}</span>
      ${wolfDraft ? `<span class="seat-ballot draft">暫選 <strong><bdi>${html(wolfDraft.name)}</bdi></strong></span>` : ''}
      ${ballot ? `<span class="seat-ballot">${ballot}</span>` : ''}</span>
      ${selected ? `<span class="selection-check">${icon('check')}</span>` : ''}`;
    const classes = `seat${selectable ? ' selectable' : ''}${selected ? ' selected' : ''}${out ? ' out' : ''}${speaking ? ' speaking' : ''}${wolfVotes ? ' wolf-target' : ''}`;
    if (selectable) {
      return `<li><button type="button" class="${classes}" data-command="select" data-target="${player.id}" data-focus="seat-${player.id}" aria-pressed="${selected}"${disabled ? ' disabled' : ''}>${details}</button></li>`;
    }
    return `<li><div class="${classes}">${details}</div></li>`;
  });

  const lobby = phase === 'lobby';
  if (lobby) {
    const visibleSeats = Math.min(limits.maximum, Math.max(6, Math.ceil(players.length / 3) * 3));
    while (current.length < visibleSeats) current.push(`<li><div class="seat empty"><span class="avatar">${icon('plus')}</span>空座位</div></li>`);
  }
  const lineup = lobby ? `<div class="role-counts" aria-label="開局角色配置">
    ${roleBadges(roleCounts(Math.max(online, limits.minimum), room.mode, room.customRoles))}</div>` : '';

  return `<div class="panel-heading"><h2>玩家座位</h2><p>${lobby ? `${players.length} / ${limits.maximum} 已入座` : `${alive} / ${players.length} 存活`}</p></div>
    <ul class="seats-grid">${current.join('')}</ul>${lineup}${action ? actionMarkup(action, disabled) : ''}`;
}

function actionMarkup(action, disabled) {
  if (action.kind === 'witch') return potionMarkup(action, disabled);
  const { you } = room;
  let switches = '';
  if (you.action && you.nightSkill) {
    const choices = [['move', '襲擊', you.action], ['night-skill', you.nightSkill.kind === 'charm' ? '魅惑' : '查驗', you.nightSkill]];
    switches = `<div class="night-action-switch" role="group" aria-label="夜間行動">${choices.map(([type, label, choice]) =>
      `<button class="button" type="button" data-command="choose-night-move" data-target="${type}"
        data-focus="choose-${type}" aria-pressed="${type === activeMove}"${disabled ? ' disabled' : ''}>
        ${label}<small>${choice.submitted ? '已提交' : '待選擇'}</small></button>`).join('')}</div>`;
  }
  const [prompt, confirm, skip] = actionText[action.kind === 'vote' && room.runoffCandidateIds ? 'runoff' : action.kind];
  const original = playerById(action.targetId);
  const draft = playerById(draftTarget(you));
  const submitted = original ? `已提交 · ${html(original.name)}` : action.kind === 'wolf' ? '已選擇不襲擊' : '已提交';
  let hint = action.submitted ? `${submitted}，結算前可以更改。` : prompt;
  if (draft && draft.id !== action.targetId) {
    hint = sharesWolfDraft(you) ? `暫選 ${html(draft.name)}，確認後計票。` : `選擇了 ${html(draft.name)}。`;
  }
  return `${switches}<div class="seat-actions"><p>${hint}</p><div class="phase-actions">
    ${skip ? command('skip', skip, '', 'quiet', disabled || (action.submitted && action.targetId === null)) : ''}
    ${command('confirm', confirm, 'check', 'primary', disabled || !draft || draft.id === action.targetId)}
    </div></div>`;
}

function potionMarkup(action, disabled) {
  const attacked = playerById(action.attackedId);
  const poisoned = playerById(action.targetId);
  const draft = playerById(targetDraft);
  let hint = room.you.potions.poison ? '選擇一位存活玩家作為下毒目標。' : '本局的毒藥已用完。';
  if (action.potion === 'save') hint = `已選擇用解藥救 ${html(attacked?.name)}。`;
  if (action.potion === 'poison') hint = `已選擇對 ${html(poisoned?.name)} 用毒。`;
  if (action.potion === 'skip') hint = '已選擇本夜不用藥。';
  if (draft && draft.id !== action.targetId) hint = `選擇了 ${html(draft.name)} 作為下毒目標。`;

  return `<div class="seat-actions"><p>${hint}</p><div class="phase-actions">
    ${command('potion-skip', '不用藥', '', 'quiet', disabled || action.potion === 'skip')}
    ${command('potion-save', '用解藥', 'flask', '', disabled || !attacked || action.potion === 'save')}
    ${command('potion-poison', '確認用毒', 'check', 'primary', disabled || !draft || draft.id === action.targetId)}
    </div></div>`;
}

function identityMarkup(disabled) {
  const { you } = room;
  const role = ROLES[you.role];
  if (role && isCovered()) {
    return `<h2>你的身分</h2><div class="identity-row">${cardBack('identity-art')}
      ${command('peek', '查看身分', 'eye', 'primary')}</div>`;
  }
  if (!role) {
    if (room.dealId !== null) {
      return `<h2>你的身分</h2><div class="identity-row">${cardBack('identity-art')}
        ${command('reveal-role', '翻開身分牌', 'refresh', 'primary', disabled)}</div>`;
    }
    return `<h2>你的身分</h2><div class="identity-row"><span class="glyph violet">${icon('cards')}</span><div><h3>身分未揭曉</h3><p>開局後會在這裡收到身分牌。</p></div></div>`;
  }

  const lines = [];
  const teammates = you.team.filter((id) => id !== you.id).map((id) => playerById(id)?.name);
  if (teammates.length) lines.push(`隊友 <strong>${teammates.map(html).join('、')}</strong>`);
  if (you.allies.length) {
    lines.push(`狼隊 <strong>${you.allies.map((id) => html(playerById(id)?.name)).join('、')}</strong>`);
    const packOut = you.allies.every((id) => !playerById(id)?.alive || playerById(id).left);
    if (packOut && playerById(you.id).alive && room.phase !== 'finished') lines.push(`狼隊已全部出局。${atTable() ? '夜裡叫到狼人時，換你睜眼襲擊。' : '夜裡由你接手襲擊。'}`);
  }
  for (const vision of you.visions) {
    const name = html(vision.name);
    if (vision.role) lines.push(`第 ${vision.round} 夜查驗 · ${name} 是 <strong>${ROLES[vision.role].name}</strong>`);
    else {
      const label = you.role === 'gravekeeper' ? `第 ${vision.round} 天放逐` : `第 ${vision.round} 夜`;
      lines.push(`${label} · ${name} 屬於 <strong>${vision.wolf ? '壞人陣營' : '好人陣營'}</strong>`);
    }
  }
  const charmed = playerById(you.charmedPlayerId);
  if (charmed) lines.push(`上一夜魅惑 <strong>${html(charmed.name)}</strong>`);
  const protectedPlayer = playerById(you.lastProtected);
  if (protectedPlayer) lines.push(`上一夜守護 <strong>${html(protectedPlayer.name)}</strong>`);
  const silenced = playerById(you.lastSilenced);
  if (silenced) lines.push(`上一次禁言 <strong>${html(silenced.name)}</strong>`);
  if (you.role === 'bear-tamer' && playerById(you.id).alive && room.phase !== 'finished') {
    const circle = room.players.filter(({ alive, left }) => alive && !left);
    const seat = circle.findIndex(({ id }) => id === you.id);
    const neighbours = [circle.at(seat - 1), circle[(seat + 1) % circle.length]];
    lines.push(`目前的左右鄰座 <strong>${neighbours.map(({ name }) => html(name)).join('、')}</strong>`);
  }
  if (you.potions) lines.push(`<strong>解藥 × ${Number(you.potions.save)}</strong> · <strong>毒藥 × ${Number(you.potions.poison)}</strong>`);
  const publicRole = playerById(you.id)?.role;
  if (room.phase !== 'finished' && publicRole === 'knight') lines.push('決鬥能力已使用。');
  if (room.phase !== 'finished' && publicRole === 'fool') lines.push('你已公開身分，之後只保留發言權。');

  return `<h2>你的身分</h2><div class="identity-row ${role.color}"><div class="identity-art">${cardArt(role)}</div>
    <div><h3>${role.name}</h3><p>${role.faction}</p><p class="identity-text">${role.description}</p></div></div>
    ${peeking ? command('peek', '蓋上', 'cards') : ''}
    ${lines.length ? `<ul class="identity-list">${lines.map((line) => `<li>${line}</li>`).join('')}</ul>` : ''}`;
}

function setChannel(channel) {
  if (channel === activeChannel) return;
  chatDrafts.set(activeChannel, $('chat-input').value);
  activeChannel = channel;
  $('chat-input').value = chatDrafts.get(channel) ?? '';
}

function renderChat() {
  const tabs = atTable() ? [] : [['village', '村莊']];
  if (!atTable() && room.you.team.length) tabs.push(['wolf', '狼隊']);
  tabs.push(['history', '事件紀錄']);
  if (!tabs.some(([id]) => id === activeChannel)) setChannel(tabs[0][0]);
  patch($('chat-tabs'), tabs.map(([id, label]) => `<button type="button" data-channel="${id}" data-focus="chat-${id}" aria-pressed="${id === activeChannel}">${label}</button>`).join(''));

  const log = $('chat-log');
  const follow = displayedChannel !== activeChannel || log.scrollHeight - log.scrollTop - log.clientHeight < 30;
  let markup;
  if (activeChannel === 'history') {
    markup = room.history.map((entry) => `<div class="timeline">${icon(activityIcons[entry.kind])}<p>${html(entry.text)}</p></div>`).join('');
  } else {
    markup = room.messages.filter(({ channel }) => channel === activeChannel).map((entry) => `<div class="chat-message">
      <span class="avatar ${avatarColors[entry.seat % avatarColors.length]}">${initial(entry.name)}</span>
      <div><div class="chat-meta"><b dir="auto">${html(entry.name)}</b><time datetime="${new Date(entry.time).toISOString()}">${timeFormat.format(entry.time)}</time></div>
      <p dir="auto">${html(entry.message)}</p></div></div>`).join('');
  }
  patch(log, markup || '<p class="empty-log">這裡還沒有任何訊息。</p>');
  if (follow) log.scrollTop = log.scrollHeight;
  displayedChannel = activeChannel;

  const canWrite = room.you.channel === activeChannel;
  $('chat-form').hidden = !canWrite;
  $('chat-input').disabled = !connected;
  $('chat-send').disabled = !connected || chatPending;
  const hint = $('chat-hint');
  hint.hidden = canWrite;
  let message = '這個頻道目前只能閱讀。';
  if (activeChannel === 'history') message = '重要事件會記在這裡。';
  else if (room.pausedRemainingMs !== null) message = '遊戲暫停中，發言已暫停。';
  else if (activeChannel === 'village' && room.silencedPlayerId === room.you.id && playerById(room.you.id)?.alive) message = '你今天被禁言，不能發言，但仍可投票。';
  else if (activeChannel === 'village' && room.lastWordsPlayerId) message = '遺言時間只開放被放逐的玩家發言。';
  else if (activeChannel === 'village' && room.phase === 'tie-speech') message = '平票候選人正在依序發言。';
  else if (activeChannel === 'village' && room.speech && playerById(room.you.id)?.alive) message = '輪到你的座位時即可發言。';
  hint.textContent = message;
}

function updateCountdown() {
  const target = $(room?.phase === 'deal' ? 'deal-countdown' : 'countdown');
  if (!target || !room) return;
  const paused = room.pausedRemainingMs !== null;
  if (!paused && room.deadline === null) {
    if (room.phase === 'deal') target.textContent = '不限時';
    return;
  }
  const remaining = room.pausedRemainingMs ?? (room.deadline - Date.now() - clockOffset);
  const seconds = Math.max(0, Math.ceil(remaining / 1000));
  const text = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  if (target.textContent !== text) target.textContent = text;
  target.parentElement.classList.toggle('urgent', !paused && seconds <= 10);
  if (paused) return;
  if (seconds > 10) warningPhase = room.phaseId;
  else if (warningPhase === room.phaseId) {
    warningPhase = null;
    if (soundOn && connected && (!atTable() || isNarrator())) playCue('warning');
  }
}

function showRules() {
  showDialog('遊戲規則', `<p>找 ${MIN_PLAYERS}–${MAX_PLAYERS} 位玩家進入同一房間，由房主開始遊戲。</p>
    <ol class="rules-list">
      <li><strong>面對面，主機當天神</strong>建立房間時可以選。主機放在桌上唸流程，不占座位，也不顯示任何秘密。夜晚會依序叫角色睜眼，被叫到的人在自己的手機上選擇，其他人閉眼。出局的角色照樣會被叫到，所以聽不出誰已出局。預言家和石像鬼當場看到結果，選定後不能更改。天亮和投票結果由主機公布，再按「下一位」或「繼續」推進。</li>
      <li><strong>選擇板子</strong>房主可在「角色配置」選預設板子或自訂牌組。固定人數的板子滿員且全員在線時開局。</li>
      <li><strong>發牌 · ${PHASE_SECONDS.deal} 秒</strong>開局後翻開身分牌，再按「我準備好了」。全員準備好或倒數結束時進入第一夜，之後也可以到「你的身分」補翻。</li>
      <li><strong>夜晚 · ${PHASE_SECONDS.night} 秒</strong>狼隊點選座位就能同步暫選，確認襲擊後才計票。最高票是襲擊目標，並列時隨機選一位。沒有襲擊票時，狼隊不襲擊。預言家可查驗陣營。守衛可保護自己或其他人，同一人須隔夜才能再守。</li>
      <li><strong>女巫用藥 · ${PHASE_SECONDS.witch} 秒</strong>每局有一瓶解藥和一瓶毒藥，每晚可用一瓶。解藥能救狼隊當晚的襲擊目標，包含自己。毒藥能讓一位其他存活玩家出局。</li>
      <li><strong>白天討論</strong>房主可在大廳調整討論方式和倒數。自由討論開放給所有存活玩家。輪流發言依座位順序進行，從昨夜被狼殺死者的下一位開始，沒有人被狼殺死時從第一個座位開始。發言者可提前交棒，最後一位講完就進入投票。面對面玩時可勾選「發言不限時」，討論、平票發言和遺言都不倒數，由發言者或房主推進。</li>
      <li><strong>白天投票 · ${PHASE_SECONDS.vote} 秒</strong>最高票者出局。若最高票平手，候選人按座位各發言一次，接著只針對他們重投一輪。重投再平手或投票無有效票時無人出局。兩輪票型都可在「投票紀錄」查看。</li>
      <li><strong>平票發言</strong>自由討論局每人 ${PHASE_SECONDS['tie-speech']} 秒，輪流發言局使用房主設定的每人時間。候選人可按「發言完畢」提前交棒。</li>
      <li><strong>放逐遺言 · ${PHASE_SECONDS['last-words']} 秒</strong>被放逐的玩家可在村莊廣場留下遺言，並按「遺言完畢」提前結束。若是獵人，遺言結束後才進入反擊。</li>
      <li><strong>騎士決鬥</strong>每局一次。討論時選中狼人，狼人出局並提早入夜。選中村民陣營，騎士出局，白天繼續。</li>
      <li><strong>愚者翻牌</strong>第一次因投票要被放逐時公開身分並留在場上，之後只保留發言權。</li>
      <li><strong>獵人反擊 · ${PHASE_SECONDS.hunter} 秒</strong>因狼襲、毒藥或投票出局的獵人可帶走一位存活玩家，或放棄反擊。反擊結算後才判定勝負。</li>
      <li><strong>狼美人</strong>夜間可分別提交襲擊和魅惑。同一人須隔夜才能再魅惑。狼美人因放逐、毒藥或獵人反擊出局時，魅惑對象也會出局。若狼美人在決鬥中敗給騎士，魅惑對象留在場上。</li>
      <li><strong>石像鬼與守墓人</strong>石像鬼每晚私下查驗一人的身分，其餘狼人出局後接手襲擊。守墓人從第二晚開始，會私下得知上一個白天被投票放逐者的陣營。</li>
      <li><strong>黑狼王</strong>和狼隊一起襲擊。因投票、毒藥或獵人反擊出局時，可像獵人一樣帶走一位存活玩家。若黑狼王帶走獵人，獵人也能再反擊。在騎士決鬥中出局則不能反擊。</li>
      <li><strong>禁言長老</strong>每晚可選一位其他玩家，不能連續兩晚選同一人。天亮時會公布誰被禁言。對方當天的討論和平票發言都會跳過，但仍可投票，被放逐時也能留遺言。</li>
      <li><strong>白狼王</strong>和狼隊一起襲擊。白天討論時可以自爆，帶走一位狼隊以外的玩家，當天不投票，直接入夜。被帶走的獵人仍可反擊。因投票、毒藥或反擊出局時不能帶人。</li>
      <li><strong>馴熊師</strong>每天天亮時，若左右兩側最近的存活玩家中有狼人，熊就會咆哮。結果每天公開，但不會說誰是馴熊師。馴熊師出局後，熊不再咆哮。這個角色看座位，開局前請先確認座位順序。</li>
      <li><strong>雪狼</strong>和狼隊一起襲擊。預言家查驗、熊的判斷和守墓人看到的結果都會把雪狼當成好人。石像鬼仍會看到確切身分，騎士決鬥也照樣算狼人。</li>
      <li><strong>隱狼</strong>知道狼隊是誰，但狼隊不知道隱狼是誰，也可能襲擊隱狼。夜裡不跟狼隊一起行動，狼隊全部出局後才接手襲擊。其他人的查驗結果和雪狼相同。</li>
      <li><strong>座位順序</strong>預設是加入房間的順序。房主可在大廳按「調整座位」，照實際坐的方向依序點每個人。</li>
      <li><strong>暫停遊戲</strong>房主可暫停對局。倒數、行動和聊天會一起暫停，繼續後接著原本的階段。</li>
      <li><strong>勝利條件</strong>所有狼人出局時，村民陣營獲勝。存活的狼人數達到村民陣營人數時，狼人獲勝。出局後可繼續旁觀。</li>
    </ol>`);
}

function askLeave() {
  if (isNarrator()) {
    showDialog('關閉這個房間？', `<p>主機離開後，房間會關閉，所有玩家都會退出。</p><div class="dialog-actions">
      ${command('cancel-leave', '留在房間')}${command('leave', '關閉房間', 'leave', 'danger')}</div>`);
    return;
  }
  const me = playerById(room.you.id);
  const turn = room.you.action?.kind === 'hunter' || room.lastWordsPlayerId === room.you.id;
  if (room.phase === 'lobby' || room.phase === 'finished' || (!me?.alive && !turn)) {
    sendAction('leave');
    return;
  }
  showDialog('離開這一局？', `<p>離開房間後，你的座位將退出這局遊戲。</p><div class="dialog-actions">
    ${command('cancel-leave', '留在房間')}${command('leave', '離開房間', 'leave', 'danger')}</div>`);
}

function showDialog(title, content, variant) {
  $('dialog').classList.toggle('role-dialog', variant === 'role-dialog');
  $('dialog').classList.toggle('board-dialog', variant === 'board-dialog');
  $('dialog').classList.toggle('invite-dialog', variant === 'invite-dialog');
  $('dialog-title').textContent = title;
  $('dialog-content').innerHTML = content;
  if (!$('dialog').open) $('dialog').showModal();
}

function showInvitation() {
  const { code } = room;
  const url = inviteUrl(code);
  const { hostname } = location;
  const loopback = hostname === 'localhost' || hostname === '[::1]' || /^127\.(?:\d+\.){2}\d+$/.test(hostname);
  showDialog('邀請好友', `<div class="invite-share">
    <div class="invite-code"><span>房間碼</span><strong>${code}</strong></div>
    <canvas id="invite-qr" class="invite-qr" role="img" aria-label="加入房間 ${code} 的 QR Code"></canvas>
    <p>掃描後輸入暱稱即可加入。</p>
    ${loopback ? '<p class="invite-note">手機掃碼時，請先用主機的區網或公開網址開啟這個房間。</p>' : ''}
    <div class="invite-link-row">
      <input id="invite-link" type="text" aria-label="邀請連結" readonly>
      ${command('copy-invite', '複製連結', 'copy', 'primary')}
    </div>
    <p id="invite-feedback" class="invite-feedback" role="status"></p>
    </div>`, 'invite-dialog');
  $('invite-link').value = url;
  drawInviteQr($('invite-qr'), url);
}

function drawInviteQr(canvas, url) {
  const qr = qrcode(0, 'M');
  qr.addData(url);
  qr.make();

  const size = qr.getModuleCount();
  const margin = 4;
  const scale = 8;
  const pixels = (size + margin * 2) * scale;
  canvas.width = pixels;
  canvas.height = pixels;
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, pixels, pixels);
  context.fillStyle = '#000';
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      if (qr.isDark(row, col)) context.fillRect((col + margin) * scale, (row + margin) * scale, scale, scale);
    }
  }
}

async function copy(value, confirmation, field = null) {
  const feedback = field ? $('invite-feedback') : null;
  try {
    await navigator.clipboard.writeText(value);
    if (feedback) feedback.textContent = confirmation;
    else toast(confirmation);
  } catch {
    if (field) {
      if (!field.isConnected || !$('dialog').open) return;
      field.focus();
      field.select();
      feedback.textContent = '連結已選取，可使用裝置的複製功能。';
      return;
    }
    showDialog('分享房間', '<p>請複製下方內容並分享給好友。</p><input id="manual-copy" class="manual-copy" aria-label="可複製的房間資訊" readonly>');
    const input = $('manual-copy');
    input.value = value;
    input.focus();
    input.select();
  }
}

function inviteUrl(code) {
  const url = new URL('/', location.origin);
  url.searchParams.set('room', code);
  return url.href;
}

function roleCards() {
  return Object.values(ROLES).map((role) => `<article class="role-card ${role.color}" aria-label="${role.name}">
    ${cardArt(role, true)}<div class="role-card-info"><span class="badge">${role.faction}</span><p>${role.description}</p></div></article>`).join('');
}

function cardArt(role, lazy = false) {
  return `<img class="card-art" src="${role.card}" alt="${role.name}身分牌" width="1024" height="1536" decoding="async"${lazy ? ' loading="lazy"' : ''} draggable="false">`;
}

function cardBack(extra = '') {
  return `<span class="card-back ${extra}" aria-hidden="true"><span class="card-emblem">${icon('moon')}</span></span>`;
}

function playerById(id) {
  return room.players.find((player) => player.id === id);
}

function command(name, label, symbol = '', type = '', disabled = false) {
  return `<button class="button ${type}" type="button" data-command="${name}" data-focus="${name}"${disabled ? ' disabled' : ''}>${symbol ? icon(symbol) : ''}${label}</button>`;
}

function toast(message, error = false) {
  const element = $('toast');
  clearTimeout(toastTimer);
  element.textContent = message;
  element.classList.toggle('error', error);
  element.hidden = false;
  toastTimer = setTimeout(() => { element.hidden = true; }, 3600);
}

function patch(element, markup) {
  if (rendered.get(element) === markup) return;
  const focused = element.contains(document.activeElement) ? document.activeElement.dataset?.focus : null;
  rendered.set(element, markup);
  element.innerHTML = markup;
  if (focused) element.querySelector(`[data-focus="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
}

function initial(name) {
  return html([...name][0]);
}

function html(value) {
  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(value ?? '').replace(/[&<>"']/g, (character) => entities[character]);
}

function storedSession(store, key) {
  try {
    const entry = JSON.parse(getStorage(store, key));
    if (ROOM_CODE.test(entry?.code ?? '') && /^[\w-]{43}$/.test(entry.token ?? '')) return entry;
  } catch {
    // A new room can be joined when browser storage is unavailable.
  }
  return null;
}

function getStorage(store, key) {
  try { return window[store].getItem(key); } catch { return null; }
}

function saveStorage(store, key, value) {
  try {
    if (value === null) window[store].removeItem(key);
    else window[store].setItem(key, value);
  } catch {
    // The room remains playable without persistence across reloads.
  }
}
