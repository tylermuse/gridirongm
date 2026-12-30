/**
 * Player arcs: the story a player is in right now (Breakout, Contract Year,
 * Comeback, Last Ride, Slump, Rookie of the Year race).
 *
 * Pure and derived, like ./records and ./recordWatch: nothing is stored. Arcs
 * are recomputed from the save whenever they are shown, so they work on
 * existing saves and can never go stale.
 *
 * Production is compared with the same score the awards use
 * (`allLeagueScore`), so "top 10 at his position" here agrees with the
 * All-League voting.
 */

import type { LeagueState, Player, PlayerStats, Position } from '@/types';
import { allLeagueScore, droyScore } from './awards';
import { POSITION_AGING } from './development';
import { makeRookieTest } from './rookies';
import { accoladeFloor, accoladePremium, askCeiling, capInflationFactor, estimateSalary } from './salary';

export type ArcKind = 'royRace' | 'breakout' | 'comeback' | 'lastRide' | 'contractYear' | 'slump';

export interface Arc {
  kind: ArcKind;
  /** The pill: "Breakout". */
  label: string;
  emoji: string;
  /** One sentence saying why, for the tooltip and the player page. */
  detail: string;
  /** Tailwind classes for the pill. */
  className: string;
  /** How much of a story it is (higher leads). */
  weight: number;
}

export type ArcState = Pick<LeagueState, 'season' | 'players' | 'teams'> & {
  phase?: LeagueState['phase'];
};

/* ─── Tunables ─── */

/** Breakout: this young or younger. */
export const BREAKOUT_MAX_AGE = 25;
/** Breakout: an overall jump of at least this since last season ended. */
export const BREAKOUT_OVR_JUMP = 6;
/** Breakout: top this-many at his position now… */
export const BREAKOUT_TOP = 10;
/** …after finishing outside the top this-many last season. */
export const BREAKOUT_FROM_OUTSIDE = 32;
/** Comeback: he missed at least this many games last season. */
export const COMEBACK_GAMES_MISSED = 6;
/** Slump: producing under this share of his usual per-game output. */
export const SLUMP_SHARE = 0.65;
/** Games this season before production says anything. */
export const MIN_GAMES = 4;
/** A regular season's games, for "how many did he miss". */
const SEASON_GAMES = 17;
/** Positions whose box score says how they are playing. */
const PRODUCTION_POSITIONS = new Set<Position>(['QB', 'RB', 'WR', 'TE', 'DL', 'LB', 'CB', 'S']);
const STAR_AWARDS = new Set(['MVP', 'Offensive POY', 'Defensive POY', 'All-League 1st Team', 'All-League 2nd Team']);

const STYLE: Record<ArcKind, Pick<Arc, 'label' | 'emoji' | 'className' | 'weight'>> = {
  royRace: { label: 'ROY Race', emoji: '🌟', className: 'bg-violet-100 text-violet-700', weight: 9 },
  breakout: { label: 'Breakout', emoji: '🚀', className: 'bg-green-100 text-green-700', weight: 8 },
  comeback: { label: 'Comeback', emoji: '💪', className: 'bg-sky-100 text-sky-700', weight: 7 },
  lastRide: { label: 'Last Ride', emoji: '🌅', className: 'bg-amber-100 text-amber-800', weight: 6 },
  contractYear: { label: 'Contract Year', emoji: '💰', className: 'bg-slate-100 text-slate-700', weight: 4 },
  slump: { label: 'Slump', emoji: '📉', className: 'bg-red-100 text-red-700', weight: 5 },
};

const IN_SEASON = new Set(['preseason', 'regular', 'playoffs']);
const money = (m: number) => `$${(Math.round(m * 10) / 10).toFixed(1).replace(/\.0$/, '')}M`;
const ordinal = (n: number) => {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
};

/** The box-score part of the awards score, without the overall rating. */
function production(p: Player, stats: PlayerStats): number {
  return (allLeagueScore({ ...p, stats }) - p.ratings.overall * 0.2) / 0.8;
}

const lastSeasonLine = (p: Player, season: number) => p.seasonLog?.find(l => l.season === season - 1)?.stats;

/**
 * Everything arcs need from the rest of the league, worked out once: where
 * each player ranks at his position this season and last, who the rookie
 * award front-runners are, and who starts.
 */
export interface ArcContext {
  season: number;
  phase?: LeagueState['phase'];
  capInflation: number;
  /** 1-based rank at his position this season, by the awards score. */
  rankNow: Map<string, number>;
  /** The same for last season, from the season log. */
  rankLast: Map<string, number>;
  /** How many players at each position had a ranked season last year. */
  rankedLast: Map<Position, number>;
  /** Rookie-award standing (1 to 3) and which award. */
  royRace: Map<string, { place: number; award: 'Offensive' | 'Defensive' }>;
  starters: Set<string>;
}

