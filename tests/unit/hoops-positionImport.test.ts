/**
 * Real-season import must not flood the league with benched "centers".
 *
 * The importer used to map 26 of the roster file's 37 "FC" players (power
 * forwards who can also play center) to C. With one starting center slot per
 * team, 37 of the 75 players rated 80+ were centers, 11 of them sat behind
 * their team's starting C, all 11 read as Angry at import, and the first wave
 * of trade requests was all centers. An FC now plays PF when his real team
 * already lists a C, and a center with PF as his secondary position (an FC or a
 * stretch big) can start at PF beside the starting center.
 *
 * Bounds carry headroom because the bundled file is refreshed weekly.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { convertBbgmLeague, type BbgmLeagueFile } from '@/../apps/bs-basketball/src/lib/data/leagueImport';
import { leagueFromImport } from '@/../apps/bs-basketball/src/lib/league/fromImport';
import { simNextDay } from '@/../apps/bs-basketball/src/lib/sim/runSimDay';
import { effectiveStarterIds } from '@/../apps/bs-basketball/src/lib/roster/role';
import { playerMood } from '@/../apps/bs-basketball/src/lib/roster/mood';
import { contractYearsLeft } from '@/../apps/bs-basketball/src/lib/roster/playerActions';
import {
  buildDefaultBasketballLineup,
  validateBasketballLineup,
  generateBasketballPlayer,
  type BasketballPlayer,
  type BasketballPosition,
  type BasketballTeam,
} from '@bs/sport-basketball';
import type { BaseLeagueState } from '@bs/core/adapter';

const FILE = resolve(__dirname, '../../apps/bs-basketball/public/rosters/BBGM_NBA_Roster_2026_Updated.json');
type Counts = Record<BasketballPosition, number>;
const zero = (): Counts => ({ PG: 0, SG: 0, SF: 0, PF: 0, C: 0 });
const total = (c: Counts) => Object.values(c).reduce((s, n) => s + n, 0);
const maxShare = (c: Counts) => Math.max(...Object.values(c)) / Math.max(1, total(c));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type League = BaseLeagueState<any, any>;

function rosterOf(league: League, team: BasketballTeam): BasketballPlayer[] {
  return team.playerIds.map(id => league.players[id] as BasketballPlayer).filter(Boolean);
}

/** Position mix of 80+ players, benched 80+ players and import-day Angry moods. */
function importSnapshot(league: League) {
  const plus80 = zero(), benched80 = zero(), angry = zero();
  for (const team of league.teams as BasketballTeam[]) {
    const roster = rosterOf(league, team);
    const starters = effectiveStarterIds(league, team, roster);
    const rank = new Map<string, number>();
    [...roster].sort((a, b) => b.ratings.overall - a.ratings.overall).forEach((p, i) => rank.set(p.id, i));
    for (const p of roster) {
      const pos = p.sportData.position;
      if (p.ratings.overall >= 80) plus80[pos]++;
      if (p.ratings.overall >= 80 && !starters.has(p.id)) benched80[pos]++;
      const mood = playerMood({
        player: p, team, talentRank: rank.get(p.id) ?? 99,
        isStarter: starters.has(p.id), yearsLeft: contractYearsLeft(p, league.currentSeason),
      });
      if (mood.label === 'Angry') angry[pos]++;
    }
  }
  return { plus80, benched80, angry };
}

function loadFile(): BbgmLeagueFile {
  return JSON.parse(readFileSync(FILE, 'utf8'));
}

