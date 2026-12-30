/**
 * End-of-season awards (docs/college/NEXT-BUILD.md step 9). Generic names
 * only: no real trophy or bowl names until Tyler says otherwise.
 *
 * Scoring starts from BS Football's (src/lib/engine/awards.ts): production
 * for skill players, disruption for the front seven, ball production for
 * defensive backs, rating and games for linemen, with a lift for winning.
 */
import type { Position } from '@bs/sport-football/types';
import { isIndependent } from './tuning';
import type { AwardRow, CollegePlayer, LeaguePatch, LeagueState, PlayerSeasonStats } from './types';

export const PLAYER_OF_THE_YEAR = 'Player of the Year';
export const FINALIST = 'Player of the Year finalist';
export const FIRST_TEAM = 'All-America first team';
export const SECOND_TEAM = 'All-America second team';

const GROUPS: { name: string; positions: Position[] }[] = [
  { name: 'Quarterback', positions: ['QB'] }, { name: 'Running back', positions: ['RB'] }, { name: 'Receiver', positions: ['WR', 'TE'] },
  { name: 'Offensive lineman', positions: ['OL'] }, { name: 'Defensive lineman', positions: ['DL'] }, { name: 'Linebacker', positions: ['LB'] },
  { name: 'Defensive back', positions: ['CB', 'S'] }, { name: 'Kicker', positions: ['K'] }, { name: 'Punter', positions: ['P'] },
];
/** Players per position on an All-America team. */
const TEAM_SLOTS: Record<Position, number> = { QB: 1, RB: 2, WR: 3, TE: 1, OL: 5, DL: 4, LB: 3, CB: 2, S: 2, K: 1, P: 1 };
/** How much a position's best season counts toward Player of the Year. Quarterbacks and backs win it; a lineman never will. */
const POY_WEIGHT: Partial<Record<Position, number>> = { QB: 1.1, RB: 1, WR: 0.95, TE: 0.8, DL: 0.8, LB: 0.8, CB: 0.75, S: 0.75 };

const n = (v: number | undefined) => v ?? 0;

/** A season's worth for an award, on a scale that only compares players at the same position. */
export function awardScore(p: CollegePlayer, s: Partial<PlayerSeasonStats> | undefined, winPct: number): number {
  if (!s || !n(s.gamesPlayed)) return 0;
  let points: number;
  switch (p.position) {
    case 'QB': points = n(s.passTDs) * 6 + n(s.passYards) / 20 - n(s.interceptions) * 8 + n(s.rushTDs) * 6 + n(s.rushYards) / 25; break;
    case 'RB': points = n(s.rushYards) / 8 + n(s.rushTDs) * 8 + n(s.receptions) + n(s.receivingYards) / 15 + n(s.receivingTDs) * 6; break;
    case 'WR': case 'TE': points = n(s.receptions) * 1.5 + n(s.receivingYards) / 8 + n(s.receivingTDs) * 8; break;
    case 'DL': case 'LB': points = n(s.tackles) * 0.8 + n(s.sacks) * 12 + n(s.defensiveINTs) * 12 + n(s.tacklesForLoss) * 3 + n(s.forcedFumbles) * 5; break;
    case 'CB': case 'S': points = n(s.tackles) * 0.8 + n(s.defensiveINTs) * 14 + n(s.passDeflections) * 4 + n(s.forcedFumbles) * 5 + n(s.sacks) * 8; break;
    case 'OL': points = (p.ratings.overall - 40) * 2 + n(s.gamesPlayed) * 2 + Math.max(0, 20 - n(s.sacksAllowed)); break;
    case 'K': points = n(s.fieldGoalsMade) * 3 + n(s.extraPointsMade) - (n(s.fieldGoalAttempts) - n(s.fieldGoalsMade)) * 2; break;
    default: points = n(s.puntAttempts) >= 10 ? n(s.puntYards) / n(s.puntAttempts) : 0;
  }
  return points * (1 + 0.15 * winPct);
}

export interface AwardsResult { awards: AwardRow[]; patch: LeaguePatch }

