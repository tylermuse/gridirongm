/**
 * Playing weeks (docs/college/NEXT-BUILD.md step 8c).
 */
import { describe, it, expect, beforeAll } from 'vitest';
import rosterJson from '@/../apps/bs-college-football/src/lib/data/roster.json';
import { createLeague, type RosterFile } from '@/../apps/bs-college-football/src/lib/league/createLeague';
import { loadLeague, saveChanges, saveLeague } from '@/../apps/bs-college-football/src/lib/league/db';
import { applyPatch } from '@/../apps/bs-college-football/src/lib/league/patch';
import { dressedRoster, simWeek, type SimWeekResult } from '@/../apps/bs-college-football/src/lib/league/simWeek';
import { encodeLeague, fromSnapshotJson, toSnapshotJson } from '@/../apps/bs-college-football/src/lib/league/snapshot';
import { DRESSED_QUOTA, GAMES_PER_PROGRAM, REGULAR_SEASON_WEEKS, type LeagueState } from '@/../apps/bs-college-football/src/lib/league/types';
import { POSITIONS } from '@bs/sport-football/types';

const roster = rosterJson as unknown as RosterFile;
const DRESSED = Object.values(DRESSED_QUOTA).reduce((a, b) => a + b, 0);

let league: LeagueState;
let season: LeagueState;
const weeks: SimWeekResult[] = [];
const before: LeagueState[] = [];
let simMs = 0;
beforeAll(() => {
  league = createLeague({ seed: 2026, userProgramId: 'bois', roster, now: 1_000 });
  let state = league;
  for (;;) {
    const t = performance.now();
    const r = simWeek(state);
    if (!r) break;
    const next = applyPatch(state, r.patch);
    simMs += performance.now() - t;
    before.push(state); weeks.push(r); state = next;
  }
  season = state;
});

describe('dressed roster', () => {
  it('is 49 players: the top of each position on the depth chart', () => {
    expect(DRESSED).toBe(49);
    const program = league.programs[0];
    const d = dressedRoster(program, new Map(league.players.map(p => [p.id, p])));
    expect(d.players).toHaveLength(49);
    for (const pos of POSITIONS) expect(d.depthChart[pos]).toEqual(program.depthChart[pos].slice(0, DRESSED_QUOTA[pos]));
  });

  it('puts healthy players first, and still dresses 49 when a starter is hurt', () => {
    const program = league.programs[0];
    const byId = new Map(league.players.map(p => [p.id, p]));
    const qb1 = program.depthChart.QB[0];
    byId.set(qb1, { ...byId.get(qb1)!, injury: { type: 'Knee sprain', weeksLeft: 3 } });
    const d = dressedRoster(program, byId);
    expect(d.depthChart.QB).toEqual(program.depthChart.QB.slice(1, 3));
    expect(d.players).toHaveLength(49);
  });
});

