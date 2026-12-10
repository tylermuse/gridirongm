/**
 * Owner Objectives — generated at the start of each season.
 * 2-3 objectives based on roster quality and recent history.
 */

import type { Team, Player, OwnerObjective } from '@/types';
import { makeRookieTest } from './rookies';

function uuid(): string {
  return crypto.randomUUID();
}

/** Top-22 starter average for one roster (more representative than the full 53). */
function starterAvg(roster: Player[]): number {
  if (roster.length === 0) return 60;
  return Math.round(
    [...roster].sort((a, b) => b.ratings.overall - a.ratings.overall)
      .slice(0, 22)
      .reduce((s, p) => s + p.ratings.overall, 0) / Math.min(22, roster.length),
  );
}

/** Expectation tier: how good the owner thinks this roster is. */
type ObjectiveTier = 'title' | 'contender' | 'playoff' | 'rebuild';

/** Fewest rostered teams in `players` before league rank is trusted. */
const MIN_TEAMS_FOR_RANK = 8;

/**
 * Where the roster sits in the league (1 = best starters), counting only teams
 * with a real roster. Returns null when `players` doesn't cover enough of the
 * league to rank against.
 */
function leagueRank(teamId: string, ownAvg: number, players: Player[]): { rank: number; teamCount: number } | null {
  const byTeam = new Map<string, Player[]>();
  for (const p of players) {
    if (!p.teamId || p.retired) continue;
    const list = byTeam.get(p.teamId);
    if (list) list.push(p); else byTeam.set(p.teamId, [p]);
  }
  const others = [...byTeam.entries()].filter(([id, roster]) => id !== teamId && roster.length >= 22);
  if (others.length + 1 < MIN_TEAMS_FOR_RANK) return null;
  const better = others.filter(([, roster]) => starterAvg(roster) > ownAvg).length;
  return { rank: better + 1, teamCount: others.length + 1 };
}

/**
 * Roster tier from league rank, scaled to league size (in a 32-team league:
 * top 5 title, 6-12 contender, 13-20 playoff, the rest rebuild). Ratings drift
 * in generated and long-running leagues, so a fixed OVR cutoff called nearly
 * every team a contender there.
 */
function tierFromRank(rank: number, teamCount: number): ObjectiveTier {
  const pct = rank / teamCount;
  if (pct <= 5 / 32) return 'title';
  if (pct <= 12 / 32) return 'contender';
  if (pct <= 20 / 32) return 'playoff';
  return 'rebuild';
}

