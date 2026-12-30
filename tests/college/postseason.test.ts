/**
 * Rankings, the playoff and awards (docs/college/NEXT-BUILD.md step 9).
 */
import { describe, it, expect, beforeAll } from 'vitest';
import rosterJson from '@/../apps/bs-college-football/src/lib/data/roster.json';
import { FINALIST, FIRST_TEAM, PLAYER_OF_THE_YEAR, SECOND_TEAM } from '@/../apps/bs-college-football/src/lib/league/awards';
import { createLeague, starterOvr, type RosterFile } from '@/../apps/bs-college-football/src/lib/league/createLeague';
import { applyPatch } from '@/../apps/bs-college-football/src/lib/league/patch';
import { PLAYOFF_FORMATS, advancePostseason, bracketOrder, formatFor, nextPostseasonLabel, selectField } from '@/../apps/bs-college-football/src/lib/league/postseason';
import { createRng, gaussian } from '@/../apps/bs-college-football/src/lib/league/random';
import { rankPrograms } from '@/../apps/bs-college-football/src/lib/league/rankings';
import { simWeek } from '@/../apps/bs-college-football/src/lib/league/simWeek';
import { fromSnapshotJson, toSnapshotJson } from '@/../apps/bs-college-football/src/lib/league/snapshot';
import type { Game, LeagueState, PlayoffFormatId } from '@/../apps/bs-college-football/src/lib/league/types';

const POWER = ['Big Ten', 'SEC', 'Big 12', 'ACC'];

/** A finished regular season without simulating it: results drawn from each program's strength. Fast enough to make hundreds. */
function fakeRegularSeason(league: LeagueState, strength: Map<string, number>, seed: number, format: PlayoffFormatId): LeagueState {
  const rng = createRng(seed);
  const standings = new Map(league.standings.map(s => [s.programId, { ...s }]));
  const games = league.games.map((g): Game => {
    const margin = (strength.get(g.homeId)! - strength.get(g.awayId)!) * 1.7 + 2.5 + gaussian(rng, 0, 13);
    const total = Math.max(20, Math.round(gaussian(rng, 54, 12)));
    const away = Math.max(0, Math.round((total - margin) / 2));
    let home = Math.max(0, Math.round((total + margin) / 2));
    if (home === away) home += 3;
    for (const [id, scored, allowed] of [[g.homeId, home, away], [g.awayId, away, home]] as const) {
      const s = standings.get(id)!;
      const won = scored > allowed;
      s.wins += won ? 1 : 0; s.losses += won ? 0 : 1;
      if (g.conference) { s.conferenceWins += won ? 1 : 0; s.conferenceLosses += won ? 0 : 1; }
      s.pointsFor += scored; s.pointsAgainst += allowed;
    }
    return { ...g, played: true, homeScore: home, awayScore: away };
  });
  return { ...league, games, standings: [...standings.values()], meta: { ...league.meta, seed, week: 14, phase: 'postseason', playoffFormat: format } };
}

function runPostseason(start: LeagueState): { end: LeagueState; stages: Game[][]; labels: string[] } {
  let state = start;
  const stages: Game[][] = [], labels: string[] = [];
  for (let guard = 0; guard < 10; guard++) {
    const step = advancePostseason(state);
    if (!step) break;
    stages.push(step.patch.games ?? []); labels.push(step.label);
    state = applyPatch(state, step.patch);
  }
  return { end: state, stages, labels };
}

let base: LeagueState;
let strength: Map<string, number>;
beforeAll(() => {
  base = createLeague({ seed: 99, userProgramId: 'bois', now: 1_000 });
  const byId = new Map(base.players.map(p => [p.id, p]));
  strength = new Map(base.programs.map(p => [p.id, starterOvr(p, byId)]));
});

