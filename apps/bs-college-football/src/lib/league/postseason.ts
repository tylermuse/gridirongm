/**
 * The postseason (docs/college/NEXT-BUILD.md step 9, formats in section 5.4):
 * conference title games, the playoff, bowl games, then awards.
 *
 * advancePostseason plays the next stage and returns a patch, the same way a
 * week does. Stage 0 is the title games; it also sets the final ranking and
 * the bracket. Each stage after that is one playoff round. The round that
 * leaves one team crowns the champion, hands out the awards and ends the
 * season.
 *
 * Standings are the regular season's: postseason games do not change them.
 */
import { computeAwards } from './awards';
import { mergePatches } from './patch';
import { rankPrograms } from './rankings';
import { rngFor } from './random';
import { healWeek, playGames } from './simWeek';
import { POWER_CONFERENCES, isIndependent } from './tuning';
import {
  REGULAR_SEASON_WEEKS,
  type Game, type LeagueMeta, type LeaguePatch, type LeagueState, type PlayoffFormatId, type PostseasonState, type Standing,
} from './types';

export interface PlayoffFormat {
  id: PlayoffFormatId;
  /** Teams in the bracket. */
  field: number;
  /** Top seeds that skip the first round. */
  byes: number;
  /** Rounds played at the better seed's stadium. Later rounds are at neutral sites. */
  homeRounds: number[];
  /** Conferences whose champion is in automatically. */
  autoBidConferences: readonly string[];
  /** The Group of 6 bid goes to the highest-ranked champion, or to the highest-ranked team whether champion or not. */
  groupOfSixBid: 'champion' | 'team';
  /** Programs that are in if the final ranking has them this high. */
  guaranteedIfRanked: { programId: string; within: number }[];
  /** Which conferences decide their champion in a title game. */
  titleGames: 'all' | 'groupOfSix';
  roundNames: string[];
}

export const PLAYOFF_FORMATS: Record<PlayoffFormatId, PlayoffFormat> = {
  cfp12: {
    id: 'cfp12', field: 12, byes: 4, homeRounds: [1], autoBidConferences: POWER_CONFERENCES, groupOfSixBid: 'champion',
    guaranteedIfRanked: [{ programId: 'nd', within: 12 }], titleGames: 'all',
    roundNames: ['First round', 'Quarterfinal', 'Semifinal', 'National championship'],
  },
  cfp24: {
    id: 'cfp24', field: 24, byes: 8, homeRounds: [1, 2], autoBidConferences: POWER_CONFERENCES, groupOfSixBid: 'team',
    guaranteedIfRanked: [], titleGames: 'groupOfSix',
    roundNames: ['First round', 'Second round', 'Quarterfinal', 'Semifinal', 'National championship'],
  },
};

/** Real life: 12 teams in the 2026 season, 24 from 2027. A league setting can force either. */
export function formatFor(meta: LeagueMeta): PlayoffFormat {
  const setting = meta.playoffFormat ?? 'auto';
  return PLAYOFF_FORMATS[setting === 'auto' ? (meta.season <= 2026 ? 'cfp12' : 'cfp24') : setting];
}

/** Seeds in bracket order for a bracket of `size` slots: [1, 16, 8, 9, 4, 13, ...]. Neighbours meet; winners meet the next pair's winner. */
export function bracketOrder(size: number): number[] {
  let order = [1, 2];
  while (order.length < size) order = order.flatMap(seed => [seed, order.length * 2 + 1 - seed]);
  return order;
}

const isPower = (conference: string) => POWER_CONFERENCES.includes(conference);
const beat = (games: Game[], a: string, b: string) =>
  games.some(g => g.played && ((g.homeId === a && g.awayId === b && g.homeScore > g.awayScore) || (g.awayId === a && g.homeId === b && g.awayScore > g.homeScore)));

