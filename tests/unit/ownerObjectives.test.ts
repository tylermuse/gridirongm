import { describe, expect, it } from 'vitest';
import { generateSeasonObjectives } from '@/lib/engine/objectives';
import type { Player, Team } from '@/types';

/** A league where ratings have drifted up: every team's starters clear the old fixed cutoffs. */
function league(teamCount: number, topOvr: number, step: number): { teams: Team[]; players: Player[] } {
  const teams: Team[] = [];
  const players: Player[] = [];
  for (let t = 0; t < teamCount; t++) {
    const id = `t${t}`;
    teams.push({ id, totalPayroll: 0, salaryCap: 1, ownerPersonality: 'balanced' } as unknown as Team);
    for (let i = 0; i < 30; i++) {
      players.push({
        id: `${id}-p${i}`, teamId: id, retired: false, age: 24, potential: 75,
        ratings: { overall: topOvr - t * step },
      } as unknown as Player);
    }
  }
  return { teams, players };
}

const wins = (objs: ReturnType<typeof generateSeasonObjectives>) => objs.find(o => o.type === 'wins')!.target as number;

describe('owner objectives scale to the league', () => {
  // 32 teams from 86 down to 70.5: all of them "contenders" by the old absolute cutoffs.
  const { teams, players } = league(32, 86, 0.5);

  it('asks the worst roster for development, not a deep playoff run', () => {
    for (let i = 0; i < 40; i++) {
      const objs = generateSeasonObjectives(teams[31], players, 2050);
      expect(wins(objs)).toBeLessThanOrEqual(6);
      expect(objs.some(o => o.type === 'development')).toBe(true);
      expect(objs.some(o => o.type === 'championship' || o.target === 'conference')).toBe(false);
    }
  });

  it('asks a mid-table roster (17th) to make the playoffs with 8 wins or fewer', () => {
    for (let i = 0; i < 40; i++) {
      const objs = generateSeasonObjectives(teams[16], players, 2050);
      expect(wins(objs)).toBeLessThanOrEqual(8);
      expect(objs.some(o => o.type === 'playoffs' && o.target === 'wildcard')).toBe(true);
    }
  });

  it('still gives a top-5 roster title-level goals', () => {
    for (let i = 0; i < 40; i++) {
      const objs = generateSeasonObjectives(teams[2], players, 2050);
      expect(wins(objs)).toBeGreaterThanOrEqual(10);
      expect(objs.some(o => o.type === 'championship')).toBe(true);
    }
  });

  it('keeps last season\'s finalist at title expectations whatever the roster rank', () => {
    const objs = generateSeasonObjectives(teams[31], players, 2050, 'runnerup');
    expect(wins(objs)).toBeGreaterThanOrEqual(10);
    expect(objs.some(o => o.type === 'championship')).toBe(true);
  });

  it('shifts the win target by one for owner personality', () => {
    const winNow = { ...teams[31], ownerPersonality: 'win-now' } as Team;
    for (let i = 0; i < 40; i++) expect(wins(generateSeasonObjectives(winNow, players, 2050))).toBeLessThanOrEqual(7);
  });

  it('falls back to the fixed rating cutoffs when the league is not available', () => {
    const own = players.filter(p => p.teamId === 't31'); // 70.5 OVR alone → old "playoff" band
    const objs = generateSeasonObjectives(teams[31], own, 2050);
    expect(objs.some(o => o.type === 'playoffs' && o.target === 'wildcard')).toBe(true);
  });
});
