import { describe, it, expect } from 'vitest';
import { planOnCamera, MAX_HOLD, type ShotLine } from '@/lib/spotlight/showShots';
import { CLOSED, ENV_RATE, idleWarp, mouthEnvelope, opennessAt, patchFor } from '@/lib/spotlight/showVisemes';

let n = 0;
const L = (speaker: 'marcus' | 'tony', words: number, bare: boolean, topicIdx = 0, look?: string): ShotLine =>
  ({ kind: 'tts', speaker, words, bare, topicIdx, look: look ?? (bare ? 'none' : `look-${n++}`) });
const clip: ShotLine = { kind: 'other', speaker: 'tony', words: 0, bare: false, topicIdx: -1 };

describe('planOnCamera (viseme mode)', () => {
  it('opens a topic on its graphic, then puts banter on camera', () => {
    const s = planOnCamera([L('marcus', 20, true), L('tony', 15, true), L('marcus', 12, false), L('tony', 14, true)]);
    expect(s.map(x => x.kind)).toEqual(['gfx', 'talk', 'gfx', 'talk']);
  });
  it('a short line never gets its own cut', () => {
    expect(planOnCamera([L('marcus', 20, false), L('tony', 15, true), L('marcus', 3, false)]).map(x => x.kind)).toEqual(['gfx', 'talk', 'talk']);
  });
  it('a graphic that has held too long comes back to the hosts', () => {
    const s = planOnCamera([L('marcus', 15, false, 0, 'a'), L('tony', 9, false, 0, 'a'), L('marcus', MAX_HOLD, false, 0, 'a')]);
    expect(s.map(x => x.kind)).toEqual(['gfx', 'gfx', 'talk']);
  });
  it('keeps the verdict board up and leaves clips alone', () => {
    const v = { ...L('tony', 20, true, 1), verdict: true };
    expect(planOnCamera([L('marcus', 20, true), clip, v]).map(x => x.kind)).toEqual(['gfx', 'cam', 'gfx']);
  });
});

describe('mouth envelope', () => {
  const sr = 16000;
  // 0.2 s silence, 0.3 s tone, 0.2 s silence, 0.3 s tone.
  const audio = new Float32Array(sr);
  for (let i = 0; i < sr; i++) {
    const t = i / sr;
    const on = (t >= 0.2 && t < 0.5) || (t >= 0.7 && t < 1.0);
    audio[i] = on ? 0.5 * Math.sin(2 * Math.PI * 180 * t) : 0.0005 * Math.sin(2 * Math.PI * 90 * t);
  }
  const env = mouthEnvelope(audio, sr);

  it('samples at ENV_RATE and stays within 0..1', () => {
    expect(env.length).toBe(ENV_RATE);
    for (const v of env) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); }
  });
  it('opens on sound and closes in the gaps', () => {
    expect(opennessAt(env, 0.35)).toBeGreaterThan(0.7);
    expect(opennessAt(env, 0.08)).toBeLessThan(CLOSED);
    expect(opennessAt(env, 0.62)).toBeLessThan(0.3);
    expect(opennessAt(env, 0.85)).toBeGreaterThan(0.7);
  });
  it('is closed outside the line', () => {
    expect(opennessAt(env, -1)).toBe(0);
    expect(opennessAt(env, 5)).toBe(0);
  });
  it('can cover just part of the buffer', () => {
    expect(mouthEnvelope(audio, sr, 0.2, 0.5).length).toBe(15);
  });
});

describe('patch choice', () => {
  const meta = { open: [0, 0.1, 0.3, 0.32, 0.6, 0.62, 0.9, 0.92] };
  it('shows the idle mouth when closed', () => {
    expect(patchFor(meta, 0.02, 0)).toBe(-1);
  });
  it('picks the nearest openness, alternating close variants by syllable', () => {
    expect([2, 3]).toContain(patchFor(meta, 0.31, 0));
    expect(patchFor(meta, 0.31, 0)).not.toBe(patchFor(meta, 0.31, 1));
    expect([6, 7]).toContain(patchFor(meta, 0.95, 3));
  });
  it('follows the idle loop frame by frame, wrapping', () => {
    const idle = [[1, 0, 0, 0, 1, 0], [1, 0, 2, 0, 1, 1]];
    expect(idleWarp({ idle, fps: 25 }, 0.05)).toEqual(idle[1]);
    expect(idleWarp({ idle, fps: 25 }, 0.08)).toEqual(idle[0]);
    expect(idleWarp({ idle: [], fps: 25 }, 1)).toEqual([1, 0, 0, 0, 1, 0]);
  });
});
