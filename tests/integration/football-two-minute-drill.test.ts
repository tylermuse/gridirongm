/**
 * Trailing late, the offense throws (Tyler 12/8: "1 minute left, down 7 or 3, and they run the ball from their own 25").
 * lateGame.ts is read by both engines: playByPlay.ts caps its run chance with it, liveCoachEngine.ts raises its pass
 * chance with it.
 */
import { describe, it, expect } from 'vitest';
import { inTwoMinuteDrill, lateGameDeepShare, lateGameMaxRunChance } from '@bs/sport-football/sim/lateGame';

const at = (timeSecs: number, scoreDiff: number, fieldPos = 25, quarter = 4, overtime = false) =>
  ({ quarter, timeSecs, scoreDiff, fieldPos, overtime });

describe('late-game play calling', () => {
  it('runs almost never in the two-minute drill while trailing, timeouts or not', () => {
    expect(lateGameMaxRunChance(at(60, -7))).toBe(0.05);
    expect(lateGameMaxRunChance(at(60, -3))).toBe(0.05);
    expect(lateGameMaxRunChance(at(119, -1, 70))).toBe(0.05);
    expect(inTwoMinuteDrill(at(60, -3))).toBe(true);
  });

  it('still runs at the goal line', () => {
    expect(lateGameMaxRunChance(at(60, -3, 98))).toBe(0.4);
  });

  it('is pass-heavy but not desperate from 5:00 to 2:00', () => {
    expect(lateGameMaxRunChance(at(240, -10))).toBe(0.15);
    expect(lateGameMaxRunChance(at(240, -3))).toBe(0.3);
  });

  it('leaves the call alone when leading, tied, early, or in overtime', () => {
    expect(lateGameMaxRunChance(at(60, 3))).toBeNull();
    expect(lateGameMaxRunChance(at(60, 0))).toBeNull();
    expect(lateGameMaxRunChance(at(400, -7))).toBeNull();
    expect(lateGameMaxRunChance(at(60, -7, 25, 3))).toBeNull();
    expect(lateGameMaxRunChance(at(60, -3, 25, 5, true))).toBeNull();
  });

  it('takes more deep shots when the field is long, fewer in the red zone', () => {
    expect(lateGameDeepShare(at(90, -7, 25), 0.25)).toBe(0.35);
    expect(lateGameDeepShare(at(30, -7, 25), 0.25)).toBe(0.5);
    expect(lateGameDeepShare(at(60, -7, 85), 0.25)).toBe(0.15);
    expect(lateGameDeepShare(at(600, -7, 25), 0.25)).toBe(0.25);
  });
});
