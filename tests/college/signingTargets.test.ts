/**
 * Gate C design targets (docs/college/NEXT-BUILD.md step 16), over auto-played
 * seasons and several seeds:
 *   - a top-10 program signs a top-15 class in at least 70% of years
 *   - at least two programs that start outside the top 60 reach the Top 25
 *   - at least five different champions
 *
 * 3 seasons and one seed by default, as a smoke test. The real run is
 * COLLEGE_TARGET_SEASONS=20 COLLEGE_TARGET_SEEDS=2026,77,4242 (minutes).
 */
import { describe, it, expect } from 'vitest';
import rosterJson from '@/../apps/bs-college-football/src/lib/data/roster.json';
import { createLeague, starterOvr, type RosterFile } from '@/../apps/bs-college-football/src/lib/league/createLeague';
import { advanceOffseason } from '@/../apps/bs-college-football/src/lib/league/offseason';
import { applyPatch } from '@/../apps/bs-college-football/src/lib/league/patch';
import { advancePostseason } from '@/../apps/bs-college-football/src/lib/league/postseason';
import { simWeek } from '@/../apps/bs-college-football/src/lib/league/simWeek';
import type { LeagueState } from '@/../apps/bs-college-football/src/lib/league/types';

const SEASONS = Number(process.env.COLLEGE_TARGET_SEASONS ?? 3);
const SEEDS = (process.env.COLLEGE_TARGET_SEEDS ?? '2026').split(',').map(Number);
const FULL = SEASONS >= 20;
const roster = rosterJson as unknown as RosterFile;
const pct = (n: number, d: number) => (d ? Math.round((100 * n) / d) : 0);

describe.each(SEEDS)('recruiting design targets, seed %i', seedValue => {
  it(`${SEASONS} auto-played seasons`, () => {
    let s: LeagueState = createLeague({ seed: seedValue, userProgramId: 'bois', roster, now: 1 });
    const startRank = new Map([...s.programs].sort((a, b) => b.prestige - a.prestige || a.id.localeCompare(b.id)).map((p, i) => [p.id, i + 1]));
    const champions: string[] = [];
    const risers = new Set<string>();
    let top10Years = 0, top10Hits = 0, flips = 0, walkOns = 0, signed = 0;
    const userRanks: number[] = [];
    const fiveStars: { id: string; season: number }[] = [];
    let fiveStarStars = 0, fiveStarDone = 0;
    for (let year = 0; year < SEASONS; year++) {
      const top10 = [...s.programs].sort((a, b) => b.prestige - a.prestige || a.id.localeCompare(b.id)).slice(0, 10).map(p => p.id);
      for (;;) { const r = simWeek(s); if (!r) break; s = applyPatch(s, r.patch); }
      for (let i = 0; i < 12; i++) { const r = advancePostseason(s); if (!r) break; s = applyPatch(s, r.patch); }
      champions.push(s.meta.postseason?.championId ?? '?');
      for (let i = 0; i < 24 && s.meta.phase !== 'preseason'; i++) {
        const r = advanceOffseason(s); if (!r) break;
        s = applyPatch(s, r.patch);
        if (s.meta.phase === 'incoming') {
          const day = s.meta.offseason!.signing!;
          const rankOf = new Map(day.classes.map(c => [c.programId, c.rank]));
          top10Years += 10; top10Hits += top10.filter(id => rankOf.get(id)! <= 15).length;
          flips += day.flips; walkOns += day.walkOns; signed += day.signed;
          userRanks.push(rankOf.get('bois')!);
          for (const p of s.players) if (p.teamId && p.classYear === 'FR' && p.stars === 5 && p.recruitRank) fiveStars.push({ id: p.id, season: s.meta.season });
        }
      }
      for (const id of s.history[s.history.length - 1].top25) if (startRank.get(id)! > 60) risers.add(id);
      // Five-stars three seasons on: did he become a star (80 overall or better)?
      const byId = new Map(s.players.map(p => [p.id, p]));
      for (const f of fiveStars) if (f.season === s.meta.season - 3) { fiveStarDone++; const p = byId.get(f.id); if (p && p.ratings.overall >= 80) fiveStarStars++; }
    }
    const distinct = new Set(champions);
    const byId = new Map(s.players.map(p => [p.id, p]));
    const ovr = s.programs.map(p => starterOvr(p, byId)).sort((a, b) => b - a);
    console.log(`seed ${seedValue}, ${SEASONS} seasons: top-10 programs signed a top-15 class ${pct(top10Hits, top10Years)}% of the time (${top10Hits}/${top10Years}); ` +
      `${risers.size} programs from outside the top 60 reached the Top 25 (${[...risers].slice(0, 8).join(', ')}); ${distinct.size} champions (${champions.join(' ')}); ` +
      `signed ${Math.round(signed / SEASONS)} a year, walk-ons ${Math.round(walkOns / SEASONS)}, signing-day flips ${Math.round(flips / SEASONS)}; ` +
      `user (auto, prestige rank ${startRank.get('bois')}) class ranks ${userRanks.join(' ')}; five-stars who reached 80 overall within three seasons: ${fiveStarStars}/${fiveStarDone}; ` +
      `starter OVR best/median/worst ${ovr[0].toFixed(1)}/${ovr[69].toFixed(1)}/${ovr[137].toFixed(1)}`);
    expect(signed).toBeGreaterThan(0);
    if (FULL) {
      expect(top10Hits / top10Years).toBeGreaterThanOrEqual(0.7);
      expect(risers.size).toBeGreaterThanOrEqual(2);
      expect(distinct.size).toBeGreaterThanOrEqual(5);
    }
  }, 1_800_000);
});
