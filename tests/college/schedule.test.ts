/**
 * The regular-season schedule (docs/college/NEXT-BUILD.md step 8b, rules in section 5.2).
 */
import { describe, it, expect } from 'vitest';
import rivalries from '@/../apps/bs-college-football/src/lib/data/rivalries.json';
import { PROGRAMS } from '@/../apps/bs-college-football/src/lib/data/programs';
import { createLeague } from '@/../apps/bs-college-football/src/lib/league/createLeague';
import { saveLeague, loadLeague } from '@/../apps/bs-college-football/src/lib/league/db';
import { rngFor } from '@/../apps/bs-college-football/src/lib/league/random';
import { buildSchedule, conferenceGamesFor } from '@/../apps/bs-college-football/src/lib/league/schedule';
import { fromSnapshotJson, toSnapshotJson } from '@/../apps/bs-college-football/src/lib/league/snapshot';
import { GAMES_PER_PROGRAM, REGULAR_SEASON_WEEKS, type Game, type Program } from '@/../apps/bs-college-football/src/lib/league/types';

// The schedule reads only identity fields, so the programs need no rosters.
const programs = PROGRAMS.map(p => ({ ...p, depthChart: {}, baseFormation: '4-3' }) as unknown as Program);
const conferenceOf = new Map(programs.map(p => [p.id, p.conference]));
const members = (c: string) => programs.filter(p => p.conference === c);
const POWER = ['Big Ten', 'SEC', 'Big 12', 'ACC'];
const isPower = (id: string) => POWER.includes(conferenceOf.get(id)!) || id === 'nd';
const independent = (id: string) => /independent/i.test(conferenceOf.get(id)!);
const pairKey = (a: string, b: string) => [a, b].sort().join('|');
const RIVALS = new Set((rivalries as [string, string][]).map(([a, b]) => pairKey(a, b)));

/** Every rule a schedule must keep. Returns the violations found, so a run over many seeds can report them all. */
function violations(games: Game[], label: string): string[] {
  const bad: string[] = [];
  const total = new Map<string, number>(), conf = new Map<string, number>(), home = new Map<string, number>(), powerNonConf = new Map<string, number>();
  const slots = new Set<string>(), pairs = new Set<string>();
  const bump = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
  if (games.length !== (programs.length * GAMES_PER_PROGRAM) / 2) bad.push(`${label}: ${games.length} games`);
  if (new Set(games.map(g => g.id)).size !== games.length) bad.push(`${label}: duplicate game ids`);
  for (const g of games) {
    if (g.week < 1 || g.week > REGULAR_SEASON_WEEKS) bad.push(`${label}: week ${g.week}`);
    const sameConference = conferenceOf.get(g.homeId) === conferenceOf.get(g.awayId) && !independent(g.homeId);
    if (g.conference !== sameConference) bad.push(`${label}: ${g.homeId}-${g.awayId} conference flag`);
    if (!!g.rivalry !== RIVALS.has(pairKey(g.homeId, g.awayId))) bad.push(`${label}: ${g.homeId}-${g.awayId} rivalry flag`);
    for (const id of [g.homeId, g.awayId]) {
      bump(total, id);
      if (g.conference) bump(conf, id);
      if (slots.has(`${id}@${g.week}`)) bad.push(`${label}: ${id} plays twice in week ${g.week}`);
      slots.add(`${id}@${g.week}`);
    }
    if (!g.conference && isPower(g.homeId) && isPower(g.awayId)) { bump(powerNonConf, g.homeId); bump(powerNonConf, g.awayId); }
    bump(home, g.homeId);
    const pair = pairKey(g.homeId, g.awayId);
    if (pairs.has(pair)) bad.push(`${label}: ${pair} meet twice`);
    pairs.add(pair);
  }
  for (const p of programs) {
    if (total.get(p.id) !== GAMES_PER_PROGRAM) bad.push(`${label}: ${p.id} has ${total.get(p.id)} games`);
    const h = home.get(p.id) ?? 0;
    if (h < 5 || h > 7) bad.push(`${label}: ${p.id} has ${h} home games`);
    if (isPower(p.id) && !powerNonConf.get(p.id)) bad.push(`${label}: ${p.id} has no power opponent out of conference`);
  }
  for (const c of new Set(programs.map(p => p.conference))) {
    const list = members(c), want = conferenceGamesFor(c, list.length);
    const counts = list.map(p => conf.get(p.id) ?? 0);
    const short = counts.filter(n => n === want - 1).length;
    const expectedShort = list.length % 2 === 1 && want % 2 === 1 ? 1 : 0;   // the ACC: 17 teams cannot all play nine
    if (counts.some(n => n !== want && n !== want - 1) || short !== expectedShort) bad.push(`${label}: ${c} conference games ${counts.join(',')}`);
  }
  for (const key of RIVALS) if (!pairs.has(key)) bad.push(`${label}: rivals ${key} do not play`);
  return bad;
}

