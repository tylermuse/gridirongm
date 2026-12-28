import { describe, it, expect } from 'vitest';
import { durabilityTier, durabilityInjuryMult, DURABILITY_TIERS, medicalRead, withInjuryLogged, INJURY_LOG_MAX } from '@/lib/engine/durability';
import { projectDevelopment } from '@/lib/engine/devOutlook';
import type { Player } from '@/types';

function makePlayer(over: Partial<Player> = {}): Player {
  const ratings = {
    overall: 80, speed: 80, strength: 75, agility: 80, awareness: 75, stamina: 80,
    throwing: 40, catching: 70, carrying: 80, blocking: 50,
    tackling: 40, coverage: 40, passRush: 40, kicking: 30,
  };
  return {
    id: 'p-1', firstName: 'Test', lastName: 'Player', position: 'RB', age: 25, experience: 4,
    potential: 82, ratings, teamId: null, injury: null, onIR: false, mood: 70, retired: false,
    ...over,
  } as unknown as Player;
}

describe('durability trait', () => {
  it('is stable for a player and league-neutral on average', () => {
    expect(durabilityTier({ id: 'abc' })).toBe(durabilityTier({ id: 'abc' }));
    const n = 20000;
    let sum = 0;
    const counts: Record<string, number> = {};
    for (let i = 0; i < n; i++) {
      const p = { id: `player-${i}-${(i * 7919) % 104729}` };
      sum += durabilityInjuryMult(p);
      const t = durabilityTier(p);
      counts[t] = (counts[t] ?? 0) + 1;
    }
    // Mean multiplier ~1.0 keeps the league injury rate where it was.
    expect(sum / n).toBeGreaterThan(0.97);
    expect(sum / n).toBeLessThan(1.04);
    for (const t of DURABILITY_TIERS) {
      expect(Math.abs(counts[t.tier] / n - t.share)).toBeLessThan(0.02);
    }
  });

  it('puts an "Injury history" draft label in a bad tier', () => {
    for (let i = 0; i < 200; i++) {
      const tier = durabilityTier({ id: `rook-${i}`, scoutingLabel: 'Injury history' });
      expect(['nagging', 'fragile']).toContain(tier);
    }
  });
});

describe('medical read', () => {
  const idWithTier = (tier: string) => {
    for (let i = 0; i < 5000; i++) if (durabilityTier({ id: `m-${i}` }) === tier) return `m-${i}`;
    throw new Error('no id');
  };

  it('grades by tier and reports the last two seasons of the log', () => {
    const fragile = medicalRead({ id: idWithTier('fragile'), injury: null, injuryLog: [] }, 2030);
    expect(fragile.grade).toBe('red_flag');
    expect(fragile.riskDetail).toContain('80% more');
    expect(fragile.history).toContain('No injuries on record');

    const iron = medicalRead({
      id: idWithTier('iron'), injury: null,
      injuryLog: [
        { season: 2026, type: 'Sprain', weeks: 2 },       // too old, ignored
        { season: 2029, type: 'ACL Tear', weeks: 10 },
        { season: 2030, type: 'Sprain', weeks: 1 },
      ],
    }, 2030);
    expect(iron.riskDetail).toContain('40% less');
    expect(iron.history).toContain('2 injuries and 11 weeks missed');
    expect(iron.history).toContain('ACL Tear, 2029');
    // A sturdy body with a bad recent run is a minor note, not a flag.
    expect(iron.grade).toBe('minor');
  });

  it('caps the injury log', () => {
    let p: Pick<Player, 'injuryLog'> = {};
    for (let i = 0; i < INJURY_LOG_MAX + 5; i++) p = withInjuryLogged(p, { type: 'Sprain', weeksLeft: 1 }, 2000 + i);
    expect(p.injuryLog).toHaveLength(INJURY_LOG_MAX);
    expect(p.injuryLog![p.injuryLog!.length - 1].season).toBe(2000 + INJURY_LOG_MAX + 4);
  });
});

describe('rating outlook', () => {
  it('projects growth for a young player below his potential', () => {
    const o = projectDevelopment(makePlayer({ age: 22, experience: 1, potential: 88, ratings: { ...makePlayer().ratings, overall: 72 } }));
    expect(o.trend).toBe('rising');
    expect(o.low).toBeGreaterThanOrEqual(0);
    expect(o.high).toBeGreaterThan(o.low);
    expect(o.threeYearOvr).toBeGreaterThan(72);
    expect(o.retireRisk).toBe(0);
  });

  it('projects a cliff and retirement risk for an old running back', () => {
    const o = projectDevelopment(makePlayer({ age: 31, experience: 10, potential: 80 }));
    expect(o.trend).toBe('cliff');
    expect(o.high).toBeLessThanOrEqual(0);
    expect(o.threeYearOvr).toBeLessThan(80);
    expect(o.retireRisk).toBeGreaterThan(0.3);
  });

  it('calls a prime-age quarterback steady and does not mutate him', () => {
    const p = makePlayer({ position: 'QB', age: 27, potential: 80 });
    const before = JSON.stringify(p);
    const o = projectDevelopment(p);
    expect(o.trend).toBe('steady');
    expect(Math.abs(o.nextOvr - 80)).toBeLessThanOrEqual(2);
    expect(JSON.stringify(p)).toBe(before);
  });
});
