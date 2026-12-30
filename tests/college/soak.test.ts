/**
 * The soak test (docs/college/NEXT-BUILD.md section 6): whole seasons played
 * with no user input, checking the league stays healthy year after year.
 *
 * 3 seasons by default; 20 with COLLEGE_SOAK_SEASONS=20 (about a minute a seed).
 */
import { describe, it, expect } from 'vitest';
import rosterJson from '@/../apps/bs-college-football/src/lib/data/roster.json';
import { createLeague, starterOvr, type RosterFile } from '@/../apps/bs-college-football/src/lib/league/createLeague';
import { advanceOffseason } from '@/../apps/bs-college-football/src/lib/league/offseason';
import { applyPatch } from '@/../apps/bs-college-football/src/lib/league/patch';
import { advancePostseason } from '@/../apps/bs-college-football/src/lib/league/postseason';
import { dressedRoster, simWeek } from '@/../apps/bs-college-football/src/lib/league/simWeek';
import { encodeLeague, toSnapshotJson } from '@/../apps/bs-college-football/src/lib/league/snapshot';
import { TOP_KNEE } from '@/../apps/bs-college-football/src/lib/league/tuning';
import { DRESSED_QUOTA, ROSTER_QUOTA, type LeagueState } from '@/../apps/bs-college-football/src/lib/league/types';
import { POSITIONS } from '@bs/sport-football/types';

const SEASONS = Number(process.env.COLLEGE_SOAK_SEASONS ?? 3);
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const mb = (n: number) => Math.round((n / 1048576) * 100) / 100;

function checkLeague(state: LeagueState, tag: string, bad: string[]): void {
  const ids = new Set<string>();
  const roster = new Map<string, number>();
  for (const p of state.players) {
    if (ids.has(p.id)) bad.push(`${tag}: duplicate player id ${p.id}`);
    ids.add(p.id);
    if (p.teamId) roster.set(p.teamId, (roster.get(p.teamId) ?? 0) + 1);
    else if (!p.departed) bad.push(`${tag}: ${p.id} has no team and has not departed`);
  }
  const byId = new Map(state.players.map(p => [p.id, p]));
  for (const program of state.programs) {
    const size = roster.get(program.id) ?? 0;
    if (size > 85) bad.push(`${tag}: ${program.id} has ${size} players`);
    const listed = POSITIONS.flatMap(pos => program.depthChart[pos]);
    if (new Set(listed).size !== listed.length) bad.push(`${tag}: ${program.id} lists a player twice`);
    for (const id of listed) if (byId.get(id)?.teamId !== program.id) bad.push(`${tag}: ${program.id} lists ${id}, who is not on the team`);
    const dressed = dressedRoster(program, byId);
    for (const pos of POSITIONS) if (dressed.depthChart[pos].length < DRESSED_QUOTA[pos]) bad.push(`${tag}: ${program.id} cannot dress ${DRESSED_QUOTA[pos]} at ${pos}`);
  }
}