describe('real-season import — FC position mapping', () => {
  const file = loadFile();
  const imported = convertBbgmLeague(file);
  const league = leagueFromImport(imported);

  it('maps an FC to PF when his real team already lists a center', () => {
    const tidsWithC = new Set(file.players.filter(p => p.pos === 'C').map(p => p.tid));
    let checked = 0;
    file.players.forEach((bp, index) => {
      if (bp.pos !== 'FC' || bp.tid < 0 || !tidsWithC.has(bp.tid)) return;
      const p = imported.players[`player-${index}` as keyof typeof imported.players];
      if (!p) return;
      checked++;
      expect(p.sportData.position).toBe('PF');
      expect(p.sportData.secondaryPosition).toBe('C');
    });
    expect(checked).toBeGreaterThan(20);
  });

  it('keeps 80+ centers near one per team instead of half the league’s stars', () => {
    const { plus80 } = importSnapshot(league);
    // Before: 37 of 75 players rated 80+ were centers (30 starting C slots).
    expect(plus80.C).toBeLessThanOrEqual(33);
    expect(plus80.C / total(plus80)).toBeLessThan(0.45);
  });

  it('benches few 80+ players at import, and few read as Angry', () => {
    const { benched80, angry } = importSnapshot(league);
    // Before: 11 benched 80+ players and 11 Angry, every one a center.
    expect(total(benched80)).toBeLessThanOrEqual(6);
    expect(total(angry)).toBeLessThanOrEqual(6);
  });

  it('30 days in, filed trade requests are not dominated by one position', () => {
    let l: League = league;
    for (let d = 0; d < 30; d++) {
      const step = simNextDay(l);
      if (!step) break;
      l = step.league;
    }
    const filed = zero();
    for (const p of Object.values(l.players) as BasketballPlayer[]) {
      const req = p.sportData.tradeRequest;
      if (p.rosterSlot && req && req.season === l.currentSeason && req.stage !== 'unhappy') filed[p.sportData.position]++;
    }
    expect(total(filed)).toBeGreaterThan(0);
    // Before: centers were 34 of 92 filed requests (37%).
    // Only about 40 are filed now, so a couple of players move a share by 5 points.
    expect(filed.C / total(filed)).toBeLessThan(0.34);
    expect(maxShare(filed)).toBeLessThan(0.37);
  }, 120_000);
});

describe('default lineup — a center who also plays PF', () => {
  const mk = (position: BasketballPosition, ovr: number, secondary?: BasketballPosition): BasketballPlayer => {
    const p = generateBasketballPlayer({ position, targetOverall: ovr });
    p.ratings = { ...p.ratings, overall: ovr };
    p.age = 28; // no youth bump in bench order
    p.sportData = { ...p.sportData, ...(secondary ? { secondaryPosition: secondary } : {}) };
    return p;
  };

  it('starts at PF over a weaker forward instead of riding the bench', () => {
    const c = mk('C', 86), big = mk('C', 82, 'PF'), sf = mk('SF', 80), pf = mk('PF', 72);
    const roster = [mk('PG', 80), mk('SG', 79), sf, pf, c, big];
    const lineup = buildDefaultBasketballLineup(roster);
    expect(lineup.starters[3]).toBe(big.id); // PF slot
    expect(lineup.starters[2]).toBe(sf.id);
    expect(lineup.starters[4]).toBe(c.id);
    expect(lineup.bench).toContain(pf.id);
    expect(validateBasketballLineup(lineup, roster).warnings).toHaveLength(0);
  });

  it('leaves a center with no PF secondary at the backup C spot', () => {
    const c = mk('C', 86), backup = mk('C', 82), pf = mk('PF', 72);
    const roster = [mk('PG', 80), mk('SG', 79), mk('SF', 80), pf, c, backup];
    const lineup = buildDefaultBasketballLineup(roster);
    expect(lineup.starters[3]).toBe(pf.id);
    expect(lineup.bench).toContain(backup.id);
  });

  it('keeps the forward when he is at least as good, and moves up only one big', () => {
    const sf = mk('SF', 80), pf = mk('PF', 82);
    const bigs = [mk('C', 86), mk('C', 81, 'PF'), mk('C', 79, 'PF')];
    const roster = [mk('PG', 80), mk('SG', 79), sf, pf, ...bigs];
    const lineup = buildDefaultBasketballLineup(roster);
    // 81 > SF 80 → the better flex big replaces the SF; the 79 stays on the bench.
    expect(new Set(lineup.starters)).toEqual(new Set([roster[0].id, roster[1].id, pf.id, bigs[1].id, bigs[0].id]));
    expect(lineup.starters[3]).toBe(bigs[1].id);
    expect(lineup.starters[2]).toBe(pf.id);
    expect(lineup.bench).toContain(bigs[2].id);

    const tie = [mk('PG', 80), mk('SG', 79), mk('SF', 81), mk('PF', 81), mk('C', 86), mk('C', 81, 'PF')];
    expect(buildDefaultBasketballLineup(tie).bench).toContain(tie[5].id);
  });
});
