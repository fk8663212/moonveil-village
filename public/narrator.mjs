import { ROLES } from './rules.mjs';
import { playCue } from './sound.mjs';

// The shared screen reads these lines aloud. They only use facts every player may hear.
export const NIGHT_STEPS = Object.freeze({
  close: { label: '天黑', open: '天黑，請閉眼。' },
  guard: { label: '守衛', open: '守衛請睜眼。請選擇今晚要守護的人。' },
  wolf: { label: '狼人', open: '狼人請睜眼。請確認隊友，並選擇今晚要襲擊的人。' },
  'wolf-beauty': { label: '狼美人', open: '狼美人請睜眼。請選擇今晚要魅惑的人。' },
  gargoyle: { label: '石像鬼', open: '石像鬼請睜眼。請選擇今晚要查驗的人。' },
  gravekeeper: { label: '守墓人', open: '守墓人請睜眼。請查看白天出局者的陣營。' },
  seer: { label: '預言家', open: '預言家請睜眼。請選擇今晚要查驗的人。' },
  silencer: { label: '禁言長老', open: '禁言長老請睜眼。請選擇明天要禁言的人。' },
  witch: { label: '女巫', open: '女巫請睜眼。請查看今晚的情況，並決定是否用藥。' },
});

const CLOSE_GAP_MS = 2000;
const LINE_GAP_MS = 400;
const GROWL_GAP_MS = 2000;

export function linesFor(previous, next) {
  if (!previous || next.pausedRemainingMs !== null) return [];
  const moved = previous.phase !== next.phase || previous.round !== next.round || previous.nightStep !== next.nightStep
    || previous.dealId !== next.dealId || previous.speech?.playerId !== next.speech?.playerId
    || previous.avenger?.playerId !== next.avenger?.playerId;
  const resumed = previous.pausedRemainingMs !== null;
  const lines = [];
  if (moved && previous.nightStep && previous.nightStep !== 'close') {
    lines.push({ text: `${NIGHT_STEPS[previous.nightStep].label}請閉眼。`, gap: CLOSE_GAP_MS });
  }
  if (next.phase === 'dawn' && moved) lines.push({ text: '天亮了，請大家睜眼。' });
  const result = moved && ['dawn', 'verdict'].includes(next.phase) ? next.note : addedNote(previous.note, next.note);
  if (result) lines.push({ text: result });
  if (next.bear === 'growl' && previous.bear !== 'growl') lines.push({ cue: 'growl', gap: GROWL_GAP_MS });
  if (moved || resumed) {
    const opening = openingFor(next);
    if (opening) lines.push({ text: opening });
  }
  return lines;
}

function addedNote(previous, next) {
  if (previous === next) return '';
  return previous && next.startsWith(previous) ? next.slice(previous.length).trim() : next;
}

function openingFor({ phase, nightStep, speech, lastWordsPlayerId, runoffCandidateIds, avenger, winner, players }) {
  const name = (id) => players.find((player) => player.id === id)?.name;
  switch (phase) {
    case 'deal': return '遊戲開始。請在自己的手機上查看身分牌，看完後按下準備好了。';
    case 'night':
    case 'witch': return NIGHT_STEPS[nightStep]?.open;
    case 'discussion': return speech ? `請 ${name(speech.playerId)} 發言。` : '請大家開始討論。';
    case 'tie-speech': return `請 ${name(speech.playerId)} 發言。`;
    case 'vote': return runoffCandidateIds ? '請在手機上，針對平票的玩家重新投票。' : '發言結束。請在手機上投票。';
    case 'last-words': return `請 ${name(lastWordsPlayerId)} 留下遺言。`;
    case 'hunter': return `${ROLES[avenger.role].name}出局。請在手機上決定是否反擊。`;
    case 'finished': return winner === 'wolf' ? '遊戲結束，狼人陣營獲勝。' : '遊戲結束，村民陣營獲勝。';
    default: return '';
  }
}

let script = 0;
let utterance = null;

export function speak(lines) {
  if (!('speechSynthesis' in window)) return;
  silence();
  const current = script;
  const next = (index) => {
    if (current !== script || index >= lines.length) return;
    const { text, cue, gap = LINE_GAP_MS } = lines[index];
    if (cue) {
      playCue(cue);
      setTimeout(next, gap, index + 1);
      return;
    }
    // Browsers drop the end event if the utterance is collected, so keep a reference.
    utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'zh-TW';
    utterance.voice = chineseVoice();
    utterance.rate = 0.95;
    utterance.onend = () => setTimeout(next, gap, index + 1);
    speechSynthesis.speak(utterance);
  };
  next(0);
}

export function silence() {
  script++;
  if ('speechSynthesis' in window) speechSynthesis.cancel();
}

function chineseVoice() {
  const voices = speechSynthesis.getVoices();
  return voices.find(({ lang }) => /^zh[-_]TW/i.test(lang)) ?? voices.find(({ lang }) => /^zh/i.test(lang)) ?? null;
}
