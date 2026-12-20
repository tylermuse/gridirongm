import { describe, expect, it } from 'vitest';
import { clockSeconds, scorebugAt, scorebugKey, scorebugMessages } from '../../apps/bs-basketball/src/lib/live/scorebugSync';

type Ev = { quarter: number; clock: string; home: number; away: number; possIdx?: number };

// A short game as the viewer sees it: [0] away miss, [1] away putback (same possession), [2] home three,
// [3] end of the 1st, [4] away two, [5] its and-one free throw (same possession), [6] final.
const events: Ev[] = [
  { quarter: 1, clock: '11:40', home: 0, away: 0, possIdx: 2 },
  { quarter: 1, clock: '11:40', home: 0, away: 2, possIdx: 2 },
  { quarter: 1, clock: '11:21', home: 3, away: 2, possIdx: 3 },
  { quarter: 1, clock: '0:00', home: 3, away: 2 },
  { quarter: 4, clock: '0:09', home: 3, away: 4, possIdx: 7 },
  { quarter: 4, clock: '0:09', home: 3, away: 5, possIdx: 7 },
  { quarter: 4, clock: '0:00', home: 3, away: 5 },
];

describe('BS Hoops Court Cam scorebug sync', () => {
  it('reads a clock string as seconds', () => {
    expect(clockSeconds('12:00')).toBe(720);
    expect(clockSeconds('8:42')).toBe(522);
    expect(clockSeconds('0:00')).toBe(0);
  });

  it('has nothing to send before tip-off', () => {
    expect(scorebugAt(events, 0)).toBeNull();
    expect(scorebugAt([], 0)).toBeNull();
    expect(scorebugAt([], 5)).toBeNull();
  });

  it('Skip to final: the real final score, never 0-0', () => {
    const s = scorebugAt(events, events.length);
    expect(s).toEqual({ quarter: 4, clock: 0, home: 3, away: 5, final: true });
    expect(scorebugMessages(s!)).toEqual([
      { type: 'bsh:clock', clock: 0, quarter: 4, final: true },
      { type: 'bsh:score', home: 3, away: 5 },
    ]);
    // a cursor past the end is the final too
    expect(scorebugAt(events, 99)).toEqual(s);
  });

  it('Next quarter: the score and period at the break, the same as the viewer header', () => {
    expect(scorebugAt(events, 4)).toEqual({ quarter: 1, clock: 0, home: 3, away: 2, final: false });
  });

  it('mid-possession: the score Court Cam already showed for that possession, so the bug never runs backwards', () => {
    // the cursor has revealed only the miss; the sim played the putback too
    expect(scorebugAt(events, 1)).toEqual({ quarter: 1, clock: 700, home: 0, away: 2, final: false });
    expect(scorebugAt(events, 2)).toEqual({ quarter: 1, clock: 700, home: 0, away: 2, final: false });
    // it does not read ahead into the next possession
    expect(scorebugAt(events, 3)).toEqual({ quarter: 1, clock: 681, home: 3, away: 2, final: false });
    expect(scorebugAt(events, 5)).toEqual({ quarter: 4, clock: 9, home: 3, away: 5, final: false });
  });

  it('overtime keeps its period number for the FINAL/OT label', () => {
    const ot: Ev[] = [...events.slice(0, 6), { quarter: 5, clock: '0:00', home: 9, away: 7 }];
    expect(scorebugAt(ot, ot.length)).toEqual({ quarter: 5, clock: 0, home: 9, away: 7, final: true });
  });

  it('keys change only when what the bug shows changes', () => {
    expect(scorebugKey(null)).toBe('');
    expect(scorebugKey(scorebugAt(events, 1))).toBe(scorebugKey(scorebugAt(events, 2)));
    expect(scorebugKey(scorebugAt(events, 6))).not.toBe(scorebugKey(scorebugAt(events, 7)));
  });
});