describe('playoff formats', () => {
  it('follow real life by season, unless the league says otherwise', () => {
    expect(formatFor({ ...base.meta, season: 2026 }).id).toBe('cfp12');
    expect(formatFor({ ...base.meta, season: 2027 }).id).toBe('cfp24');
    expect(formatFor({ ...base.meta, season: 2031, playoffFormat: 'cfp12' }).id).toBe('cfp12');
    expect(bracketOrder(16).slice(0, 8)).toEqual([1, 16, 8, 9, 4, 13, 5, 12]);
    expect(PLAYOFF_FORMATS.cfp12.roundNames).toHaveLength(4);
    expect(PLAYOFF_FORMATS.cfp24.roundNames).toHaveLength(5);
  });

  it('never leave an unbeaten power-conference team out, and put a low-ranked champion at the bottom', () => {
    const season = fakeRegularSeason(base, strength, 5, 'cfp12');
    const unbeaten = base.programs.find(p => p.conference === 'SEC')!.id;
    const standings = season.standings.map(s => (s.programId === unbeaten ? { ...s, wins: 12, losses: 0 } : s.losses === 0 ? { ...s, losses: 1 } : s));
    const ranking = [...base.programs.map(p => p.id).filter(id => id !== unbeaten)];
    ranking.splice(60, 0, unbeaten);
    const lowChampion = ranking[80];
    const champions = { 'Big Ten': ranking[0], SEC: ranking[1], 'Big 12': lowChampion, ACC: ranking[3] };
    const { seeds } = selectField({ ...season, standings }, PLAYOFF_FORMATS.cfp12, ranking, champions);
    expect(seeds).toHaveLength(12);
    expect(seeds).toContain(unbeaten);
    expect(seeds[seeds.length - 1]).toBe(lowChampion);
    expect(seeds.indexOf(unbeaten)).toBe(seeds.length - 2);
  });
});

