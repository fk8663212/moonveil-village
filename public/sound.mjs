// Every device plays the same cues, only for changes all players can see.
// In a shared room, a sound for a private turn would reveal that player's role.
const CUES = {
  deal: [523, 659],
  night: [392, 294],
  day: [523, 659, 784],
  vote: [659, 659, 880],
  turn: [784, 988],
  win: [523, 659, 784, 1047],
  warning: [880, 880],
};
const PHASE_CUES = {
  deal: 'deal', night: 'night', witch: 'night', discussion: 'day', vote: 'vote',
  dawn: 'day', verdict: 'turn', 'tie-speech': 'turn', 'last-words': 'turn', hunter: 'turn', finished: 'win',
};

let context = null;

export function cueFor(previous, next) {
  if (!previous) return null;
  if (previous.phase === 'dawn' && next.phase === 'discussion') return 'turn';
  if (previous.phase !== next.phase || previous.round !== next.round) return PHASE_CUES[next.phase] ?? null;
  if (previous.speech?.playerId !== next.speech?.playerId || previous.avenger?.playerId !== next.avenger?.playerId) return 'turn';
  return null;
}

// Browsers only allow audio after the player has touched the page.
export function unlockSound() {
  const Context = window.AudioContext ?? window.webkitAudioContext;
  if (!Context) return;
  context ??= new Context();
  if (context.state !== 'running') context.resume().catch(() => {});
}

export function playCue(name) {
  if (context?.state !== 'running') return;
  CUES[name].forEach((frequency, index) => {
    const start = context.currentTime + index * 0.18;
    const tone = context.createOscillator();
    const volume = context.createGain();
    tone.frequency.value = frequency;
    volume.gain.setValueAtTime(0.0001, start);
    volume.gain.exponentialRampToValueAtTime(0.3, start + 0.02);
    volume.gain.exponentialRampToValueAtTime(0.0001, start + 0.3);
    tone.connect(volume).connect(context.destination);
    tone.start(start);
    tone.stop(start + 0.32);
  });
}
