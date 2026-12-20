/**
 * What a team has locked up in its conference, whatever happens from here.
 *
 * This is the strict version the celebration cards use. The standings tags in
 * ./clinch.ts treat a rival who can only tie as already beaten, which is fine
 * for a small letter next to a team name but not for a card that says
 * "CLINCHED": a tie goes to head-to-head and the other tiebreakers, and those
 * can still go either way. Here a team has clinched a top-N finish only when
 * fewer than N conference rivals can still finish level with it or better.
 *
 * Worst case for the team: it loses every game it has left, so its final win
 * total and win percentage are its floor. Best case for a rival: it wins every
 * game it has left. A rival "can reach" the team when its best case is at
 * least the team's floor, on wins or on win percentage (seeding sorts by
 * percentage, and the two only differ when teams play different numbers of
 * games). Rivals that cannot reach the team cannot pass it or tie it, so no
 * tiebreaker is involved for them.
 *
 *   worst rank = 1 + rivals that can still reach the team
 *
 * Once every regular-season game is played there is nothing left to assume,
 * so the rank is the real seeding (lib/playoffs/seeding, tiebreakers and all).
 *
 * Pure. Reads results from `league.games`, not from team records.
 */

import type { BaseLeagueState } from '@bs/core/adapter';
import type { BasketballRatings, BasketballStats, BasketballTeam } from '@bs/sport-basketball';
import { seedConferences } from '../playoffs/seeding';

type LeagueState = BaseLeagueState<BasketballRatings, BasketballStats>;

/** Seeds 1-6 skip the play-in. */
export const PLAYOFF_SPOTS = 6;
/** Seeds 7-10 play in. */
export const PLAY_IN_SPOTS = 10;

export interface ConferenceOutlook {
  conference: string;
  /** Teams in the conference, this one included. */
  size: number;
  wins: number;
  losses: number;
  /** Regular-season games this team has left. */
  remaining: number;
  /** The lowest this team can finish in its conference (1 = top). */
  worstRank: number;
}

export interface ClinchedSpots {
  /** Guaranteed a top-10 finish: at least a play-in game. */
  playIn: boolean;
  /** Guaranteed a top-6 finish: in the playoffs without the play-in. */
  playoff: boolean;
  /** Guaranteed the conference's top seed. */
  topSeed: boolean;
}

export const NOTHING_CLINCHED: ClinchedSpots = { playIn: false, playoff: false, topSeed: false };

interface Tally { wins: number; losses: number; remaining: number }

function conferenceOf(team: { sportData: unknown }): string | null {
  const c = (team.sportData as { conference?: unknown } | undefined)?.conference;
  return typeof c === 'string' && c ? c : null;
}

/**
 * The team's record and worst possible conference finish.
 *
 * `throughDay` looks at the season as it stood at the end of that day: games
 * played later count as still to play. Null when the team is not in the league
 * or has no conference.
 */
export function conferenceOutlook(league: LeagueState, teamId: string, throughDay?: number): ConferenceOutlook | null {
  const teams = league.teams as BasketballTeam[];
  const me = teams.find(t => t.id === teamId);
  const conference = me ? conferenceOf(me) : null;
  if (!me || !conference) return null;

  const tally = new Map<string, Tally>();
  for (const t of teams) tally.set(t.id, { wins: 0, losses: 0, remaining: 0 });
  let gamesLeft = 0;
  for (const g of league.games) {
    const sd = g.sportData as { isPlayoff?: boolean; dayOfSeason?: number } | undefined;
    if (sd?.isPlayoff) continue;
    const home = tally.get(g.homeTeamId);
    const away = tally.get(g.awayTeamId);
    if (!home || !away) continue;
    const day = typeof sd?.dayOfSeason === 'number' ? sd.dayOfSeason : Infinity;
    const counts = g.status === 'played' && !!g.finalScore && (throughDay === undefined || day <= throughDay);
    if (!counts) {
      home.remaining += 1;
      away.remaining += 1;
      gamesLeft += 1;
      continue;
    }
    if (g.finalScore!.home > g.finalScore!.away) { home.wins += 1; away.losses += 1; }
    else { away.wins += 1; home.losses += 1; }
  }

  const mine = tally.get(teamId)!;
  const rivals = teams.filter(t => t.id !== teamId && conferenceOf(t) === conference);
  const base = { conference, size: rivals.length + 1, wins: mine.wins, losses: mine.losses, remaining: mine.remaining };

  // Season over: the real seeding, tiebreakers included. It lists the top 10
  // of the two conferences the bracket knows; anyone else finished below that.
  if (gamesLeft === 0) {
    // No results at all (the offseason, before a schedule exists) is not a finish.
    if (mine.wins + mine.losses === 0) return { ...base, worstRank: base.size };
    const seeded = conference === 'Eastern' || conference === 'Western' ? seedConferences(league)[conference] : [];
    const at = seeded.indexOf(me.id);
    return { ...base, worstRank: at >= 0 ? at + 1 : base.size };
  }

  const total = (t: Tally) => t.wins + t.losses + t.remaining;
  const floorWins = mine.wins;
  const floorPct = total(mine) > 0 ? mine.wins / total(mine) : 0;
  let canReach = 0;
  for (const r of rivals) {
    const t = tally.get(r.id)!;
    const bestWins = t.wins + t.remaining;
    const bestPct = total(t) > 0 ? bestWins / total(t) : 1;
    if (bestWins >= floorWins || bestPct >= floorPct) canReach += 1;
  }
  return { ...base, worstRank: 1 + canReach };
}

/** What the team is guaranteed, from its worst possible finish. */
export function spotsFromOutlook(outlook: ConferenceOutlook | null): ClinchedSpots {
  if (!outlook) return NOTHING_CLINCHED;
  // A top-N finish means nothing in a conference of N teams or fewer.
  const top = (n: number) => outlook.size > n && outlook.worstRank <= n;
  return { playIn: top(PLAY_IN_SPOTS), playoff: top(PLAYOFF_SPOTS), topSeed: top(1) };
}

export function clinchedSpots(league: LeagueState, teamId: string, throughDay?: number): ClinchedSpots {
  return spotsFromOutlook(conferenceOutlook(league, teamId, throughDay));
}