/** A conference's teams, best first: conference record, then head-to-head, then the ranking. */
export function conferenceOrder(state: LeagueState, conference: string, rank: Map<string, number>): string[] {
  const season = state.meta.season;
  const standing = new Map<string, Standing>();
  for (const s of state.standings) if (s.season === season) standing.set(s.programId, s);
  const games = state.games.filter(g => g.season === season);
  const pct = (id: string) => { const s = standing.get(id); const total = s ? s.conferenceWins + s.conferenceLosses : 0; return total ? s!.conferenceWins / total : 0; };
  return state.programs.filter(p => p.conference === conference).map(p => p.id).sort((a, b) =>
    pct(b) - pct(a) || Number(beat(games, b, a)) - Number(beat(games, a, b)) || (rank.get(a) ?? 999) - (rank.get(b) ?? 999));
}

export interface Field { seeds: string[]; autoBids: string[] }

/** Picks and seeds the playoff field from the final ranking. */
export function selectField(state: LeagueState, format: PlayoffFormat, ranking: string[], champions: Record<string, string>): Field {
  const conferenceOf = new Map(state.programs.map(p => [p.id, p.conference]));
  const rank = new Map(ranking.map((id, i) => [id, i + 1]));
  const autoBids: string[] = [];
  for (const conference of format.autoBidConferences) if (champions[conference]) autoBids.push(champions[conference]);
  const groupOfSix = (id: string) => { const c = conferenceOf.get(id)!; return !isPower(c) && !isIndependent(c); };
  const sixChampions = new Set(Object.entries(champions).filter(([c]) => !isPower(c)).map(([, id]) => id));
  const sixBid = ranking.find(id => groupOfSix(id) && (format.groupOfSixBid === 'team' || sixChampions.has(id)));
  if (sixBid) autoBids.push(sixBid);
  for (const g of format.guaranteedIfRanked) if ((rank.get(g.programId) ?? 999) <= g.within) autoBids.push(g.programId);
  // An unbeaten power-conference team is never left out.
  const season = state.meta.season;
  for (const s of state.standings) {
    if (s.season === season && s.losses === 0 && s.wins > 0 && isPower(conferenceOf.get(s.programId) ?? '')) autoBids.push(s.programId);
  }
  const must = [...new Set(autoBids)];
  const atLarge = ranking.filter(id => !must.includes(id)).slice(0, Math.max(0, format.field - must.length));
  // Seeds follow the ranking. A team that is in by right but ranked below the cut line simply lands at the bottom.
  const seeds = [...must, ...atLarge].sort((a, b) => rank.get(a)! - rank.get(b)!).slice(0, format.field);
  return { seeds, autoBids: must };
}

const postseasonWeek = (stage: number) => REGULAR_SEASON_WEEKS + 1 + stage;
const gameId = (season: number, stage: number, n: number) => `${season.toString(36)}.p${stage}${n.toString(36)}`;

export interface PostseasonStep {
  patch: LeaguePatch;
  /** What was just played: "Conference championships", "Quarterfinal". */
  label: string;
  userGame: Game | null;
}

/** What the next call will play, for the button: null when the season is over. */
export function nextPostseasonLabel(meta: LeagueMeta): string | null {
  if (meta.phase !== 'postseason') return null;
  const format = formatFor(meta);
  const stage = meta.postseason?.stage ?? 0;
  return stage === 0 ? 'Conference championships' : format.roundNames[stage - 1] ?? null;
}

