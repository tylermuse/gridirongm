import { describe, expect, it } from 'vitest';
import type { Player } from '@/types';
import {
  INJURY_LOG_MAX, applyNewInjury, injuryLabel, injuryOutlook, lastingRatingLoss, rollBodyPart, wearMultiplier,
  type InjuryRecord,
} from '@/lib/engine/injuryHistory';
import { durabilityTier, medicalRead } from '@/lib/engine/durability';
import { projectDevelopment } from '@/lib/engine/devOutlook';

/** Small seeded generator so every run rolls the same dice. */
function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makePlayer(position: Player['position'], age = 27): Player {
  return {
    id: 'p', firstName: 'Test', lastName: 'Player', position, age, experience: 5, potential: 80, teamId: 't',
    ratings: {
      overall: 80, speed: 85, strength: 70, agility: 85, awareness: 75, stamina: 80,
      throwing: 60, catching: 70, carrying: 80, blocking: 60, tackling: 60, coverage: 60, passRush: 60, kicking: 40,
    },
    injury: null,
  } as unknown as Player;
}

const acl = (season: number) => ({ season, type: 'ACL Tear', part: 'knee' as const, weeks: 10 });
const never = () => 0.99;

describe('injury history', () => {
  it('lands new injuries on a previously hurt part more often', () => {
    const rng = seeded(7);
    const history: InjuryRecord[] = [{ season: 2029, type: 'Sprain', part: 'shoulder', weeks: 2 }];
    let withHistory = 0;
    let without = 0;
    for (let i = 0; i < 4000; i++) {
      if (rollBodyPart('Sprain', history, 2030, rng) === 'shoulder') withHistory++;
      if (rollBodyPart('Sprain', [], 2030, rng) === 'shoulder') without++;
    }
    expect(without / 4000).toBeCloseTo(0.15, 1);
    expect(withHistory / 4000).toBeGreaterThan(0.4);
  });

  it('ignores old log entries that have no body part', () => {
    const legacy: InjuryRecord[] = [{ season: 2029, type: 'Sprain', weeks: 2 }];
    expect(() => rollBodyPart('Sprain', legacy, 2030, () => 0)).not.toThrow();
    expect(wearMultiplier({ injuryLog: legacy })).toBe(1);
    expect(injuryOutlook({ injuryLog: legacy, position: 'WR' }, 2030)).toEqual([]);
  });

  it('a knee costs a running back more overall than a quarterback', () => {
    const rb = applyNewInjury(makePlayer('RB'), { type: 'ACL Tear', weeksLeft: 10, part: 'knee' }, 2030, never).player;
    const qb = applyNewInjury(makePlayer('QB'), { type: 'ACL Tear', weeksLeft: 10, part: 'knee' }, 2030, never).player;
    expect(rb.ratings.speed).toBe(82);
    expect(rb.ratings.agility).toBe(82);
    expect(rb.injuryLog).toEqual([{ season: 2030, type: 'ACL Tear', weeks: 10, part: 'knee' }]);
    expect(rb.injury).toEqual({ type: 'ACL Tear', weeksLeft: 10, part: 'knee' });
    expect(rb.ratings.overall).toBe(78);
    expect(qb.ratings.overall).toBe(79);
  });

  it('rolls a body part when none is given, and caps the log', () => {
    let p = makePlayer('WR');
    for (let i = 0; i < INJURY_LOG_MAX + 4; i++) p = applyNewInjury(p, { type: 'Sprain', weeksLeft: 1 }, 2000 + i, never).player;
    expect(p.injuryLog).toHaveLength(INJURY_LOG_MAX);
    expect(p.injury?.part).toBeDefined();
  });

  it('a first minor injury leaves no mark, a repeat on the same part does', () => {
    const sprain = { season: 2030, type: 'Sprain', part: 'ankle' as const, weeks: 2 };
    expect(lastingRatingLoss(sprain, [], 28, never)).toBeNull();
    expect(lastingRatingLoss(sprain, [{ ...sprain, season: 2029 }], 28, never)).toEqual({ agility: 1, speed: 1 });
    // Old enough to no longer count as the same problem.
    expect(lastingRatingLoss(sprain, [{ ...sprain, season: 2020 }], 28, never)).toBeNull();
  });

  it('young players can make a full recovery from a major injury', () => {
    expect(lastingRatingLoss(acl(2030), [], 22, () => 0.1)).toBeNull();
    expect(lastingRatingLoss(acl(2030), [], 22, () => 0.9)).toEqual({ speed: 3, agility: 3 });
  });

  it('major injuries speed up decline, up to a cap', () => {
    expect(wearMultiplier({})).toBe(1);
    expect(wearMultiplier({ injuryLog: [acl(2028)] })).toBeCloseTo(1.1);
    expect(wearMultiplier({ injuryLog: Array.from({ length: 8 }, () => acl(2028)) })).toBeCloseTo(1.35);
  });

  it('wear shows up in the Scout report rating outlook for an aging player', () => {
    const old = { ...makePlayer('RB', 31), id: 'old' };
    const worn = { ...old, injuryLog: [acl(2027), acl(2028), acl(2029)] };
    const mean = (pl: Player) => {
      let sum = 0;
      for (let i = 0; i < 6; i++) sum += projectDevelopment(pl, { runs: 300 }).threeYearOvr;
      return sum / 6;
    };
    expect(mean(worn)).toBeLessThan(mean(old));
  });

  it('adds recurring parts and decline to the medical read', () => {
    const log: InjuryRecord[] = [
      { season: 2028, type: 'Muscle Pull', part: 'hamstring', weeks: 3 },
      { season: 2029, type: 'Muscle Pull', part: 'hamstring', weeks: 4 },
      acl(2029),
    ];
    const read = medicalRead({ id: 'x', injury: null, injuryLog: log, position: 'WR' }, 2030);
    expect(read.history).toContain('worst: ACL tear, 2029');
    expect(read.outlook?.join(' ')).toContain('Recurring hamstring trouble: another one will cost him speed');
    expect(read.outlook?.join(' ')).toContain('10% faster');
    expect(read.grade).not.toBe('clean');
    expect(medicalRead({ id: 'x', injury: null, injuryLog: [], position: 'WR' }, 2030).outlook).toBeUndefined();
  });

  it('never calls a sturdy player simply durable when he has injury history', () => {
    const id = Array.from({ length: 200 }, (_, i) => `s${i}`).find(x => durabilityTier({ id: x }) === 'sturdy')!;
    const read = (injuryLog: InjuryRecord[]) => medicalRead({ id, injury: null, injuryLog, position: 'WR' }, 2030).label;
    expect(read([])).toBe('Durable');
    expect(read([acl(2029)])).toBe('Durable, but has injury history');
  });

  it('labels injuries by body part', () => {
    expect(injuryLabel('Sprain', 'ankle')).toBe('Ankle sprain');
    expect(injuryLabel('Fracture', 'shoulder')).toBe('Collarbone fracture');
    expect(injuryLabel('ACL Tear', 'knee')).toBe('ACL tear');
    expect(injuryLabel('Sprain')).toBe('Sprain');
  });
});
