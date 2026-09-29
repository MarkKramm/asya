// The page's entire soundtrack is synthesised in code with the Web Audio API -
// there are no audio files anywhere in this project. Keeping it generated means
// the single-file build stays tiny and the music can react to the story instead
// of looping a fixed track.

const SILENT = 0.0001;
const MASTER_VOLUME = 0.5;
const AMBIENT_VOLUME = 0.055;
const AMBIENT_QUIET = 0.015;

// The twenty taps climb this pentatonic ladder as the meadow lights up, so the
// reveal always lands on a consonant note no matter how fast someone taps.
const TAP_LADDER = [
  261.63, 293.66, 329.63, 392, 440, 523.25, 587.33, 659.25, 783.99, 880, 1046.5,
];

const NOTES = {
  C4: 261.63,
  D4: 293.66,
  E4: 329.63,
  G4: 392,
  A4: 440,
  C5: 523.25,
  D5: 587.33,
  E5: 659.25,
  G5: 783.99,
  A5: 880,
  C6: 1046.5,
} as const;

type NoteName = keyof typeof NOTES;

// A sine plus two quiet partials reads as a soft bell rather than a raw tone.
const PARTIALS = [
  { mult: 1, gain: 1, decay: 1 },
  { mult: 2.01, gain: 0.18, decay: 0.5 },
  { mult: 3.02, gain: 0.05, decay: 0.26 },
];

let context: AudioContext | null = null;
let masterGain: GainNode | null = null;
let noiseBuffer: AudioBuffer | null = null;
let muted = false;

// Ambient pad: filtered noise with a very slow LFO sweeping the cutoff.
let ambientSource: AudioBufferSourceNode | null = null;
let ambientLfo: OscillatorNode | null = null;
let ambientGain: GainNode | null = null;
let ambientLevel = SILENT;

// The birthday melody plays on its own bus so it can fade out independently.
let melodyTimer: number | null = null;
let melodyGain: GainNode | null = null;
let melodyCursor = 0;

function getContext(): AudioContext | null {
  if (context) return context;
  if (typeof window === "undefined") return null;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  const created = new Ctor();
  const gain = created.createGain();
  gain.gain.value = muted ? SILENT : MASTER_VOLUME;
  gain.connect(created.destination);
  context = created;
  masterGain = gain;
  return created;
}

/** Resumes the audio clock on the first real user gesture. */
export function resumeAudio(): void {
  const ctx = getContext();
  if (ctx && ctx.state !== "running" && ctx.state !== "closed") void ctx.resume();
}

/** Pauses the clock when the tab goes to the background. Never creates one. */
export function suspendAudio(): void {
  if (context && context.state === "running") void context.suspend();
}

/** Picks the clock back up on return. Never creates one. */
export function resumeAudioIfSuspended(): void {
  if (context && context.state !== "running" && context.state !== "closed") void context.resume();
}

function now(): number {
  return getContext()?.currentTime ?? 0;
}

function createNoiseSource(ctx: AudioContext): AudioBufferSourceNode | null {
  if (!noiseBuffer) {
    const length = Math.floor(ctx.sampleRate * 2);
    noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let index = 0; index < length; index += 1) data[index] = Math.random() * 2 - 1;
  }
  const source = ctx.createBufferSource();
  source.buffer = noiseBuffer;
  source.loop = true;
  return source;
}

function playNote(
  frequency: number,
  pan: number,
  when: number,
  peak = 0.14,
  decay = 1.4,
  attack = 0.012,
  destination?: AudioNode,
): void {
  const ctx = getContext();
  const out = destination ?? masterGain;
  if (!ctx || !out) return;
  const envelope = ctx.createGain();
  const panner = ctx.createStereoPanner();
  panner.pan.value = Math.max(-1, Math.min(1, pan));
  envelope.gain.setValueAtTime(SILENT, when);
  envelope.gain.linearRampToValueAtTime(peak, when + attack);
  envelope.gain.exponentialRampToValueAtTime(SILENT, when + decay);
  envelope.connect(panner).connect(out);
  PARTIALS.forEach((partial) => {
    const oscillator = ctx.createOscillator();
    const partialGain = ctx.createGain();
    oscillator.type = "sine";
    oscillator.frequency.value = frequency * partial.mult;
    partialGain.gain.setValueAtTime(partial.gain, when);
    partialGain.gain.exponentialRampToValueAtTime(SILENT, when + decay * partial.decay);
    oscillator.connect(partialGain).connect(envelope);
    oscillator.start(when);
    oscillator.stop(when + decay + 0.06);
  });
}