/** Plays the next stage of the postseason. Null once a champion is crowned (or before the regular season ends). */
export function advancePostseason(state: LeagueState): PostseasonStep | null {
  const { meta } = state;
  if (meta.phase !== 'postseason') return null;
  const format = formatFor(meta);
  const stage = meta.postseason?.stage ?? 0;
  const week = postseasonWeek(stage);
  const { changed, playersById } = healWeek(state.players);
  const play = (games: Game[]) => playGames(state, games, playersById, changed, rngFor(meta.seed, meta.season, week, 'sim'), rngFor(meta.seed, meta.season, week, 'injuries'));
  const userGame = (games: Game[]) => games.find(g => g.homeId === meta.userProgramId || g.awayId === meta.userProgramId) ?? null;
  const base = { season: meta.season, week, conference: false, played: false, homeScore: 0, awayScore: 0 };

  if (stage === 0) {
    const before = rankPrograms(state, { playersById, committee: true });
    const conferences = [...new Set(state.programs.map(p => p.conference))].filter(c => !isIndependent(c)).sort();
    const champions: Record<string, string> = {};
    const titleGames: Game[] = [];
    for (const conference of conferences) {
      const order = conferenceOrder(state, conference, before.rank);
      if (format.titleGames === 'all' || !isPower(conference)) {
        titleGames.push({ ...base, id: gameId(meta.season, 0, titleGames.length), homeId: order[0], awayId: order[1], kind: 'title', label: `${conference} championship`, neutral: true });
      } else {
        // No title game: the regular-season winner is the champion.
        champions[conference] = order[0];
      }
    }
    const result = play(titleGames);
    for (const g of result.games) {
      const conference = state.programs.find(p => p.id === g.homeId)!.conference;
      champions[conference] = g.homeScore > g.awayScore ? g.homeId : g.awayId;
    }
    // The final ranking sees the title games.
    const withTitles: LeagueState = { ...state, games: [...state.games, ...result.games] };
    const final = rankPrograms(withTitles, { playersById, committee: true, champions: Object.values(champions) });
    const { seeds } = selectField(state, format, final.order, champions);
    const size = format.field <= 16 ? 16 : 32;
    const bracket = bracketOrder(size).map(seed => seeds[seed - 1] ?? '');
    const postseason: PostseasonState = { format: format.id, stage: 1, champions, ranking: final.order, seeds, bracket };
    return {
      label: 'Conference championships', userGame: userGame(result.games),
      patch: { meta: { ...meta, postseason }, games: result.games, boxScores: result.boxScores, playerSeasonStats: result.playerSeasonStats, players: result.players },
    };
  }

  const ps = meta.postseason!;
  const seedOf = new Map(ps.seeds.map((id, i) => [id, i + 1]));
  const label = format.roundNames[stage - 1];
  const games: Game[] = [];
  const pairs: [string, string][] = [];
  for (let i = 0; i < ps.bracket.length; i += 2) pairs.push([ps.bracket[i], ps.bracket[i + 1]]);
  for (const [a, b] of pairs) {
    if (!a || !b) continue;   // a bye
    const [better, worse] = seedOf.get(a)! < seedOf.get(b)! ? [a, b] : [b, a];
    games.push({
      ...base, id: gameId(meta.season, stage, games.length), homeId: better, awayId: worse, kind: 'playoff', label, round: stage,
      neutral: !format.homeRounds.includes(stage), homeSeed: seedOf.get(better), awaySeed: seedOf.get(worse),
    });
  }
  if (stage === 1) {
    // Bowl games: six-win teams left out of the bracket, paired down the ranking.
    const season = meta.season;
    const eligible = new Set(state.standings.filter(s => s.season === season && s.wins >= 6).map(s => s.programId));
    const left = ps.ranking.filter(id => eligible.has(id) && !seedOf.has(id));
    for (let i = 0; i + 1 < left.length; i += 2) {
      games.push({ ...base, id: gameId(meta.season, stage, games.length), homeId: left[i], awayId: left[i + 1], kind: 'bowl', label: 'Bowl game', neutral: true });
    }
  }
  const result = play(games);
  const winner = new Map<string, string>();
  for (const g of result.games) if (g.kind === 'playoff') { const w = g.homeScore > g.awayScore ? g.homeId : g.awayId; winner.set(g.homeId, w); winner.set(g.awayId, w); }
  const bracket = pairs.map(([a, b]) => (a && b ? winner.get(a)! : a || b));
  let patch: LeaguePatch = {
    meta: { ...meta, postseason: { ...ps, stage: stage + 1, bracket } },
    games: result.games, boxScores: result.boxScores, playerSeasonStats: result.playerSeasonStats, players: result.players,
  };
  if (bracket.length === 1) {
    // The awards see the whole season, postseason included.
    const finished: LeagueState = {
      ...state,
      playerSeasonStats: [...state.playerSeasonStats.filter(r => !result.playerSeasonStats.some(x => x.playerId === r.playerId && x.season === r.season)), ...result.playerSeasonStats],
      players: state.players.map(p => changed.get(p.id) ?? p),
    };
    const awards = computeAwards(finished);
    patch = mergePatches(patch, awards.patch);
    patch.meta = { ...meta, phase: 'offseason', postseason: { ...ps, stage: stage + 1, bracket, championId: bracket[0], awards: awards.awards } };
  }
  return { label, userGame: userGame(result.games), patch };
}
