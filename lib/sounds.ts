// Subtle Web Audio synthesizer for tactile studio sound cues (zero external assets).

let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedCtx || sharedCtx.state === 'closed') {
    sharedCtx = new AudioCtx();
  }
  if (sharedCtx.state === 'suspended') {
    sharedCtx.resume().catch(() => {});
  }
  return sharedCtx;
}

function playTone(
  freq: number,
  durationSec: number,
  options: {
    type?: OscillatorType;
    gain?: number;
    delaySec?: number;
    endFreq?: number;
  } = {}
) {
  const ctx = getAudioContext();
  if (!ctx) return;

  const { type = 'sine', gain = 0.06, delaySec = 0, endFreq } = options;
  const start = ctx.currentTime + delaySec;
  const stop = start + durationSec;

  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  if (endFreq !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), stop);
  }

  amp.gain.setValueAtTime(0.0001, start);
  amp.gain.linearRampToValueAtTime(gain, start + Math.min(0.015, durationSec * 0.2));
  amp.gain.exponentialRampToValueAtTime(0.0001, stop);

  osc.connect(amp);
  amp.connect(ctx.destination);
  osc.start(start);
  osc.stop(stop + 0.01);
}

/** Crisp mechanical key tap for UI selections. */
export function playTap(enabled: boolean) {
  if (!enabled) return;
  playTone(520, 0.045, { type: 'triangle', gain: 0.032, endFreq: 310 });
}

/** Soft metronome tick for 3-2-1 countdown. */
export function playTick(enabled: boolean, remaining: number) {
  if (!enabled) return;
  const freq = remaining === 1 ? 660 : 480;
  playTone(freq, 0.09, { type: 'sine', gain: 0.055, endFreq: freq * 0.92 });
}

/** Warm rising dual-tone cue when recording begins. */
export function playRecordStart(enabled: boolean) {
  if (!enabled) return;
  playTone(440, 0.11, { type: 'sine', gain: 0.05, delaySec: 0 });
  playTone(659.25, 0.16, { type: 'sine', gain: 0.055, delaySec: 0.055 });
}

/** Soft woodblock-like release cue when recording stops. */
export function playRecordStop(enabled: boolean) {
  if (!enabled) return;
  playTone(520, 0.08, { type: 'triangle', gain: 0.045, endFreq: 280 });
}

/** Gentle chime when analysis completes (richer triad on strong scores / personal best). */
export function playSuccess(enabled: boolean, celebratory: boolean) {
  if (!enabled) return;
  if (celebratory) {
    playTone(523.25, 0.22, { type: 'sine', gain: 0.05, delaySec: 0 });
    playTone(659.25, 0.24, { type: 'sine', gain: 0.05, delaySec: 0.07 });
    playTone(783.99, 0.34, { type: 'sine', gain: 0.055, delaySec: 0.14 });
    playTone(1046.5, 0.42, { type: 'triangle', gain: 0.035, delaySec: 0.21 });
  } else {
    playTone(493.88, 0.18, { type: 'sine', gain: 0.045, delaySec: 0 });
    playTone(659.25, 0.28, { type: 'sine', gain: 0.045, delaySec: 0.08 });
  }
}