function rankBy(players: Player[], score: (p: Player) => number): Map<string, number> {
  const byPos = new Map<Position, { id: string; score: number }[]>();
  for (const p of players) {
    const list = byPos.get(p.position) ?? [];
    list.push({ id: p.id, score: score(p) });
    byPos.set(p.position, list);
  }
  const out = new Map<string, number>();
  for (const list of byPos.values()) {
    list.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
    list.forEach((e, i) => out.set(e.id, i + 1));
  }
  return out;
}

/** Starter slots by position: top of the depth chart (the same counts the Spotlight storylines use). */
const STARTER_SLOTS: Partial<Record<Position, number>> = { OL: 5, WR: 3, CB: 3, DL: 3, LB: 2, S: 2 };

export function arcContext(state: ArcState): ArcContext {
  const { season } = state;
  const active = state.players.filter(p => !p.retired && p.teamId);

  const playing = active.filter(p => (p.stats?.gamesPlayed ?? 0) >= MIN_GAMES && PRODUCTION_POSITIONS.has(p.position));
  const rankNow = rankBy(playing, p => allLeagueScore(p));

  // Last season, from the log. A player needs half a season to be ranked.
  const lastYear = state.players
    .filter(p => PRODUCTION_POSITIONS.has(p.position))
    .map(p => ({ p, line: lastSeasonLine(p, season) }))
    .filter((e): e is { p: Player; line: PlayerStats } => !!e.line && e.line.gamesPlayed >= 8);
  const lastLines = new Map(lastYear.map(e => [e.p.id, e.line]));
  const rankLast = rankBy(lastYear.map(e => e.p), p => production(p, lastLines.get(p.id)!));
  const rankedLast = new Map<Position, number>();
  for (const e of lastYear) rankedLast.set(e.p.position, (rankedLast.get(e.p.position) ?? 0) + 1);

  // Rookie awards: the same pools and scores as the season awards.
  const royRace: ArcContext['royRace'] = new Map();
  const isRookie = makeRookieTest(state.players, season);
  const rookies = active.filter(p => (p.stats?.gamesPlayed ?? 0) >= MIN_GAMES && isRookie(p));
  const top3 = (pool: Player[], score: (p: Player) => number, award: 'Offensive' | 'Defensive') => {
    pool.map(p => ({ p, s: score(p) })).sort((a, b) => b.s - a.s || a.p.id.localeCompare(b.p.id)).slice(0, 3)
      .forEach((e, i) => royRace.set(e.p.id, { place: i + 1, award }));
  };
  top3(rookies.filter(p => ['QB', 'RB', 'WR', 'TE', 'OL'].includes(p.position)), allLeagueScore, 'Offensive');
  top3(rookies.filter(p => ['DL', 'LB', 'CB', 'S'].includes(p.position)), droyScore, 'Defensive');

  const starters = new Set<string>();
  for (const team of state.teams) {
    for (const [pos, ids] of Object.entries(team.depthChart ?? {})) {
      (ids as string[]).slice(0, STARTER_SLOTS[pos as Position] ?? 1).forEach(id => starters.add(id));
    }
  }

  const cap = state.teams[0]?.salaryCap;
  return {
    season, phase: state.phase, capInflation: cap ? capInflationFactor(cap) : 1,
    rankNow, rankLast, rankedLast, royRace, starters,
  };
}

/** The chance the retirement roll takes him this offseason (the rollover's own formula), 0 when he is too young. */
export function retirementChance(p: Pick<Player, 'age' | 'position'>): number {
  const aging = POSITION_AGING[p.position];
  const retireAge = aging?.retireAge ?? 35;
  if (p.age < retireAge) return 0;
  return Math.min(0.9, (aging?.retireRate ?? 0.1) + (p.age - retireAge) * 0.12);
}

/**
 * What he is likely to ask for on a new deal, per year: the market value the
 * re-signing and extension asks both start from (awards included, capped at
 * the position ceiling). The real ask moves a little with mood and the team's
 * record, so this is "about".
 */
export function expectedAsk(p: Player, ctx: Pick<ArcContext, 'season' | 'capInflation'>): number {
  const ci = ctx.capInflation;
  const base = estimateSalary(p.ratings.overall, p.position, p.age, p.potential, ci, p.subPosition);
  return Math.max(
    base,
    accoladeFloor(p.awards, p.position, ctx.season, ci),
    Math.min(base * accoladePremium(p.awards, ctx.season), askCeiling(p.position, ci)),
  );
}

const arc = (kind: ArcKind, detail: string): Arc => ({ kind, detail, ...STYLE[kind] });

