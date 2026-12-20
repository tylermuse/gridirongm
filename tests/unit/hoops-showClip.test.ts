import { describe, expect, it } from 'vitest';
import type { PlayLog, PlayLogEntry } from '@bs/sport-basketball';
import { assignKeyPlays, keyPlaysOf } from '../../apps/bs-basketball/src/lib/videoShow/showClip';

// ids: 0–1 home (us), 2–3 away
const ids = ['h1', 'h2', 'a1', 'a2'];
const names: Record<string, string> = { h1: 'Wagler', h2: 'Knueppel', a1: 'Booker', a2: 'Green' };
const lastName = (id: string) => names[id];

function log(): PlayLog {
  const entries: PlayLogEntry[] = [];
  let h = 0, a = 0;
  const make = (q: number, t: number, o: 'h' | 'a', who: number, pts: 2 | 3, extra: Partial<Extract<PlayLogEntry, { k: 'p' }>> = {}) => {
    if (o === 'h') h += pts; else a += pts;
    entries.push({ k: 'p', q, t, o, pts, h, a, st: pts === 3 ? 'three' : 'at_rim', e: [[who, 'fga'], [who, 'fgm'], [who, 'pts', pts]], ...extra });
  };
  // A back-and-forth game: sides trade baskets, the home side wins it late.
  for (let q = 1; q <= 4; q++) for (let i = 0; i < 10; i++) {
    make(q, 700 - i * 60, 'h', i % 2, 2);
    make(q, 680 - i * 60, 'a', 2 + (i % 2), 2);
  }
  make(4, 40, 'a', 2, 3);                 // away goes up three
  make(4, 25, 'h', 0, 3);                 // ties it
  make(4, 3, 'h', 0, 2, { d: 1 });        // the winner, a dunk
  return { ids, entries };
}

describe('keyPlaysOf', () => {
  it('returns nothing without a play log', () => {
    expect(keyPlaysOf(undefined, true, lastName)).toEqual([]);
  });

  it('picks the late baskets that decided it, numbered in game order', () => {
    const plays = keyPlaysOf(log(), true, lastName);
    expect(plays.length).toBeGreaterThan(0);
    expect(plays.length).toBeLessThanOrEqual(6);
    expect(plays.map(p => p.n)).toEqual(plays.map((_, i) => i + 1));
    expect([...plays].sort((x, y) => x.idx - y.idx)).toEqual(plays);
    const last = plays.at(-1)!;
    expect(last.title).toBe('Wagler dunk');
    expect(last.swing).toBe('the go-ahead basket for good');
    expect(last.ours).toBe(true);
    expect([last.us, last.them]).toEqual([85, 83]);
    // The team's own baskets make up at least half.
    expect(plays.filter(p => p.ours).length).toBeGreaterThanOrEqual(Math.min(3, plays.length));
    // The opening basket is never a "lead change".
    expect(plays.some(p => p.idx === 0)).toBe(false);
  });

  it('reads the score from the away side too', () => {
    const last = keyPlaysOf(log(), false, lastName).find(p => p.title === 'Wagler dunk')!;
    expect(last.ours).toBe(false);
    expect([last.us, last.them]).toEqual([83, 85]);
  });
});

describe('assignKeyPlays', () => {
  const plays = keyPlaysOf(log(), true, lastName);
  it('uses the writer\'s mark, else the named player\'s next unused play', () => {
    const wagler = plays.filter(p => p.playerId === 'h1').map(p => p.n);
    const out = assignKeyPlays([
      null,
      { text: 'Nothing about anyone here.' },
      { text: 'This one is marked.', play: wagler.at(-1) },
      { text: 'Wagler was everywhere.' },
    ], plays, lastName);
    expect(out[0]).toBeNull();
    expect(out[1]).toBeNull();
    expect(out[2]).toBe(wagler.at(-1));
    // Not the marked one again.
    expect(out[3]).toBe(wagler.length > 1 ? wagler[0] : null);
  });
});