function soak(seed: number) {
  const bad: string[] = [];
  const rows: string[] = [];
  const champions: string[] = [];
  let state = createLeague({ seed, userProgramId: 'bois', roster: rosterJson as unknown as RosterFile, now: 1_000 });
  let weekMs = 0, weeks = 0;
  for (let n = 0; n < SEASONS; n++) {
    const season = state.meta.season, tag = `seed ${seed} ${season}`;
    checkLeague(state, `${tag} preseason`, bad);
    for (const program of state.programs) {
      const size = state.players.filter(p => p.teamId === program.id).length;
      // A recruited class does not land exactly on every quota: a program keeps its commitments and lives with being a
      // little long at one position and short at another, but never too short to dress a team.
      if (size > 85 || size < 83) bad.push(`${tag}: ${program.id} starts with ${size}`);
      for (const pos of POSITIONS) {
        const n = program.depthChart[pos].length;
        if (n < Math.max(DRESSED_QUOTA[pos], ROSTER_QUOTA[pos] - 2) || n > ROSTER_QUOTA[pos] + 3) bad.push(`${tag}: ${program.id} ${pos} ${n}`);
      }
    }
    const byId = new Map(state.players.map(p => [p.id, p]));
    const ovr = state.programs.map(p => starterOvr(p, byId)).sort((a, b) => b - a);
    const league = mean(ovr), top10 = mean(ovr.slice(0, 10)), bottom10 = mean(ovr.slice(-10));
    if (league < 62.5 || league > 65.5) bad.push(`${tag}: league starting-22 OVR ${league.toFixed(1)}`);
    if (top10 < 71 || top10 > 76) bad.push(`${tag}: top-ten starting-22 OVR ${top10.toFixed(1)}`);
    // The top of the scale: the best player in the country is 78 to 80, give or take one, and few are above 76.
    const top = state.players.filter(p => p.teamId).map(p => p.ratings.overall).sort((a, b) => b - a);
    const over = top.filter(o => o > TOP_KNEE).length;
    if (top[0] < 77 || top[0] > 81) bad.push(`${tag}: best player is ${top[0]}`);
    if (over > 120) bad.push(`${tag}: ${over} players above ${TOP_KNEE}`);
    const classes = ['FR', 'SO', 'JR', 'SR', 'GR'].map(c => state.players.filter(p => p.teamId && p.classYear === c).length);

    for (;;) {
      const t = performance.now();
      const r = simWeek(state);
      if (!r) break;
      state = applyPatch(state, r.patch);
      weekMs += performance.now() - t; weeks++;
    }
    const regular = state.games.filter(g => g.season === season && !g.kind);
    const played = new Map<string, number>();
    for (const g of regular) { played.set(g.homeId, (played.get(g.homeId) ?? 0) + 1); played.set(g.awayId, (played.get(g.awayId) ?? 0) + 1); }
    if (regular.length !== 828 || regular.some(g => !g.played) || [...played.values()].some(c => c !== 12)) bad.push(`${tag}: regular season incomplete`);
    const ppg = regular.reduce((s, g) => s + g.homeScore + g.awayScore, 0) / (2 * regular.length);
    if (ppg < 26 || ppg > 29) bad.push(`${tag}: ${ppg.toFixed(1)} points a team`);

    for (let guard = 0; guard < 10; guard++) { const step = advancePostseason(state); if (!step) break; state = applyPatch(state, step.patch); }
    const champion = state.meta.postseason?.championId;
    if (!champion || state.meta.phase !== 'offseason') bad.push(`${tag}: no champion`);
    champions.push(champion ?? '?');
    const best = [...state.standings.filter(s => s.season === season)].sort((a, b) => b.wins - a.wins);

    const before = state.players.filter(p => p.teamId).length;
    const phases: string[] = [];
    for (let guard = 0; guard < 20; guard++) { const step = advanceOffseason(state); if (!step) break; if (phases[phases.length - 1] !== state.meta.phase) phases.push(state.meta.phase); state = applyPatch(state, step.patch); }
    if (phases.join() !== 'offseason,departures,portal,development,incoming') bad.push(`${tag}: offseason phases ${phases.join()}`);
    if (state.meta.season !== season + 1 || state.meta.phase !== 'preseason' || state.meta.week !== 0) bad.push(`${tag}: did not roll over`);
    if (state.history.length !== n + 1 || state.history[n].championId !== champion) bad.push(`${tag}: history`);
    if (state.boxScores.length) bad.push(`${tag}: ${state.boxScores.length} box scores kept`);
    if (state.games.some(g => g.season < state.meta.season - 3)) bad.push(`${tag}: old games kept`);
    const stayed = state.players.filter(p => p.teamId && p.seasonsPlayed > 0).length;
    rows.push(`${season}: league ${league.toFixed(1)} top10 ${top10.toFixed(1)} bottom10 ${bottom10.toFixed(1)} | ${ppg.toFixed(1)} ppg | classes ${classes.join('/')} | best player ${top[0]}, ${over} above ${TOP_KNEE}, 60th best ${top[59]} | left ${before - stayed} | best ${best[0].wins}-${best[0].losses} worst ${best[137].wins}-${best[137].losses} | champion ${champion}`);
  }
  checkLeague(state, `seed ${seed} end`, bad);
  return { bad, rows, champions, state, weekMs: weekMs / weeks };
}

describe(`soak: ${SEASONS} seasons with no user input`, () => {
  for (const seed of [2026, 77]) {
    it(`seed ${seed} stays healthy`, async () => {
      const { bad, rows, champions, state, weekMs } = soak(seed);
      const uploaded = await encodeLeague(state);
      console.log([
        `seed ${seed}`, ...rows,
        `${new Set(champions).size} different champions in ${SEASONS} seasons; ${Math.round(weekMs)} ms a week`,
        `after ${SEASONS} seasons: ${mb(toSnapshotJson(state).length)} MB of JSON, ${mb(uploaded.length)} MB uploaded; ${state.players.length} players (${state.players.filter(p => !p.teamId).length} departed and kept), ${state.playerSeasonStats.length} stat rows, ${state.games.length} games`,
      ].join('\n'));
      expect(bad.slice(0, 12)).toEqual([]);
      if (SEASONS >= 10) expect(uploaded.length).toBeLessThan(5 * 1048576);
    }, 600_000);
  }
});