/**
 * The arcs a player is in, biggest first. Pass a context from `arcContext`
 * when asking about many players; without one it is built for this call.
 */
export function playerArcs(player: Player, state: ArcState, context?: ArcContext): Arc[] {
  if (player.retired || !player.teamId) return [];
  const ctx = context ?? arcContext(state);
  const { season } = ctx;
  const inSeason = !ctx.phase || IN_SEASON.has(ctx.phase);
  const arcs: Arc[] = [];
  const games = player.stats?.gamesPlayed ?? 0;
  const tracked = PRODUCTION_POSITIONS.has(player.position);
  const last = lastSeasonLine(player, season);
  const rankNow = ctx.rankNow.get(player.id);
  const rankLast = ctx.rankLast.get(player.id);
  const starter = ctx.starters.has(player.id);

  // Rookie of the Year race.
  const roy = ctx.royRace.get(player.id);
  if (roy) {
    arcs.push(arc('royRace', roy.place === 1
      ? `Leading the ${roy.award} Rookie of the Year race.`
      : `${ordinal(roy.place)} in the ${roy.award} Rookie of the Year race.`));
  }

  // Breakout: young, and a big step up from last season.
  if (player.age <= BREAKOUT_MAX_AGE && games >= MIN_GAMES && !roy) {
    const endOfLast = player.ratingHistory?.find(r => r.season === season - 1)?.overall;
    const jump = endOfLast != null ? player.ratings.overall - endOfLast : 0;
    const wasOutside = last != null && (rankLast == null || rankLast > BREAKOUT_FROM_OUTSIDE);
    if (tracked && rankNow != null && rankNow <= BREAKOUT_TOP && wasOutside) {
      arcs.push(arc('breakout', rankLast != null
        ? `${ordinal(rankNow)} among ${player.position}s this season after finishing ${ordinal(rankLast)} last year.`
        : `${ordinal(rankNow)} among ${player.position}s this season after barely playing last year.`));
    } else if (jump >= BREAKOUT_OVR_JUMP) {
      arcs.push(arc('breakout', `Up ${jump} overall since last season, to ${player.ratings.overall}.`));
    }
  }

  // Comeback: lost most of last season, and is back in the lineup.
  if (last && SEASON_GAMES - last.gamesPlayed >= COMEBACK_GAMES_MISSED && games >= MIN_GAMES && starter && !player.injury) {
    // He was a regular before the lost season, so it was time missed and not a year on the bench.
    const before = player.seasonLog?.find(l => l.season === season - 2)?.stats;
    const wasRegular = before ? before.gamesPlayed >= 12 : (player.experience ?? 0) >= 3;
    if (wasRegular) {
      const missed = SEASON_GAMES - last.gamesPlayed;
      arcs.push(arc('comeback', `Missed ${missed} games last season and is back starting.`));
    }
  }

  // Last Ride: old enough that the retirement roll applies to him this offseason.
  const retire = retirementChance(player);
  if (retire > 0 && inSeason) {
    arcs.push(arc('lastRide', `${player.age} years old. About a ${Math.round(retire * 100)}% chance this is his last season.`));
  }

  // Slump: a proven star producing well under his usual.
  if (tracked && games >= MIN_GAMES && last && last.gamesPlayed >= 8) {
    const proven = (player.awards ?? []).some(a => STAR_AWARDS.has(a.award) && a.season < season) || (rankLast != null && rankLast <= 5);
    const usual = production(player, last) / last.gamesPlayed;
    const now = production(player, player.stats) / games;
    if (proven && usual > 0 && now < usual * SLUMP_SHARE) {
      arcs.push(arc('slump', `Producing ${Math.round((now / usual) * 100)}% of what he did per game last season.`));
    }
  }

  // Contract Year: the last season of his deal, for players worth the conversation.
  if (inSeason && player.contract?.yearsLeft === 1 && (starter || player.contract.salary >= 5)) {
    arcs.push(arc('contractYear', `Final year of his deal. Expect him to ask for about ${money(expectedAsk(player, ctx))} a year.`));
  }

  return arcs.sort((a, b) => b.weight - a.weight);
}

export interface PlayerWithArcs { player: Player; arcs: Arc[] }

/** Every player on a team who is in an arc, biggest story first. */
export function teamArcs(state: ArcState, teamId: string, context?: ArcContext): PlayerWithArcs[] {
  const ctx = context ?? arcContext(state);
  return state.players
    .filter(p => p.teamId === teamId && !p.retired)
    .map(player => ({ player, arcs: playerArcs(player, state, ctx) }))
    .filter(e => e.arcs.length > 0)
    .sort((a, b) => b.arcs[0].weight - a.arcs[0].weight
      || b.player.ratings.overall - a.player.ratings.overall
      || a.player.id.localeCompare(b.player.id));
}
