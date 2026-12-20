/**
 * What the live viewer's game-over card says (components/live/GameOverCard.tsx).
 *
 * Pure: built from the final score, the box score and the running score the
 * viewer already replayed, so it can be unit-tested (tests/unit/hoops-gameOver.test.ts)
 * and never disagrees with the header. No React, no store, relative imports only.
 */
import type { BasketballStats } from '@bs/sport-basketball';

export type GameOverSide = 'home' | 'away';

export interface GameOverTeam {
  id: string;
  abbreviation: string;
  /** Current roster. Box lines carry no team id, so players are attributed this way (same as the box score page). */
  playerIds: string[];
}

export interface GameOverInput {
  home: GameOverTeam;
  away: GameOverTeam;
  finalScore: { home: number; away: number };
  /** Last period played: 4 = regulation, 5 = OT, 6 = 2OT… */
  lastPeriod: number;
  /** The user's team, or null when there is none. A game it isn't in gets the neutral card. */
  userTeamId: string | null;
  boxScores: Record<string, Partial<BasketballStats> | undefined>;
  players: Record<string, { firstName: string; lastName: string } | undefined>;
  /** Running score after each play, in order (the viewer's events). Optional: without it the card falls back to a team stat. */
  flow?: { home: number; away: number }[];
}

export interface GameOverPerformer {
  playerId: string;
  /** "N. Jokic" */
  name: string;
  side: GameOverSide;
  teamAbbr: string;
  /** "31 PTS, 14 REB, 9 AST" */
  line: string;
}

export interface GameOverStat { label: string; value: string }

export interface GameOverSummary {
  /** 'win' / 'loss' are from the user's side; 'neutral' when the user's team didn't play. */
  kind: 'win' | 'loss' | 'neutral';
  /** "Victory", "Defeat" or "Final" */
  word: 'Victory' | 'Defeat' | 'Final';
  /** "OT", "2OT"… or null in regulation */
  overtime: string | null;
  /** The word with overtime noted: "Victory in OT", "Defeat in 2OT", "Final/OT" */
  headline: string;
  score: { home: number; away: number };
  winner: GameOverSide | null;
  userSide: GameOverSide | null;
  margin: number;
  topPerformer: GameOverPerformer | null;
  stat: GameOverStat | null;
}

/** Comeback worth calling out: the winner trailed by at least this many. */
export const COMEBACK_MIN = 10;
/** A back-and-forth game: at least this many lead changes. */
export const LEAD_CHANGES_MIN = 10;

const n = (v: number | undefined): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** "OT" for one overtime, "2OT" for two… null in regulation. Matches the viewer header. */
export function overtimeLabel(lastPeriod: number): string | null {
  if (lastPeriod <= 4) return null;
  return lastPeriod === 5 ? 'OT' : `${lastPeriod - 4}OT`;
}

/** Hollinger game score: one number for "who had the best night" from a box line. */
export function gameScore(s: Partial<BasketballStats>): number {
  const orb = n(s.offensiveRebounds), drb = n(s.defensiveRebounds);
  // A line with only a rebound total (no offensive/defensive split) still gets credit for its boards.
  const boards = orb + drb > 0 ? 0.7 * orb + 0.3 * drb : 0.4 * n(s.totalRebounds);
  return n(s.points) + 0.4 * n(s.fieldGoalsMade) - 0.7 * n(s.fieldGoalsAttempted)
    - 0.4 * (n(s.freeThrowsAttempted) - n(s.freeThrowsMade))
    + boards + n(s.steals) + 0.7 * n(s.assists) + 0.7 * n(s.blocks)
    - 0.4 * n(s.personalFouls) - n(s.turnovers);
}

/** "31 PTS, 14 REB, 9 AST" (boards and assists only when he had some; steals or blocks when they stand out). */
export function performerLine(s: Partial<BasketballStats>): string {
  const reb = n(s.totalRebounds) || n(s.offensiveRebounds) + n(s.defensiveRebounds);
  const parts = [`${n(s.points)} PTS`];
  if (reb > 0) parts.push(`${reb} REB`);
  if (n(s.assists) > 0) parts.push(`${n(s.assists)} AST`);
  if (n(s.steals) >= 3) parts.push(`${n(s.steals)} STL`);
  if (n(s.blocks) >= 3) parts.push(`${n(s.blocks)} BLK`);
  return parts.join(', ');
}

/** The best line of the game, either team. Ties go to the winning side, then to points. */
export function pickTopPerformer(input: Pick<GameOverInput, 'home' | 'away' | 'boxScores' | 'players'>, winner: GameOverSide | null): GameOverPerformer | null {
  let best: { id: string; side: GameOverSide; s: Partial<BasketballStats>; gs: number } | null = null;
  const seen = new Set<string>();
  for (const side of ['home', 'away'] as const) {
    for (const id of input[side].playerIds) {
      const s = input.boxScores[id];
      if (!s || seen.has(id) || !input.players[id]) continue;
      seen.add(id);
      const played = n(s.minutes) > 0 || n(s.points) > 0 || n(s.totalRebounds) > 0 || n(s.assists) > 0;
      if (!played) continue;
      const gs = gameScore(s);
      const better = !best
        || gs > best.gs
        || (gs === best.gs && side === winner && best.side !== winner)
        || (gs === best.gs && side === best.side && n(s.points) > n(best.s.points));
      if (better) best = { id, side, s, gs };
    }
  }
  if (!best) return null;
  const p = input.players[best.id]!;
  return {
    playerId: best.id,
    name: `${p.firstName ? `${p.firstName[0]}. ` : ''}${p.lastName}`,
    side: best.side,
    teamAbbr: input[best.side].abbreviation,
    line: performerLine(best.s),
  };
}

