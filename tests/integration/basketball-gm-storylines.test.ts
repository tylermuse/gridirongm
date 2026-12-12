/**
 * BS Hoops GM storylines: the Spotlight talks about the GM's moves and how
 * they turned out, from this save's own history.
 *
 * Scenario (the offseason after 2026-27): the user drafted a guard 3rd
 * overall in 2025; that year they went 25-57 and missed the playoffs. In
 * year two he took them to the Finals. They paid a free agent big money last
 * summer and he didn't earn it, and their best player's contract is up.
 */

import { describe, it, expect } from 'vitest';
import { createNewBasketballLeague } from '@/../apps/bs-basketball/src/lib/league/createLeague';
import { buildGmStorylines } from '@/../apps/bs-basketball/src/lib/show/gmStorylines';
import { buildSpotlight } from '@/../apps/bs-basketball/src/lib/show/spotlight';
import { boothFetchOptions } from '@/../apps/bs-basketball/src/lib/show/booth';
import { buildSpotlightTeamData } from '@/../apps/bs-basketball/src/lib/ai/aiSpotlight';
import { basketballSalaryCap, type BasketballPlayer, type BasketballTeam } from '@bs/sport-basketball';
import type { BasketballLeagueState } from '@/../apps/bs-basketball/src/lib/persistence/db';

function scenario(): { league: BasketballLeagueState; rookie: BasketballPlayer; signing: BasketballPlayer; star: BasketballPlayer } {
  const base = createNewBasketballLeague({ rngSeed: 'gm-storylines' });
  const season = base.currentSeason;
  const uid = base.teams[0].id;
  const team = base.teams[0] as BasketballTeam;
  const players = { ...(base.players as Record<string, BasketballPlayer>) };
  const ids = team.playerIds.map(String);
  const cap = basketballSalaryCap(season);
  const years = (from: number, to: number, salary: number) =>
    Array.from({ length: to - from + 1 }, (_, i) => ({ season: from + i, baseSalary: salary, proratedBonus: 0, guaranteed: true }));
  const set = (id: string, patch: (p: BasketballPlayer) => BasketballPlayer) => { players[id] = patch(players[id]); return players[id]; };

  const rookie = set(ids[0], p => ({
    ...p, lastName: 'Rook', age: 21,
    sportData: { ...p.sportData, acquiredVia: 'draft', acquiredSeason: season - 1, draftYear: season - 1, draftPick: 3, draftRound: 1,
      seasonLog: [{ season: season - 1, age: 20, overall: 52, gamesPlayed: 74, ppg: 14.2, rpg: 3.1, apg: 4.4 }] },
  }));
  const signing = set(ids[1], p => ({
    ...p, lastName: 'Pricey', age: 31, ratings: { ...p.ratings, overall: 45 },
    contract: { ...(p.contract ?? { signedSeason: season - 1, guaranteedAtSigning: 0, modifications: [], sportData: null }), years: years(season - 1, season + 2, cap * 0.25) },
    sportData: { ...p.sportData, acquiredVia: 'free-agency', acquiredSeason: season - 1 },
  }));
  const star = set(ids[2], p => ({
    ...p, lastName: 'Walker', age: 27, ratings: { ...p.ratings, overall: 70 },
    contract: { ...(p.contract ?? { signedSeason: season - 3, guaranteedAtSigning: 0, modifications: [], sportData: null }), years: years(season - 3, season, cap * 0.2) },
    sportData: { ...p.sportData, acquiredVia: 'initial', starTier: 'star', birdRights: 'full', isTwoWay: false },
  }));

  const lines = [
    { id: rookie.id, name: 'Rook', teamId: uid, pos: 'PG', age: 21, gp: 80, pts: 80 * 24.5, reb: 80 * 4, ast: 80 * 7.2, stl: 0, blk: 0, tpm: 0 },
    { id: signing.id, name: 'Pricey', teamId: uid, pos: 'C', age: 31, gp: 75, pts: 75 * 6.1, reb: 75 * 5, ast: 75, stl: 0, blk: 0, tpm: 0 },
  ];
  const league: BasketballLeagueState = {
    ...base,
    userTeamId: uid,
    currentPhase: 'offseason',
    players,
    teams: base.teams.map(t => (t.id === uid ? { ...t, record: { ...t.record, wins: 55, losses: 27 } } : t)),
    seasonHistory: {
      [season - 2]: { season: season - 2, champion: null, runnerUp: null, finalsMvp: null, mvp: null, scoringLeader: null, teamRecords: [{ teamId: uid, wins: 30, losses: 52, pointsFor: 0, pointsAgainst: 0 }], playoffRound: {} },
      [season - 1]: { season: season - 1, champion: null, runnerUp: null, finalsMvp: null, mvp: null, scoringLeader: null, teamRecords: [{ teamId: uid, wins: 25, losses: 57, pointsFor: 0, pointsAgainst: 0 }], playoffRound: {} },
      [season]: { season, champion: 'X', runnerUp: uid, finalsMvp: null, mvp: null, scoringLeader: null, teamRecords: [{ teamId: uid, wins: 55, losses: 27, pointsFor: 0, pointsAgainst: 0 }], playoffRound: { [uid]: 4 }, playerLines: lines },
    },
  } as unknown as BasketballLeagueState;
  return { league, rookie, signing, star };
}

