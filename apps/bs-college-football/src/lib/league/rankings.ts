/**
 * Rankings (docs/college/NEXT-BUILD.md section 5.3). Pure, and computed from
 * the league whenever they are needed: nothing here is saved.
 *
 * - Power rating: how many points better than an average team a program has
 *   played, from every result with the margin capped and home field taken
 *   out. Early in the season it is blended with a preseason rating built from
 *   the roster.
 * - The Top 25 poll: power rating plus winning, with a drop for each loss that
 *   is bigger the worse the team that beat you.
 * - The committee ranking, from week 10: record, strength of schedule, power
 *   rating and conference titles, then head-to-head between neighbours.
 */
import { POSITIONS } from '@bs/sport-football/types';
import {
  COMMITTEE_FROM_WEEK, COMMITTEE_WEIGHTS, PRESEASON_FADE_WEEKS, PRESEASON_POINTS_PER_OVR, RATING_HOME_FIELD, RATING_MARGIN_CAP,
} from './tuning';
import type { CollegePlayer, Game, LeagueState, Program } from './types';

const STARTERS: Record<string, number> = { QB: 1, RB: 1, WR: 3, TE: 1, OL: 5, DL: 4, LB: 3, CB: 2, S: 2 };

function starterOvr(program: Program, playersById: Map<string, CollegePlayer>): number {
  let sum = 0, n = 0;
  for (const position of POSITIONS) for (const id of (program.depthChart[position] ?? []).slice(0, STARTERS[position] ?? 0)) {
    const p = playersById.get(id);
    if (p) { sum += p.ratings.overall; n++; }
  }
  return n ? sum / n : 0;
}

export interface Rankings {
  /** Every program, best first. */
  order: string[];
  /** Program id to its place, 1 for the best. */
  rank: Map<string, number>;
  /** Points better than an average team. */
  power: Map<string, number>;
  /** Average power rating of the opponents played so far. */
  schedule: Map<string, number>;
  /** Which ranking this is. */
  kind: 'poll' | 'committee';
}

export interface RankingOptions {
  playersById?: Map<string, CollegePlayer>;
  /** Conference champions, once known: program ids. */
  champions?: string[];
  /** Force the committee ranking (the final ranking is always the committee's). */
  committee?: boolean;
}

export function rankPrograms(state: LeagueState, options: RankingOptions = {}): Rankings {
  const { meta, programs } = state;
  const playersById = options.playersById ?? new Map(state.players.map(p => [p.id, p]));
  const ids = programs.map(p => p.id);
  const games = state.games.filter(g => g.season === meta.season && g.played);
  const byTeam = new Map<string, Game[]>(ids.map(id => [id, []]));
  for (const g of games) { byTeam.get(g.homeId)?.push(g); byTeam.get(g.awayId)?.push(g); }

  // Preseason: the roster, relative to the league.
  const ovr = new Map(programs.map(p => [p.id, starterOvr(p, playersById)]));
  const meanOvr = [...ovr.values()].reduce((a, b) => a + b, 0) / Math.max(1, ovr.size);
  const preseason = new Map(ids.map(id => [id, (ovr.get(id)! - meanOvr) * PRESEASON_POINTS_PER_OVR]));

  // Results: each team's rating is its average capped margin, home field removed, plus the opponent's rating.
  let results = new Map(ids.map(id => [id, 0]));
  for (let pass = 0; pass < 40; pass++) {
    const next = new Map<string, number>();
    for (const id of ids) {
      const mine = byTeam.get(id)!;
      if (!mine.length) { next.set(id, 0); continue; }
      let sum = 0;
      for (const g of mine) {
        const home = g.homeId === id;
        let margin = (home ? g.homeScore - g.awayScore : g.awayScore - g.homeScore) - (g.neutral ? 0 : home ? RATING_HOME_FIELD : -RATING_HOME_FIELD);
        margin = Math.max(-RATING_MARGIN_CAP, Math.min(RATING_MARGIN_CAP, margin));
        sum += margin + results.get(home ? g.awayId : g.homeId)!;
      }
      next.set(id, sum / mine.length);
    }
    const mean = [...next.values()].reduce((a, b) => a + b, 0) / ids.length;
    for (const id of ids) next.set(id, next.get(id)! - mean);
    results = next;
  }
  const fade = Math.max(0, 1 - meta.week / PRESEASON_FADE_WEEKS);
  const power = new Map(ids.map(id => [id, byTeam.get(id)!.length ? fade * preseason.get(id)! + (1 - fade) * results.get(id)! : preseason.get(id)!]));

  const wins = new Map<string, number>(), losses = new Map<string, number>(), schedule = new Map<string, number>();
  for (const id of ids) {
    let w = 0, l = 0, opp = 0;
    for (const g of byTeam.get(id)!) {
      const home = g.homeId === id;
      if ((home ? g.homeScore : g.awayScore) > (home ? g.awayScore : g.homeScore)) w++; else l++;
      opp += power.get(home ? g.awayId : g.homeId)!;
    }
    wins.set(id, w); losses.set(id, l); schedule.set(id, w + l ? opp / (w + l) : 0);
  }
  const pct = (id: string) => { const n = wins.get(id)! + losses.get(id)!; return n ? wins.get(id)! / n : 0; };
  const beat = (a: string, b: string) => byTeam.get(a)!.some(g => (g.homeId === a && g.awayId === b && g.homeScore > g.awayScore) || (g.awayId === a && g.homeId === b && g.awayScore > g.homeScore));

  const committee = options.committee ?? meta.week >= COMMITTEE_FROM_WEEK;
  const score = new Map<string, number>();
  if (!committee) {
    for (const id of ids) {
      let drop = 0;
      for (const g of byTeam.get(id)!) {
        const home = g.homeId === id;
        if ((home ? g.homeScore : g.awayScore) > (home ? g.awayScore : g.homeScore)) continue;
        // Losing to a much worse team costs more.
        drop += 1.5 + Math.max(0, Math.min(4, (power.get(id)! - power.get(home ? g.awayId : g.homeId)!) / 5));
      }
      score.set(id, power.get(id)! + 12 * pct(id) - drop);
    }
  } else {
    const z = (values: Map<string, number>) => {
      const xs = [...values.values()], mean = xs.reduce((a, b) => a + b, 0) / xs.length;
      const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / xs.length) || 1;
      return (id: string) => (values.get(id)! - mean) / sd;
    };
    const zRecord = z(new Map(ids.map(id => [id, pct(id)]))), zSchedule = z(schedule), zPower = z(power);
    const champions = new Set(options.champions ?? []);
    for (const id of ids) {
      score.set(id, COMMITTEE_WEIGHTS.record * zRecord(id) + COMMITTEE_WEIGHTS.schedule * zSchedule(id) + COMMITTEE_WEIGHTS.power * zPower(id)
        + COMMITTEE_WEIGHTS.title * (champions.has(id) ? 2 : 0));
    }
  }
  const order = [...ids].sort((a, b) => score.get(b)! - score.get(a)! || a.localeCompare(b));
  if (committee) {
    // Head-to-head between neighbours: a team that beat the one just above it, with a record at least as good, moves up.
    for (let i = 0; i + 1 < order.length; i++) {
      const above = order[i], below = order[i + 1];
      if (beat(below, above) && !beat(above, below) && pct(below) >= pct(above)) { order[i] = below; order[i + 1] = above; i++; }
    }
  }
  return { order, rank: new Map(order.map((id, i) => [id, i + 1])), power, schedule, kind: committee ? 'committee' : 'poll' };
}