/** Largest lead, largest deficit and lead changes for `side`, from the running score. */
export function flowFacts(flow: { home: number; away: number }[], side: GameOverSide): { maxLead: number; maxDeficit: number; leadChanges: number } {
  let maxLead = 0, maxDeficit = 0, leadChanges = 0, leader = 0;
  for (const f of flow) {
    const d = side === 'home' ? f.home - f.away : f.away - f.home;
    if (d > maxLead) maxLead = d;
    if (-d > maxDeficit) maxDeficit = -d;
    const now = Math.sign(d);
    if (now !== 0) { if (leader !== 0 && now !== leader) leadChanges++; leader = now; }
  }
  return { maxLead, maxDeficit, leadChanges };
}

interface TeamTotals { fgm: number; fga: number; reb: number; tov: number; tpm: number }

function teamTotals(team: GameOverTeam, boxScores: GameOverInput['boxScores']): TeamTotals {
  const t: TeamTotals = { fgm: 0, fga: 0, reb: 0, tov: 0, tpm: 0 };
  for (const id of new Set(team.playerIds)) {
    const s = boxScores[id]; if (!s) continue;
    t.fgm += n(s.fieldGoalsMade); t.fga += n(s.fieldGoalsAttempted);
    t.reb += n(s.totalRebounds) || n(s.offensiveRebounds) + n(s.defensiveRebounds);
    t.tov += n(s.turnovers); t.tpm += n(s.threePointsMade);
  }
  return t;
}

/** The team stat where the winner's edge was biggest (used when there is no running score to read a lead from). */
export function pickTeamStat(input: Pick<GameOverInput, 'home' | 'away' | 'boxScores'>, winner: GameOverSide): GameOverStat | null {
  const loser: GameOverSide = winner === 'home' ? 'away' : 'home';
  const w = teamTotals(input[winner], input.boxScores), l = teamTotals(input[loser], input.boxScores);
  if (w.fga === 0 || l.fga === 0) return null;
  const wa = input[winner].abbreviation, la = input[loser].abbreviation;
  const pct = (t: TeamTotals) => Math.round((t.fgm / t.fga) * 100);
  // Each edge in rough "points of margin it explains", so they can be compared.
  const options: { edge: number; stat: GameOverStat }[] = [
    { edge: (pct(w) - pct(l)) * 0.9, stat: { label: 'Shooting', value: `${wa} ${pct(w)}% FG, ${la} ${pct(l)}%` } },
    { edge: (w.reb - l.reb) * 0.7, stat: { label: 'Rebounds', value: `${wa} ${w.reb}, ${la} ${l.reb}` } },
    { edge: (l.tov - w.tov) * 1.1, stat: { label: 'Turnovers', value: `${wa} ${w.tov}, ${la} ${l.tov}` } },
    { edge: (w.tpm - l.tpm) * 1.5, stat: { label: 'Threes made', value: `${wa} ${w.tpm}, ${la} ${l.tpm}` } },
  ];
  // First option wins a tie, so shooting is the default when nothing separates the teams.
  return options.reduce((a, b) => (b.edge > a.edge ? b : a)).stat;
}

/** One line that tells the story: a comeback, a see-saw, the largest lead, else a team stat. */
export function pickStat(input: GameOverInput, winner: GameOverSide | null): GameOverStat | null {
  if (!winner) return null;
  const abbr = input[winner].abbreviation;
  if (input.flow && input.flow.length > 0) {
    const f = flowFacts(input.flow, winner);
    if (f.maxDeficit >= COMEBACK_MIN) return { label: 'Comeback', value: `${abbr} trailed by ${f.maxDeficit}` };
    if (f.leadChanges >= LEAD_CHANGES_MIN) return { label: 'Lead changes', value: String(f.leadChanges) };
    if (f.maxLead > 0) return { label: 'Largest lead', value: `${abbr} by ${f.maxLead}` };
  }
  return pickTeamStat(input, winner);
}

export function buildGameOverSummary(input: GameOverInput): GameOverSummary {
  const { home, away, finalScore, userTeamId } = input;
  const winner: GameOverSide | null = finalScore.home > finalScore.away ? 'home' : finalScore.away > finalScore.home ? 'away' : null;
  const userSide: GameOverSide | null = userTeamId && userTeamId === home.id ? 'home' : userTeamId && userTeamId === away.id ? 'away' : null;
  // A level score can't be a win or a loss (it shouldn't happen: tied games go to overtime), so it reads as a plain final.
  const kind: GameOverSummary['kind'] = !userSide || !winner ? 'neutral' : userSide === winner ? 'win' : 'loss';
  const word: GameOverSummary['word'] = kind === 'win' ? 'Victory' : kind === 'loss' ? 'Defeat' : 'Final';
  const overtime = overtimeLabel(input.lastPeriod);
  const headline = !overtime ? word : kind === 'neutral' ? `${word}/${overtime}` : `${word} in ${overtime}`;
  return {
    kind, word, overtime, headline,
    score: { home: finalScore.home, away: finalScore.away },
    winner, userSide,
    margin: Math.abs(finalScore.home - finalScore.away),
    topPerformer: pickTopPerformer(input, winner),
    stat: pickStat(input, winner),
  };
}