describe('BS Hoops GM storylines', () => {
  const { league, star } = scenario();
  const season = league.currentSeason;
  const lines = buildGmStorylines(league);
  const byKind = (k: string) => lines.find(l => l.kind === k);

  it("tells the pick's arc: 3rd overall, 25-57 as a rookie, the Finals in year two", () => {
    const text = byKind('draft')!.facts.join(' ');
    expect(text).toContain('second season');
    expect(text).toContain(`3rd overall in ${season - 1}`);
    expect(text).toContain('As a rookie');
    expect(text).toContain('went 25-57 and missed the playoffs');
    expect(text).toContain('Now, in year 2, they have reached the Finals');
  });

  it('calls it the deepest run on record and the end of a drought', () => {
    const text = byKind('franchise')!.facts.join(' ');
    expect(text).toContain('first time in the 3 seasons on record in this league that they have reached the Finals');
    expect(text).toContain('missed the playoffs 2 straight years');
  });

  it('flags the overpaid signing', () => {
    const fa = byKind('freeAgency')!;
    expect(fa.headline).toBe('Is Pricey Worth It?');
    expect(fa.facts.join(' ')).toContain('more seasons after this one');
  });

  it('looks ahead to the payroll: the star up for a deal, Bird rights, the tax', () => {
    const text = byKind('cap')!.facts.join(' ');
    expect(text).toContain('luxury tax line');
    expect(text).toContain(`${star.firstName} Walker (70 OVR`);
    expect(text).toMatch(/Bird rights|under the cap/);
    expect(text).toContain('Pricey');
  });

  it('puts the storylines up front in the Spotlight and in the Booth grounding', () => {
    const stories = buildSpotlight(league)!.stories;
    const first = stories.findIndex(s => s.category === 'Front Office');
    expect(first).toBeGreaterThanOrEqual(0);
    expect(first).toBeLessThanOrEqual(1);
    expect(stories[first].exchanges[0].voice).toBe('analyst');
    const teamData = buildSpotlightTeamData(boothFetchOptions(league)!) as { gmStorylines?: unknown[] };
    expect(teamData.gmStorylines?.length).toBeGreaterThan(0);
  });

  it('never invents history: a new league has no franchise arc', () => {
    const fresh = createNewBasketballLeague({ rngSeed: 'gm-storylines-fresh' });
    const l = buildGmStorylines({ ...fresh, userTeamId: fresh.teams[0].id });
    expect(l.find(x => x.kind === 'franchise')).toBeUndefined();
    for (const s of l) for (const f of s.facts) expect(f).not.toMatch(/undefined|NaN/);
  });
});