/** One light gathered. `index` is zero-based, `total` is REVEAL_TAPS. */
export function playTap(index: number, total: number, pan: number): void {
  const step = Math.round((index * (TAP_LADDER.length - 1)) / (total - 1));
  playNote(TAP_LADDER[step], pan, now(), 0.2, 0.85);
}

/** Warm chord that lands when the twentieth light is gathered. */
export function playRevealChord(): void {
  const time = now();
  [NOTES.C5, NOTES.E5, NOTES.G5, NOTES.C6].forEach((note, index) => {
    playNote(note, 0, time + index * 0.07, 0.13, 1.7);
  });
}

/** Rising airy sweep that follows the chord. */
export function playRevealWhoosh(): void {
  const ctx = getContext();
  if (!ctx || !masterGain) return;
  const noise = createNoiseSource(ctx);
  if (!noise) return;
  const time = ctx.currentTime;
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.Q.value = 1;
  filter.frequency.setValueAtTime(1000, time);
  filter.frequency.linearRampToValueAtTime(1500, time + 0.1);
  filter.frequency.linearRampToValueAtTime(700, time + 0.48);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(SILENT, time);
  gain.gain.linearRampToValueAtTime(0.2, time + 0.055);
  gain.gain.exponentialRampToValueAtTime(SILENT, time + 0.44);
  noise.connect(filter).connect(gain).connect(masterGain);
  noise.start(time);
  noise.stop(time + 0.48);
}

/** The breath that puts the candle out once the wish is held to the end. */
export function playBlowOut(): void {
  const ctx = getContext();
  if (!ctx || !masterGain) return;
  const noise = createNoiseSource(ctx);
  if (!noise) return;
  const time = ctx.currentTime;
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.Q.value = 0.7;
  filter.frequency.setValueAtTime(1100, time);
  filter.frequency.linearRampToValueAtTime(420, time + 0.55);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(SILENT, time);
  gain.gain.linearRampToValueAtTime(0.14, time + 0.11);
  gain.gain.linearRampToValueAtTime(0.09, time + 0.3);
  gain.gain.exponentialRampToValueAtTime(SILENT, time + 0.7);
  noise.connect(filter).connect(gain).connect(masterGain);
  noise.start(time);
  noise.stop(time + 0.75);
}

/** Scattered high notes that sparkle outward as the wish is sent. */
export function playSparkleBurst(): void {
  const time = now();
  const notes = [NOTES.E5, NOTES.G5, NOTES.A5, NOTES.C6, 1174.66];
  const offsets = [0, 0.07, 0.15, 0.22, 0.31];
  const peaks = [0.075, 0.062, 0.082, 0.06, 0.072];
  const decays = [2.2, 1.9, 2.4, 1.8, 2.6];
  const pans = [-0.4, 0.2, -0.15, 0.35, 0.05];
  notes.forEach((note, index) => {
    playNote(note, pans[index], time + offsets[index], peaks[index], decays[index]);
  });
}

/** Two-note chime when the note card rises out of the envelope. */
export function playCardChime(): void {
  const time = now();
  playNote(NOTES.C6, 0, time, 0.16, 1.6);
  playNote(1567.98, 0, time + 0.05, 0.07, 1.2);
}

/** Starts the low filtered-noise bed under the whole story. */
export function startAmbient(): void {
  const ctx = getContext();
  if (!ctx || !masterGain || ambientSource) return;
  const noise = createNoiseSource(ctx);
  if (!noise) return;
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 300;
  filter.Q.value = 0.6;
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 0.06;
  const lfoGain = ctx.createGain();
  lfoGain.gain.value = 120;
  lfo.connect(lfoGain).connect(filter.frequency);
  const gain = ctx.createGain();
  gain.gain.value = SILENT;
  noise.connect(filter).connect(gain).connect(masterGain);
  noise.start();
  lfo.start();
  ambientSource = noise;
  ambientLfo = lfo;
  ambientGain = gain;
}

function rampAmbient(target: number, ramp: number): void {
  const ctx = getContext();
  if (!ctx || !ambientGain) return;
  const next = Math.max(target, SILENT);
  const time = ctx.currentTime;
  ambientGain.gain.cancelScheduledValues(time);
  ambientGain.gain.setValueAtTime(ambientLevel, time);
  ambientGain.gain.linearRampToValueAtTime(next, time + ramp);
  ambientLevel = next;
}