describe('a simulated regular season', () => {
  it('plays 14 weeks, every game once, and stops', () => {
    expect(weeks).toHaveLength(REGULAR_SEASON_WEEKS);
    expect(season.meta.week).toBe(REGULAR_SEASON_WEEKS);
    expect(season.meta.phase).toBe('postseason');
    expect(before[1].meta.phase).toBe('regular');
    expect(season.games.every(g => g.played && g.homeScore !== g.awayScore && g.home && g.away)).toBe(true);
    expect(simWeek(season)).toBeNull();
  });

  it('keeps standings that add up', () => {
    const rows = season.standings;
    expect(rows.reduce((s, r) => s + r.wins, 0)).toBe(season.games.length);
    for (const r of rows) expect(r.wins + r.losses).toBe(GAMES_PER_PROGRAM);
    expect(rows.reduce((s, r) => s + r.pointsFor, 0)).toBe(rows.reduce((s, r) => s + r.pointsAgainst, 0));
    expect(rows.reduce((s, r) => s + r.conferenceWins, 0)).toBe(season.games.filter(g => g.conference).length);
  });

  it('averages 26 to 29 points a team and is inside the time budget', () => {
    const ppg = season.games.reduce((s, g) => s + g.homeScore + g.awayScore, 0) / (2 * season.games.length);
    const homeWins = season.games.filter(g => g.homeScore > g.awayScore).length / season.games.length;
    console.log(`season: ${ppg.toFixed(1)} points per team, home team wins ${(homeWins * 100).toFixed(0)}%, ${Math.round(simMs / REGULAR_SEASON_WEEKS)} ms a week to sim and apply`);
    expect(ppg).toBeGreaterThan(26);
    expect(ppg).toBeLessThan(29);
    expect(simMs / REGULAR_SEASON_WEEKS).toBeLessThan(2000);
  });

  it('a week writes stat, game, box score, standings and meta rows, plus only the players hurt or healed', () => {
    let hurt = 0, playerRows = 0;
    weeks.forEach((w, i) => {
      const games = w.patch.games!;
      const wasHurt = new Set(before[i].players.filter(p => p.injury && p.injury.weeksLeft > 0).map(p => p.id));
      expect(w.patch.programs).toBeUndefined();
      expect(w.patch.deletePlayers).toBeUndefined();
      expect(games.every(g => g.week === w.week && g.played)).toBe(true);
      expect(w.patch.standings).toHaveLength(games.length * 2);
      expect(w.patch.playerSeasonStats!.length).toBeLessThanOrEqual(games.length * 2 * DRESSED);
      expect(w.patch.boxScores!.length).toBeLessThanOrEqual(1);
      // Every player row in the patch is someone who was hurt coming in (a week closer, or healed) or got hurt this week.
      for (const p of w.patch.players!) {
        const nowHurt = !!p.injury && p.injury.weeksLeft > 0;
        expect(wasHurt.has(p.id) || nowHurt).toBe(true);
        if (nowHurt && !wasHurt.has(p.id)) hurt++;
      }
      playerRows += w.patch.players!.length;
    });
    const perTeamGame = hurt / (season.games.length * 2);
    console.log(`injuries: ${hurt} in the season, ${perTeamGame.toFixed(2)} per team per game; ${Math.round(playerRows / weeks.length)} player rows written in an average week`);
    expect(perTeamGame).toBeGreaterThan(0.3);
    expect(perTeamGame).toBeLessThan(1.2);
    expect(playerRows / weeks.length).toBeLessThan(600);
    // The league a week started from is not modified.
    expect(league.games.some(g => g.played)).toBe(false);
    expect(league.players.some(p => p.injury)).toBe(false);
  });

  it('an injured player sits out and comes back', () => {
    const someone = weeks.flatMap((w, i) => w.patch.players!.filter(p => p.injury && p.injury.weeksLeft === 2 && !before[i].players.find(x => x.id === p.id)?.injury).map(p => ({ p, i })))
      .find(x => x.i + 3 < weeks.length)!;
    const program = league.programs.find(pr => pr.id === someone.p.teamId)!;
    const at = (i: number) => new Map(before[i].players.map(p => [p.id, p]));
    expect(dressedRoster(program, at(someone.i + 1)).players.some(p => p.id === someone.p.id)).toBe(false);
    expect(at(someone.i + 2).get(someone.p.id)!.injury!.weeksLeft).toBe(1);
    expect(at(someone.i + 3).get(someone.p.id)!.injury).toBeNull();
  });

  it('keeps a full box score for each of the user\'s games and a compact line for every game', () => {
    const mine = season.games.filter(g => g.homeId === 'bois' || g.awayId === 'bois');
    expect(season.boxScores.map(b => b.id).sort()).toEqual(mine.map(g => g.id).sort());
    const box = season.boxScores[0], game = mine.find(g => g.id === box.id)!;
    const points = (team: string) => box.scoringPlays.filter(s => s.teamId === team).reduce((s, x) => s + x.points, 0);
    expect(points(game.homeId)).toBe(game.homeScore);
    expect(points(game.awayId)).toBe(game.awayScore);
    const byId = new Map(season.players.map(p => [p.id, p]));
    for (const g of season.games) for (const [side, id] of [[g.home!, g.homeId], [g.away!, g.awayId]] as const) {
      expect(side.leaders.length).toBeGreaterThan(0);
      for (const [playerId] of side.leaders) expect(byId.get(playerId)!.teamId).toBe(id);
    }
  });

  it('adds season stats up from the games', () => {
    const qb = season.playerSeasonStats.filter(r => r.teamId === 'bois').sort((a, b) => (b.passYards ?? 0) - (a.passYards ?? 0))[0];
    expect(qb.passYards).toBeGreaterThan(1500);
    expect(qb.passYards).toBe(season.boxScores.reduce((s, b) => s + (b.playerStats[qb.playerId]?.passYards ?? 0), 0));
    expect(season.playerSeasonStats.length).toBeLessThan(138 * 60);
  });

  it('plays a week the same way every time from the same league', () => {
    expect(JSON.stringify(simWeek(league)!.patch)).toBe(JSON.stringify(weeks[0].patch));
    expect(JSON.stringify(simWeek(before[6])!.patch)).toBe(JSON.stringify(weeks[6].patch));
  });

  it('stays small after a season, and survives the snapshot', async () => {
    const mb = (n: number) => Math.round((n / 1048576) * 100) / 100;
    const json = toSnapshotJson(season);
    const uploaded = await encodeLeague(season);
    console.log(`after one regular season: ${mb(json.length)} MB of JSON, ${mb(uploaded.length)} MB uploaded, ${season.playerSeasonStats.length} stat rows`);
    expect(uploaded.length).toBeLessThan(2.5 * 1048576);
    const back = fromSnapshotJson(json);
    expect(back.boxScores).toHaveLength(season.boxScores.length);
    expect(JSON.stringify(back.games)).toBe(JSON.stringify(season.games));
  });
});

