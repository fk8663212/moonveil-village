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
  // The shared screen growls after reading the news aloud instead.
  if (next.bear === 'growl' && previous.bear !== 'growl' && !next.narratorId && next.phase !== 'finished') return 'growl';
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
  if (name === 'growl') {
    growl(context);
    return;
  }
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

// Two rough low voices with a fast flutter. The overtones keep it audible on phone speakers.
export function growl(audio) {
  const start = audio.currentTime;
  const end = start + 1.6;
  const volume = audio.createGain();
  volume.gain.setValueAtTime(0.0001, start);
  volume.gain.exponentialRampToValueAtTime(0.4, start + 0.25);
  volume.gain.setValueAtTime(0.4, start + 0.9);
  volume.gain.exponentialRampToValueAtTime(0.0001, end);
  const throat = audio.createBiquadFilter();
  throat.type = 'lowpass';
  throat.frequency.setValueAtTime(500, start);
  throat.frequency.linearRampToValueAtTime(1300, start + 0.5);
  throat.frequency.linearRampToValueAtTime(350, end);
  const flutter = audio.createGain();
  flutter.gain.value = 0.6;
  const rattle = audio.createOscillator();
  rattle.frequency.value = 27;
  const depth = audio.createGain();
  depth.gain.value = 0.4;
  rattle.connect(depth).connect(flutter.gain);
  const voices = [1, 1.06].map((ratio) => {
    const voice = audio.createOscillator();
    voice.type = 'sawtooth';
    voice.frequency.setValueAtTime(85 * ratio, start);
    voice.frequency.linearRampToValueAtTime(125 * ratio, start + 0.5);
    voice.frequency.linearRampToValueAtTime(65 * ratio, end);
    voice.connect(throat);
    return voice;
  });
  throat.connect(flutter).connect(volume).connect(audio.destination);
  for (const source of [rattle, ...voices]) {
    source.start(start);
    source.stop(end);
  }
}