describe('200 seeded postseasons', () => {
  it('each produce one champion, with no ties, nobody in two games in a round, and the right automatic bids', () => {
    const bad: string[] = [];
    const championSet = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const formatId: PlayoffFormatId = i % 2 ? 'cfp24' : 'cfp12';
      const format = PLAYOFF_FORMATS[formatId];
      const tag = `seed ${i} ${formatId}`;
      const start = fakeRegularSeason(base, strength, 1000 + i, formatId);
      const { end, stages, labels } = runPostseason(start);
      const ps = end.meta.postseason!;
      const conferenceOf = new Map(end.programs.map(p => [p.id, p.conference]));

      if (!ps.championId || end.meta.phase !== 'offseason') bad.push(`${tag}: no champion`);
      if (advancePostseason(end) !== null || nextPostseasonLabel(end.meta) !== null) bad.push(`${tag}: postseason did not stop`);
      if (labels.join('|') !== ['Conference championships', ...format.roundNames].join('|')) bad.push(`${tag}: stages ${labels.join('|')}`);
      championSet.add(ps.championId!);

      const post = stages.flat();
      for (const g of post) if (!g.played || g.homeScore === g.awayScore) bad.push(`${tag}: ${g.label} tied or unplayed`);
      stages.forEach((games, s) => {
        const seen = new Set<string>();
        for (const g of games) for (const id of [g.homeId, g.awayId]) { if (seen.has(id)) bad.push(`${tag}: ${id} plays twice in stage ${s}`); seen.add(id); }
      });
      if (new Set(post.map(g => g.id)).size !== post.length) bad.push(`${tag}: duplicate game ids`);

      // Title games and champions.
      const titles = stages[0];
      const expectedTitles = formatId === 'cfp12' ? 10 : 6;
      if (titles.length !== expectedTitles || titles.some(g => g.kind !== 'title' || !g.neutral)) bad.push(`${tag}: ${titles.length} title games`);
      if (Object.keys(ps.champions).length !== 10) bad.push(`${tag}: ${Object.keys(ps.champions).length} champions`);
      for (const [conference, id] of Object.entries(ps.champions)) if (conferenceOf.get(id) !== conference) bad.push(`${tag}: ${id} champion of ${conference}`);

      // The field.
      if (ps.seeds.length !== format.field || new Set(ps.seeds).size !== format.field) bad.push(`${tag}: field of ${ps.seeds.length}`);
      for (const c of POWER) if (!ps.seeds.includes(ps.champions[c])) bad.push(`${tag}: ${c} champion left out`);
      const six = (id: string) => !POWER.includes(conferenceOf.get(id)!) && !/independent/i.test(conferenceOf.get(id)!);
      const sixChampions = new Set(Object.entries(ps.champions).filter(([c]) => !POWER.includes(c)).map(([, id]) => id));
      const sixBid = ps.ranking.find(id => six(id) && (formatId === 'cfp24' || sixChampions.has(id)))!;
      if (!ps.seeds.includes(sixBid)) bad.push(`${tag}: Group of 6 bid ${sixBid} left out`);
      if (formatId === 'cfp12' && ps.ranking.indexOf('nd') < 12 && !ps.seeds.includes('nd')) bad.push(`${tag}: Notre Dame ranked ${ps.ranking.indexOf('nd') + 1} and left out`);
      for (const s of start.standings) if (s.losses === 0 && POWER.includes(conferenceOf.get(s.programId)!) && !ps.seeds.includes(s.programId)) bad.push(`${tag}: unbeaten ${s.programId} left out`);
      const ranks = ps.seeds.map(id => ps.ranking.indexOf(id));
      if (ranks.some((r, k) => k > 0 && r < ranks[k - 1])) bad.push(`${tag}: seeds out of ranking order`);

      // The bracket.
      const playoff = post.filter(g => g.kind === 'playoff');
      if (playoff.length !== format.field - 1) bad.push(`${tag}: ${playoff.length} playoff games`);
      const firstRound = playoff.filter(g => g.round === 1);
      const byeSeeds = ps.seeds.slice(0, format.byes);
      if (firstRound.some(g => byeSeeds.includes(g.homeId) || byeSeeds.includes(g.awayId))) bad.push(`${tag}: a bye team played round 1`);
      if (firstRound.some(g => g.homeSeed! + g.awaySeed! !== (formatId === 'cfp12' ? 17 : 33))) bad.push(`${tag}: round 1 pairings`);
      for (const g of playoff) {
        if (g.neutral === format.homeRounds.includes(g.round!)) bad.push(`${tag}: round ${g.round} site`);
        if (g.homeSeed! > g.awaySeed!) bad.push(`${tag}: lower seed hosting`);
      }
      const final = playoff.find(g => g.round === format.roundNames.length)!;
      if ((final.homeScore > final.awayScore ? final.homeId : final.awayId) !== ps.championId) bad.push(`${tag}: champion is not the final's winner`);
      // Every loser is out: nobody plays after losing.
      const lost = new Set<string>();
      for (const g of [...playoff].sort((a, b) => a.round! - b.round!)) {
        if (lost.has(g.homeId) || lost.has(g.awayId)) bad.push(`${tag}: an eliminated team played on`);
        lost.add(g.homeScore > g.awayScore ? g.awayId : g.homeId);
      }

      // Bowls: six-win teams outside the bracket, each at most once.
      const bowls = post.filter(g => g.kind === 'bowl');
      const wins = new Map(start.standings.map(s => [s.programId, s.wins]));
      for (const g of bowls) for (const id of [g.homeId, g.awayId]) if (wins.get(id)! < 6 || ps.seeds.includes(id)) bad.push(`${tag}: ${id} in a bowl`);

      // Standings are the regular season's.
      if (JSON.stringify(end.standings) !== JSON.stringify(start.standings)) bad.push(`${tag}: standings changed`);

      // Awards.
      const awards = ps.awards ?? [];
      const count = (a: string) => awards.filter(x => x.award === a).length;
      if (count(PLAYER_OF_THE_YEAR) !== 1 || count(FINALIST) !== 4 || count(FIRST_TEAM) !== 25 || count(SECOND_TEAM) !== 25) bad.push(`${tag}: awards ${count(PLAYER_OF_THE_YEAR)}/${count(FINALIST)}/${count(FIRST_TEAM)}/${count(SECOND_TEAM)}`);
    }
    console.log(`200 postseasons: ${championSet.size} different champions`);
    expect(bad.slice(0, 12)).toEqual([]);
  }, 300_000);
});