describe('saving a week', () => {
  it('saved mid-season and reloaded, the league is the one in memory and plays on the same way', async () => {
    await saveLeague(league);
    let memory = league;
    // One week: the test database is very slow at overwriting rows, and week 2 would overwrite 6,800 stat rows.
    await saveChanges(league.meta.id, weeks[0].patch); memory = applyPatch(memory, weeks[0].patch);
    const loaded = (await loadLeague(league.meta.id))!;
    const sort = <T,>(xs: T[], key: (x: T) => string) => JSON.stringify([...xs].sort((a, b) => key(a).localeCompare(key(b))));
    expect(loaded.meta).toEqual(memory.meta);
    expect(sort(loaded.games, g => g.id)).toBe(sort(memory.games, g => g.id));
    expect(sort(loaded.standings, s => s.programId)).toBe(sort(memory.standings, s => s.programId));
    expect(sort(loaded.playerSeasonStats, s => s.playerId)).toBe(sort(memory.playerSeasonStats, s => s.playerId));
    expect(sort(loaded.players, p => p.id)).toBe(sort(memory.players, p => p.id));
    expect(loaded.boxScores).toHaveLength(memory.boxScores.length);
    // Same seed, same league: week 2 from the reloaded league gives the same scores as week 2 in memory.
    const scores = (r: SimWeekResult) => sort(r.patch.games!, g => g.id);
    expect(scores(simWeek(loaded)!)).toBe(scores(weeks[1]));
  }, 60_000);
});

describe('depth chart changes', () => {
  it('move a player, auto-sort, and refuse a bad order', async () => {
    const { autoSortDepthChart, moveInDepthChart, setDepthOrder } = await import('@/../apps/bs-college-football/src/lib/league/depthChart');
    const program = league.programs.find(p => p.id === 'bois')!;
    const [qb1, qb2] = program.depthChart.QB;

    const moved = applyPatch(league, moveInDepthChart(league, 'bois', 'QB', qb2, -1));
    const after = moved.programs.find(p => p.id === 'bois')!;
    expect(after.depthChart.QB.slice(0, 2)).toEqual([qb2, qb1]);
    expect(after.depthChart.RB).toEqual(program.depthChart.RB);
    expect(moved.programs.filter(p => p !== league.programs.find(x => x.id === p.id))).toHaveLength(1);
    // The new starter is the one the sim dresses first.
    expect(dressedRoster(after, new Map(moved.players.map(p => [p.id, p]))).depthChart.QB[0]).toBe(qb2);

    expect(moveInDepthChart(league, 'bois', 'QB', qb1, -1)).toEqual({});
    expect(() => setDepthOrder(league, 'bois', 'QB', [qb1, qb1, ...program.depthChart.QB.slice(2)])).toThrow(/same players/);
    expect(() => setDepthOrder(league, 'bois', 'QB', program.depthChart.QB.slice(1))).toThrow(/same players/);

    // Auto-sort: best first, but an injured player drops behind the healthy ones.
    const hurt = { ...moved, players: moved.players.map(p => (p.id === qb1 ? { ...p, injury: { type: 'Foot', weeksLeft: 4 } } : p)) };
    const sorted = applyPatch(hurt, autoSortDepthChart(hurt, 'bois')).programs.find(p => p.id === 'bois')!;
    expect(sorted.depthChart.QB[sorted.depthChart.QB.length - 1]).toBe(qb1);
    expect([...sorted.depthChart.QB].sort()).toEqual([...program.depthChart.QB].sort());
    expect(sorted.depthChart.WR).toEqual(program.depthChart.WR);
  });
});
