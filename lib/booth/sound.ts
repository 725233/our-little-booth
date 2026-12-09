/**
 * Shutter and countdown sounds, synthesised with the Web Audio API so no audio
 * files are needed. The AudioContext is created lazily from a user gesture
 * (browsers block autoplaying audio otherwise).
 */
let context: AudioContext | null = null;

function getContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!context) {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    context = new Ctor();
  }
  return context;
}

/** Call from a click handler so later sounds are allowed to play. */
export function unlockAudio(): void {
  const ctx = getContext();
  if (ctx && ctx.state === "suspended") void ctx.resume();
}

function noiseBurst(ctx: AudioContext, at: number, duration: number, gain: number, freq: number) {
  const length = Math.max(1, Math.floor(ctx.sampleRate * duration));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  // Deterministic pseudo-noise is fine for a click.
  let seed = 1234567;
  for (let i = 0; i < length; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    const decay = 1 - i / length;
    data[i] = ((seed / 0x7fffffff) * 2 - 1) * decay * decay;
  }
  const source = ctx.createBufferSource();
  source.buffer = buffer;

  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.value = freq;
  filter.Q.value = 0.9;

  const amp = ctx.createGain();
  amp.gain.setValueAtTime(gain, at);
  amp.gain.exponentialRampToValueAtTime(0.0001, at + duration);

  source.connect(filter).connect(amp).connect(ctx.destination);
  source.start(at);
  source.stop(at + duration);
}

/** A two-stage mechanical shutter: mirror slap, then curtain close. */
export function playShutter(): void {
  const ctx = getContext();
  if (!ctx) return;
  const t = ctx.currentTime + 0.005;
  noiseBurst(ctx, t, 0.05, 0.9, 2400);
  noiseBurst(ctx, t + 0.075, 0.09, 0.7, 1500);
}

/** A soft tick for each countdown second; the last second is higher. */
export function playTick(final = false): void {
  const ctx = getContext();
  if (!ctx) return;
  const t = ctx.currentTime + 0.005;
  const osc = ctx.createOscillator();
  osc.type = "sine";
  osc.frequency.value = final ? 1320 : 880;
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0.0001, t);
  amp.gain.exponentialRampToValueAtTime(0.12, t + 0.01);
  amp.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
  osc.connect(amp).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + 0.16);
}
