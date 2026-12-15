/**
 * Big Moments: short stings, synthesized so there are no files to load.
 *
 * Browsers only let a page make sound after the player has tapped or clicked
 * something. A sim starts with a click, so the context is normally running by
 * the time a card shows; if it isn't, the sting is skipped rather than queued.
 */

export type StingId = 'small' | 'big' | 'champion' | 'heartbreak' | 'ring';

/** [frequency Hz, start s, length s]. */
const STINGS: Record<StingId, { notes: [number, number, number][]; wave: OscillatorType; gain: number }> = {
  small: { wave: 'triangle', gain: 0.1, notes: [[659, 0, 0.12], [880, 0.09, 0.2]] },
  big: { wave: 'triangle', gain: 0.12, notes: [[523, 0, 0.12], [659, 0.1, 0.12], [784, 0.2, 0.14], [1047, 0.32, 0.4]] },
  champion: {
    wave: 'sawtooth', gain: 0.07,
    notes: [[392, 0, 0.16], [523, 0.16, 0.16], [659, 0.32, 0.16], [784, 0.48, 0.3], [659, 0.8, 0.12], [784, 0.92, 0.12], [1047, 1.04, 0.8]],
  },
  // Draft-day call: two short phone rings.
  ring: {
    wave: 'sine', gain: 0.08,
    notes: [0, 0.1, 0.2, 0.3, 0.75, 0.85, 0.95, 1.05].map((at, i): [number, number, number] => [i % 2 ? 1318 : 1047, at, 0.1]),
  },
  heartbreak: { wave: 'sine', gain: 0.1, notes: [[392, 0, 0.3], [330, 0.26, 0.3], [262, 0.52, 0.6]] },
};

let ctx: AudioContext | null = null;

function context(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext
    ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    ctx ??= new Ctor();
    return ctx;
  } catch {
    return null;
  }
}

export function playSting(id: StingId): void {
  const ac = context();
  if (!ac) return;
  const start = () => {
    if (ac.state !== 'running') return;
    const sting = STINGS[id];
    const t0 = ac.currentTime + 0.02;
    for (const [freq, at, len] of sting.notes) {
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = sting.wave;
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0, t0 + at);
      gain.gain.linearRampToValueAtTime(sting.gain, t0 + at + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + at + len);
      osc.connect(gain).connect(ac.destination);
      osc.start(t0 + at);
      osc.stop(t0 + at + len + 0.05);
    }
  };
  if (ac.state === 'running') start();
  else void ac.resume().then(start, () => {});
}