describe('a real season through to a champion', () => {
  let end: LeagueState;
  let regular: LeagueState;
  beforeAll(() => {
    let state = createLeague({ seed: 2026, userProgramId: 'bois', roster: rosterJson as unknown as RosterFile, now: 1_000 });
    for (;;) { const r = simWeek(state); if (!r) break; state = applyPatch(state, r.patch); }
    regular = state;
    end = runPostseason(state).end;
  }, 120_000);

  it('ranks sensibly: the poll early, the committee late, better records on top', () => {
    const top = rankPrograms(regular);
    expect(top.kind).toBe('committee');
    const standing = new Map(regular.standings.map(s => [s.programId, s]));
    const wins = (ids: string[]) => ids.reduce((n, id) => n + standing.get(id)!.wins, 0) / ids.length;
    expect(wins(top.order.slice(0, 10))).toBeGreaterThan(9);
    expect(wins(top.order.slice(-10))).toBeLessThan(3.5);
    const week3 = rankPrograms({ ...regular, meta: { ...regular.meta, week: 3 }, games: regular.games.map(g => (g.week <= 3 ? g : { ...g, played: false })) });
    expect(week3.kind).toBe('poll');
    expect(new Set(week3.order).size).toBe(138);
    // Preseason: no games, so the order is the rosters'.
    const pre = rankPrograms({ ...regular, meta: { ...regular.meta, week: 0 }, games: regular.games.map(g => ({ ...g, played: false })) });
    const byId = new Map(regular.players.map(p => [p.id, p]));
    const ovr = (id: string) => starterOvr(regular.programs.find(p => p.id === id)!, byId);
    expect(ovr(pre.order[0])).toBeGreaterThan(ovr(pre.order[137]) + 12);
  });

  it('crowns one champion and hands out awards to players who earned them', () => {
    const ps = end.meta.postseason!;
    const name = (id: string) => end.programs.find(p => p.id === id)!.school;
    const byId = new Map(end.players.map(p => [p.id, p]));
    const poy = byId.get(ps.awards!.find(a => a.award === PLAYER_OF_THE_YEAR)!.playerId)!;
    const line = end.playerSeasonStats.find(s => s.playerId === poy.id)!;
    console.log(`2026 (${ps.format}): champion ${name(ps.championId!)}, seeds ${ps.seeds.slice(0, 6).map(name).join(', ')}; Player of the Year ${poy.firstName} ${poy.lastName} (${poy.position}, ${name(poy.teamId!)}): ${line.passYards ?? 0} pass yds, ${line.rushYards ?? 0} rush yds`);
    expect(ps.format).toBe('cfp12');
    expect(end.meta.phase).toBe('offseason');
    expect(['QB', 'RB', 'WR']).toContain(poy.position);
    expect(poy.awards!.some(a => a.award === PLAYER_OF_THE_YEAR && a.season === 2026)).toBe(true);
    expect(end.players.filter(p => p.awards?.length).length).toBeGreaterThan(50);
    // The user's postseason games keep box scores like any other.
    const mine = end.games.filter(g => g.kind && (g.homeId === 'bois' || g.awayId === 'bois'));
    for (const g of mine) expect(end.boxScores.some(b => b.id === g.id)).toBe(true);
    // And the whole thing survives the snapshot.
    expect(fromSnapshotJson(toSnapshotJson(end)).meta.postseason).toEqual(ps);
  });
});