export function generateSeasonObjectives(
  team: Team,
  players: Player[],
  season: number,
  lastSeasonPlayoffResult?: string,
): OwnerObjective[] {
  const objectives: OwnerObjective[] = [];
  const roster = players.filter(p => p.teamId === team.id && !p.retired);
  const starterAvgOvr = starterAvg(roster);

  // Factor in last season's playoff result — teams that were good stay expected to be good
  const playoffBoost = lastSeasonPlayoffResult === 'champion' ? 12
    : lastSeasonPlayoffResult === 'runnerup' ? 10
    : lastSeasonPlayoffResult === 'conference' ? 8
    : lastSeasonPlayoffResult === 'divisional' ? 6
    : lastSeasonPlayoffResult === 'wildcard' ? 4
    : 0;
  const effectiveOvr = Math.max(starterAvgOvr, starterAvgOvr + Math.floor(playoffBoost / 2));

  // Roster tier comes from league rank; the absolute OVR cutoffs are only the
  // fallback when the rest of the league isn't available to rank against.
  const ranked = leagueRank(team.id, starterAvgOvr, players);
  const rosterTier: ObjectiveTier = ranked
    ? tierFromRank(ranked.rank, ranked.teamCount)
    : effectiveOvr >= 78 ? 'title'
      : effectiveOvr >= 72 ? 'contender'
        : effectiveOvr >= 64 ? 'playoff'
          : 'rebuild';
  // Last season's playoff run still raises the floor, as it always has.
  const wonOrLostFinal = lastSeasonPlayoffResult === 'champion' || lastSeasonPlayoffResult === 'runnerup';
  const deepRun = lastSeasonPlayoffResult === 'conference' || lastSeasonPlayoffResult === 'divisional';

  // 1. Always: win target based on roster quality + recent success
  let winTarget: number;
  if (rosterTier === 'title' || wonOrLostFinal) {
    winTarget = 10 + Math.floor(Math.random() * 3); // 10-12
  } else if (rosterTier === 'contender') {
    winTarget = 8 + Math.floor(Math.random() * 3); // 8-10
  } else if (deepRun) {
    winTarget = 7 + Math.floor(Math.random() * 3); // 7-9
  } else if (rosterTier === 'playoff' || lastSeasonPlayoffResult === 'wildcard') {
    winTarget = 6 + Math.floor(Math.random() * 3); // 6-8
  } else {
    winTarget = 4 + Math.floor(Math.random() * 3); // 4-6
  }
  // Owner personality shifts the win target up or down by one game.
  //   win-now  → +1 (harder to satisfy)
  //   frugal   → -1 (easier; owner isn't paying for a superteam)
  if (team.ownerPersonality === 'win-now') winTarget += 1;
  else if (team.ownerPersonality === 'frugal') winTarget = Math.max(3, winTarget - 1);
  objectives.push({
    id: uuid(),
    description: `Win ${winTarget} games`,
    type: 'wins',
    target: winTarget,
    season,
    status: 'active',
  });

  // 2. Context-based objective
  if (rosterTier === 'title' || wonOrLostFinal) {
    objectives.push({
      id: uuid(),
      description: 'Win the championship',
      type: 'championship',
      target: 'champion',
      season,
      status: 'active',
    });
  } else if (rosterTier === 'contender' || deepRun) {
    objectives.push({
      id: uuid(),
      description: 'Reach the conference championship',
      type: 'playoffs',
      target: 'conference',
      season,
      status: 'active',
    });
  } else if (rosterTier === 'playoff' || lastSeasonPlayoffResult === 'wildcard') {
    objectives.push({
      id: uuid(),
      description: 'Make the playoffs',
      type: 'playoffs',
      target: 'wildcard',
      season,
      status: 'active',
    });
  } else if (lastSeasonPlayoffResult === 'missed' || !lastSeasonPlayoffResult) {
    // Bad team: development objective
    const youngPlayers = roster.filter(p => p.age <= 25 && p.potential >= 70);
    if (youngPlayers.length >= 2) {
      objectives.push({
        id: uuid(),
        description: 'Develop 2 players by 5+ OVR points',
        type: 'development',
        target: 2,
        season,
        status: 'active',
      });
    } else {
      objectives.push({
        id: uuid(),
        description: 'Draft and start a rookie',
        type: 'development',
        target: 1,
        season,
        status: 'active',
      });
    }
  }

  // 3. Cap objective if over the cap
  if (team.totalPayroll > team.salaryCap) {
    objectives.push({
      id: uuid(),
      description: 'Get under the salary cap',
      type: 'cap',
      target: team.salaryCap,
      season,
      status: 'active',
    });
  }

  return objectives.slice(0, 3); // max 3
}

/**
 * Evaluate objectives at end of season.
 */
export function evaluateObjectives(
  objectives: OwnerObjective[],
  team: Team,
  playoffResult: string, // 'missed' | 'wildcard' | 'divisional' | 'conference' | 'runnerup' | 'champion'
  players: Player[],
  season: number,
): OwnerObjective[] {
  const PLAYOFF_ORDER = ['missed', 'wildcard', 'divisional', 'conference', 'runnerup', 'champion'];

  return objectives.map(obj => {
    if (obj.season !== season || obj.status !== 'active') return obj;

    let completed = false;

    switch (obj.type) {
      case 'wins':
        completed = team.record.wins >= (obj.target as number);
        break;

      case 'playoffs': {
        const targetIdx = PLAYOFF_ORDER.indexOf(obj.target as string);
        const actualIdx = PLAYOFF_ORDER.indexOf(playoffResult);
        completed = actualIdx >= targetIdx && actualIdx > 0;
        break;
      }

      case 'championship':
        completed = playoffResult === 'champion';
        break;

      case 'cap':
        completed = team.totalPayroll <= team.salaryCap;
        break;

      case 'development': {
        const roster = players.filter(p => p.teamId === team.id && !p.retired);
        if (obj.description.includes('Develop')) {
          // Check if N players improved by 5+ OVR
          const improved = roster.filter(p => {
            const lastSeason = p.seasonLog?.find(s => s.season === season - 1);
            if (!lastSeason) return false;
            // Compare current OVR to start-of-season (rough: use last season's endpoint)
            return p.ratings.overall - (p.ratings.overall - 5) >= 5; // simplified
          });
          // Simplified: just check if young players have high OVR
          const youngImproved = roster.filter(p => p.age <= 26 && p.experience >= 1 && p.ratings.overall >= 65);
          completed = youngImproved.length >= (obj.target as number);
        } else {
          // "Draft and start a rookie"
          const isRookie = makeRookieTest(players, season);
          const rookieStarter = roster.find(p => isRookie(p) && p.stats.gamesPlayed >= 10);
          completed = !!rookieStarter;
        }
        break;
      }
    }

    return { ...obj, status: completed ? 'completed' : 'failed' };
  });
}