/** Ties the ambience to reveal progress so the world sounds closer as it lights. */
export function setAmbientIntensity(value: number): void {
  rampAmbient(AMBIENT_VOLUME * Math.max(0, Math.min(1, value)), 0.6);
}

/** Ducks the bed while a gesture is in progress. */
export function quietAmbient(): void {
  rampAmbient(AMBIENT_QUIET, 1.2);
}

/** Brings the bed back after the gesture resolves. */
export function restoreAmbient(): void {
  rampAmbient(AMBIENT_VOLUME, 1);
}

const MELODY: [NoteName, number][] = [
  ["G5", 0.7], ["E5", 0.7], ["C5", 1.45], ["D5", 0.7], ["E5", 0.7],
  ["G5", 1.45], ["A5", 0.7], ["G5", 0.7], ["E5", 1.45], ["D5", 0.7],
  ["C5", 1.55], ["G5", 0.7], ["A5", 0.7], ["G5", 0.7], ["C6", 1.4],
  ["A5", 0.7], ["G5", 0.7], ["E5", 1.45], ["D5", 0.7], ["E5", 0.7],
  ["D5", 0.7], ["C5", 1.6],
];

// How far ahead of the clock the melody is queued, so scheduling is never late.
const MELODY_LOOKAHEAD = 4;

function scheduleMelody(from: number): number {
  const ctx = getContext();
  const bus = melodyGain;
  if (!ctx || !bus) return 0;
  let cursor = 0;
  MELODY.forEach(([note, duration]) => {
    // Small random offsets keep repeats from sounding mechanical.
    const drift = (Math.random() - 0.5) * 0.05;
    const peak = 0.11 + Math.random() * 0.05;
    const pan = (Math.random() - 0.5) * 0.25;
    playNote(NOTES[note], pan, from + cursor + drift, peak, 1.9, 0.03, bus);
    cursor += duration;
  });
  return cursor;
}

/** Starts the looping birthday melody in the closing scene. */
export function startBirthdayMusic(): void {
  const ctx = getContext();
  if (!ctx || !masterGain || melodyTimer !== null) return;
  const bus = ctx.createGain();
  bus.gain.value = 1;
  bus.connect(masterGain);
  melodyGain = bus;
  melodyCursor = ctx.currentTime + 0.08;
  const pump = () => {
    const current = getContext();
    if (!current || !melodyGain) return;
    while (melodyCursor < current.currentTime + MELODY_LOOKAHEAD) {
      const advanced = scheduleMelody(melodyCursor);
      if (!advanced) break;
      melodyCursor += advanced;
    }
    melodyTimer = window.setTimeout(pump, 1000);
  };
  pump();
}

/** Fades the melody out and tears its bus down. */
export function stopBirthdayMusic(): void {
  if (melodyTimer !== null) {
    window.clearTimeout(melodyTimer);
    melodyTimer = null;
  }
  const ctx = getContext();
  const bus = melodyGain;
  melodyGain = null;
  if (!ctx || !bus) return;
  const time = ctx.currentTime;
  bus.gain.cancelScheduledValues(time);
  bus.gain.setValueAtTime(bus.gain.value, time);
  bus.gain.linearRampToValueAtTime(SILENT, time + 0.4);
  window.setTimeout(() => bus.disconnect(), 600);
}

/** Silences or restores everything without tearing the graph down. */
export function setMuted(next: boolean): void {
  muted = next;
  const ctx = getContext();
  if (!ctx || !masterGain) return;
  const time = ctx.currentTime;
  masterGain.gain.cancelScheduledValues(time);
  masterGain.gain.setValueAtTime(masterGain.gain.value, time);
  masterGain.gain.linearRampToValueAtTime(next ? SILENT : MASTER_VOLUME, time + 0.2);
}

/** Flips the mute state and reports the new value. */
export function toggleMute(): boolean {
  setMuted(!muted);
  return muted;
}

/** Full teardown, used when the app unmounts. */
export function stopAudio(): void {
  stopBirthdayMusic();
  if (ambientLfo) {
    try { ambientLfo.stop(); } catch { /* already stopped */ }
    ambientLfo.disconnect();
    ambientLfo = null;
  }
  if (ambientSource) {
    try { ambientSource.stop(); } catch { /* already stopped */ }
    ambientSource.disconnect();
    ambientSource = null;
  }
  ambientGain = null;
  ambientLevel = SILENT;
}