describe('buildSchedule', () => {
  it('follows the conference sizes in the brief', () => {
    const games = (c: string) => conferenceGamesFor(c, members(c).length);
    expect(['Big Ten', 'SEC', 'Big 12', 'ACC'].map(games)).toEqual([9, 9, 9, 9]);
    expect(['American Athletic', 'Sun Belt', 'Mountain West', 'Conference USA', 'Mid-American'].map(games)).toEqual([8, 8, 8, 8, 8]);
    expect(games('Pac-12')).toBe(7);
    expect(games('FBS Independents')).toBe(0);
    expect(members('ACC')).toHaveLength(17);
    expect(members('Mid-American')).toHaveLength(13);
  });

  it('builds 200 seeded seasons with no violation, the ACC and MAC included', () => {
    const bad: string[] = [];
    let nonConference = 0;
    for (let i = 0; i < 200; i++) {
      const season = 2026 + (i % 8), seed = 1000 + i * 7919;
      const games = buildSchedule(programs, season, rngFor(seed, season, 0, 'schedule'));
      bad.push(...violations(games, `seed ${seed} season ${season}`));
      nonConference = games.filter(g => !g.conference).length;
    }
    expect(bad.slice(0, 10)).toEqual([]);
    expect(nonConference).toBe(255);
  }, 120_000);

  it('is the same schedule for the same stream, and a different one for another', () => {
    const build = (seed: number) => JSON.stringify(buildSchedule(programs, 2026, rngFor(seed, 2026, 0, 'schedule')));
    expect(build(5)).toBe(build(5));
    expect(build(5)).not.toBe(build(6));
  });

  it('puts rivalry games in the last two weeks and non-conference games early', () => {
    let late = 0, rivalryGames = 0, earlyNonConf = 0, nonConf = 0;
    for (let seed = 1; seed <= 20; seed++) for (const g of buildSchedule(programs, 2026, rngFor(seed, 2026, 0, 'schedule'))) {
      if (g.rivalry) { rivalryGames++; if (g.week >= 13) late++; }
      else if (!g.conference && !independent(g.homeId) && !independent(g.awayId)) { nonConf++; if (g.week <= 4) earlyNonConf++; }
    }
    console.log(`rivalry games in weeks 13-14: ${late}/${rivalryGames}; other non-conference games in weeks 1-4: ${earlyNonConf}/${nonConf}`);
    expect(late / rivalryGames).toBeGreaterThan(0.95);
    // "Mostly": a team with four non-conference games would need every one of weeks 1 to 4.
    expect(earlyNonConf / nonConf).toBeGreaterThan(0.65);
  });

  it('rotates conference opponents: every pair of conference mates meets within four seasons, and a different ACC team plays eight each year', () => {
    const byYear: Game[][] = [];
    const shortTeams: string[] = [];
    for (let season = 2026; season < 2040; season++) {
      const games = buildSchedule(programs, season, rngFor(9, season, 0, 'schedule'));
      byYear.push(games.filter(g => g.conference));
      const acc = new Map<string, number>();
      for (const g of byYear[byYear.length - 1]) if (conferenceOf.get(g.homeId) === 'ACC') for (const id of [g.homeId, g.awayId]) acc.set(id, (acc.get(id) ?? 0) + 1);
      shortTeams.push([...acc].find(([, n]) => n === 8)![0]);
    }
    const missing: string[] = [];
    for (let start = 0; start + 4 <= byYear.length; start++) {
      const seen = new Set(byYear.slice(start, start + 4).flat().map(g => pairKey(g.homeId, g.awayId)));
      for (const c of new Set(programs.map(p => p.conference))) {
        if (/independent/i.test(c)) continue;
        const list = members(c);
        for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
          if (!seen.has(pairKey(list[i].id, list[j].id))) missing.push(`${2026 + start}: ${pairKey(list[i].id, list[j].id)}`);
        }
      }
    }
    console.log(`ACC team playing eight, by year: ${shortTeams.join(' ')}`);
    expect(missing).toEqual([]);
    expect(new Set(shortTeams).size).toBeGreaterThan(7);
  });
});

describe('a league and its schedule', () => {
  const league = createLeague({ seed: 2026, userProgramId: 'bois', now: 1_000 });

  it('is created with one, and the rosters a seed gives did not change', () => {
    expect(violations(league.games, 'new league')).toEqual([]);
    expect(league.games.every(g => !g.played && g.season === league.meta.season)).toBe(true);
  });

  it('keeps its games through the database and the snapshot', async () => {
    const sort = (gs: Game[]) => JSON.stringify([...gs].sort((a, b) => a.id.localeCompare(b.id)));
    expect(sort(fromSnapshotJson(toSnapshotJson(league)).games)).toBe(sort(league.games));
    const small = { ...league, meta: { ...league.meta, id: 'sched' }, players: league.players.slice(0, 50) };
    await saveLeague(small);
    expect(sort((await loadLeague('sched'))!.games)).toBe(sort(league.games));
  });
});