/** Every player's season scored, grouped by position, and the Player of the Year order. Awards and the live race both read this. */
function scoreSeason(state: LeagueState) {
  const season = state.meta.season;
  const stats = new Map<string, PlayerSeasonStats>();
  for (const row of state.playerSeasonStats) if (row.season === season) stats.set(row.playerId, row);
  const winPct = new Map<string, number>();
  for (const s of state.standings) if (s.season === season) winPct.set(s.programId, s.wins + s.losses ? s.wins / (s.wins + s.losses) : 0);

  const scored = state.players
    .filter(p => p.teamId && stats.has(p.id))
    .map(p => ({ p, score: awardScore(p, stats.get(p.id), winPct.get(p.teamId!) ?? 0) }))
    .filter(x => x.score > 0);
  const byPosition = new Map<Position, typeof scored>();
  for (const x of scored) { if (!byPosition.has(x.p.position)) byPosition.set(x.p.position, []); byPosition.get(x.p.position)!.push(x); }
  for (const list of byPosition.values()) list.sort((a, b) => b.score - a.score || a.p.id.localeCompare(b.p.id));

  // Player of the Year: each player's season against the best at his position, weighted by position.
  const overall = scored
    .map(x => ({ p: x.p, value: (x.score / (byPosition.get(x.p.position)![0].score || 1)) * (POY_WEIGHT[x.p.position] ?? 0) * (1 + 0.1 * (winPct.get(x.p.teamId!) ?? 0)) }))
    .filter(x => x.value > 0)
    .sort((a, b) => b.value - a.value || a.p.id.localeCompare(b.p.id));
  return { stats, byPosition, overall };
}

export interface RaceEntry { player: CollegePlayer; score: number; stats: PlayerSeasonStats | undefined }
export interface AwardRace { title: string; note: string; entries: RaceEntry[] }

/** Who is ahead for the season's awards right now, best first. Reads only: the awards themselves are handed out by computeAwards. */
export function awardRaces(state: LeagueState, count = 10): AwardRace[] {
  const { stats, byPosition, overall } = scoreSeason(state);
  const entry = (player: CollegePlayer, score: number): RaceEntry => ({ player, score, stats: stats.get(player.id) });
  const races: AwardRace[] = [{ title: PLAYER_OF_THE_YEAR, note: 'The best season in the country', entries: overall.slice(0, count).map(x => entry(x.p, x.value)) }];
  for (const group of GROUPS) {
    if (group.positions.some(pos => pos === 'OL' || pos === 'K' || pos === 'P')) continue;
    const best = group.positions.flatMap(pos => byPosition.get(pos) ?? []).sort((a, b) => b.score - a.score || a.p.id.localeCompare(b.p.id));
    races.push({ title: `Best ${group.name.toLowerCase()}`, note: group.positions.join(' and '), entries: best.slice(0, 5).map(x => entry(x.p, x.score)) });
  }
  return races;
}

/** Works out the season's awards and records them on the winners. */
export function computeAwards(state: LeagueState): AwardsResult {
  const season = state.meta.season;
  const { byPosition, overall } = scoreSeason(state);
  const conferenceOf = new Map(state.programs.map(p => [p.id, p.conference]));

  const awards: AwardRow[] = [];
  const give = (award: string, p: CollegePlayer) => awards.push({ award, playerId: p.id, programId: p.teamId! });

  overall.slice(0, 5).forEach((x, i) => give(i === 0 ? PLAYER_OF_THE_YEAR : FINALIST, x.p));

  for (const group of GROUPS) {
    const best = group.positions.flatMap(pos => byPosition.get(pos) ?? []);
    // Receivers and tight ends, corners and safeties are scored the same way, so they compare directly.
    best.sort((a, b) => b.score - a.score || a.p.id.localeCompare(b.p.id));
    if (best[0]) give(`Best ${group.name.toLowerCase()}`, best[0].p);
  }
  for (const [position, slots] of Object.entries(TEAM_SLOTS) as [Position, number][]) {
    const list = byPosition.get(position) ?? [];
    list.slice(0, slots).forEach(x => give(FIRST_TEAM, x.p));
    list.slice(slots, slots * 2).forEach(x => give(SECOND_TEAM, x.p));
  }
  const seenConference = new Set<string>();
  for (const x of overall) {
    const conference = conferenceOf.get(x.p.teamId!)!;
    if (seenConference.has(conference) || isIndependent(conference)) continue;
    seenConference.add(conference);
    give(`${conference} Player of the Year`, x.p);
  }

  const won = new Map<string, string[]>();
  for (const a of awards) { if (!won.has(a.playerId)) won.set(a.playerId, []); won.get(a.playerId)!.push(a.award); }
  const players = state.players.filter(p => won.has(p.id)).map(p => ({ ...p, awards: [...(p.awards ?? []), ...won.get(p.id)!.map(award => ({ award, season }))] }));
  return { awards, patch: { players } };
}
