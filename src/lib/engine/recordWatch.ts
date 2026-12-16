/**
 * Record Watch: which of the user's players are closing in on a record or a
 * round career number, and which have already got there this season.
 *
 * Pure and derived, like ./records: nothing here is stored. "Broken this
 * season" is worked out from the numbers (the player was at or under the mark
 * when the season started and is over it now), and "broken this week" is the
 * difference between two states (`recordBreaks`), so a record fires once
 * without any flag in the save.
 */

import type { LeagueState, Player, PlayerStats } from '@/types';
import { RECORD_CATEGORIES, type RecordCategory } from './records';

export type RecordScope =
  | 'league-career' | 'league-season' | 'franchise-career' | 'franchise-season' | 'career-milestone';

export interface RecordChase {
  playerId: string;
  playerName: string;
  category: RecordCategory['key'];
  scope: RecordScope;
  /** The player's number for this scope: season total or career total. */
  current: number;
  /** The record to pass, or the round number to reach. */
  target: number;
  /** Who holds the record being chased. Not set for a career milestone. */
  holderName?: string;
  /** How far to go: one more than the gap for a record (it has to be passed), the gap for a milestone. 0 once broken. */
  needed: number;
  /** Regular-season games the user's team has left. */
  gamesLeft: number;
  needPerGame: number;
  status: 'in-reach' | 'next-game' | 'broken';
  /** Finished seasons of stat history the record was measured against. */
  historySeasons: number;
}

export type RecordWatchState = Pick<LeagueState, 'season' | 'userTeamId' | 'players' | 'schedule'> & {
  /** When given, chases are only reported in the regular season and playoffs. */
  phase?: LeagueState['phase'];
  isSpectator?: boolean;
};

/* ─── Tunables ─── */

/** A chase is in reach when the pace it needs is at most this multiple of the player's pace so far. */
export const REACH_PACE = 1.3;
/**
 * Finished seasons a league needs before it has records to chase. A new save
 * starts with no stat history (real career numbers are not imported), so in
 * season one the "record" would just be whoever leads the league that week.
 */
export const MIN_RECORD_SEASONS = 1;
/**
 * Career records need more history: every career starts at zero in a new
 * save, so for the first few seasons the "career record" is only the race
 * for this year's lead.
 */
export const MIN_CAREER_RECORD_SEASONS = 3;
/**
 * Finished seasons of history a broken record needs before it interrupts the
 * player with a full-screen moment. Record Watch and the news feed follow a
 * record from the first season, but a save starts with no stat history, so
 * for years a "record" is only the best of a handful of seasons and one falls
 * most weeks. The moment waits until the mark has stood against real history.
 */
export const MOMENT_MIN_SEASONS = 5;
/**
 * A franchise single-season mark is the easiest record to pass (one team, one
 * year, ten stats), so it needs the longest history before it earns a moment.
 */
export const MOMENT_MIN_FRANCHISE_SEASON_SEASONS = 10;
/** Games a player needs this season before his pace means anything. */
export const MIN_GAMES_FOR_PACE = 3;

/** Round career numbers, as a step: every 10,000 passing yards, every 100 passing TDs, and so on. */
export const MILESTONE_STEP: Record<string, number> = {
  passYards: 10000,
  passTDs: 100,
  rushYards: 5000,
  receivingYards: 5000,
  totalTDs: 50,
  sacks: 50,
  tackles: 500,
  tacklesForLoss: 50,
  defensiveINTs: 25,
  passDeflections: 50,
};

const UNIT: Record<string, string> = {
  passYards: 'yds', passTDs: 'TDs', rushYards: 'yds', receivingYards: 'yds', totalTDs: 'TDs',
  sacks: 'sacks', tackles: 'tackles', tacklesForLoss: 'TFL', defensiveINTs: 'INTs', passDeflections: 'PDs',
};

const SINGULAR: Record<string, string> = { yds: 'yd', TDs: 'TD', sacks: 'sack', tackles: 'tackle', INTs: 'INT', PDs: 'PD' };
/** "84 yds", "1 sack". */
const amount = (n: number, category: string) => {
  const unit = UNIT[category] ?? '';
  return `${fmt(n)} ${n === 1 ? SINGULAR[unit] ?? unit : unit}`.trim();
};

/** Stats recorded in halves. */
const HALF_STEP = new Set(['sacks']);

const STAT_NAME: Record<string, string> = {
  passYards: 'passing yards', passTDs: 'passing TDs', rushYards: 'rushing yards',
  receivingYards: 'receiving yards', totalTDs: 'total TDs', sacks: 'sacks', tackles: 'tackles',
  tacklesForLoss: 'tackles for loss', defensiveINTs: 'interceptions', passDeflections: 'pass deflections',
};

/** Which chase leads when a player has several: the rarer the record, the higher. */
const SCOPE_RANK: Record<RecordScope, number> = {
  'league-career': 5, 'league-season': 4, 'franchise-career': 3, 'franchise-season': 2, 'career-milestone': 1,
};
const STATUS_RANK: Record<RecordChase['status'], number> = { 'next-game': 3, 'in-reach': 2, broken: 1 };

/* ─── Helpers ─── */

const fullName = (p: Player) => `${p.firstName} ${p.lastName}`;
/** Whole numbers for everything but sacks and the like, which come in halves. */
const fmt = (n: number) => (Number.isInteger(n) ? n.toLocaleString('en-US') : n.toLocaleString('en-US', { maximumFractionDigits: 1 }));

interface Line { season: number; teamId: string | null; stats: PlayerStats; current: boolean }

/** A player's seasons: the logged ones plus the one in progress (the same reading as ./records). */
function lines(player: Player, season: number): Line[] {
  const out: Line[] = [];
  let logged = false;
  for (const e of player.seasonLog ?? []) {
    if (!e?.stats) continue;
    if (e.season === season) logged = true;
    out.push({ season: e.season, teamId: e.teamId ?? null, stats: e.stats, current: e.season === season });
  }
  if (!logged && player.stats) {
    out.push({ season, teamId: player.seasonTeamId ?? player.teamId ?? null, stats: player.stats, current: true });
  }
  return out;
}

interface Best { value: number; name: string; playerId: string }
const better = (a: Best | undefined, b: Best): Best => (!a || b.value > a.value ? b : a);

/** The two best marks by different players, so the best "by someone else" is always at hand. */
interface TopTwo { first?: Best; second?: Best }
function offer(top: TopTwo, b: Best): void {
  if (b.value <= 0) return;
  if (top.first && top.first.playerId === b.playerId) { top.first = better(top.first, b); return; }
  if (!top.first || b.value > top.first.value) {
    if (top.first) top.second = top.first;
    top.first = b;
    return;
  }
  if (top.second && top.second.playerId === b.playerId) { top.second = better(top.second, b); return; }
  if (!top.second || b.value > top.second.value) top.second = b;
}
const bestOther = (top: TopTwo, playerId: string): Best | undefined =>
  (top.first && top.first.playerId !== playerId ? top.first : top.second);

/**
 * Every record and milestone a user-team player is within reach of, or has
 * broken this season, best first. Empty outside the regular season and
 * playoffs, and for a spectator league.
 */
export function recordChases(state: RecordWatchState): RecordChase[] {
  if (state.isSpectator || !state.userTeamId) return [];
  if (state.phase && state.phase !== 'regular' && state.phase !== 'playoffs') return [];
  const { season, userTeamId } = state;

  // Regular-season games only: a record is a regular-season number to chase.
  const gamesLeft = state.schedule.filter(g => !g.played && g.week < 99 && g.season === season
    && (g.homeTeamId === userTeamId || g.awayTeamId === userTeamId)).length;

  const mine = state.players.filter(p => p.teamId === userTeamId && !p.retired && (p.stats?.gamesPlayed ?? 0) > 0);
  if (!mine.length) return [];
  const mineIds = new Set(mine.map(p => p.id));

  // One pass over the league per category: the marks to beat. Single-season
  // marks come from finished seasons only (a season in progress is not a
  // record yet), and a player's own earlier seasons count: he can chase his
  // own record.
  const cats = RECORD_CATEGORIES;
  const leagueSeason: (Best | undefined)[] = cats.map(() => undefined);
  const franchiseSeason: (Best | undefined)[] = cats.map(() => undefined);
  const leagueCareer: TopTwo[] = cats.map(() => ({}));
  const franchiseCareer: TopTwo[] = cats.map(() => ({}));
  const career = new Map<string, number[]>();
  const franchiseCareerOf = new Map<string, number[]>();
  const finishedSeasons = new Set<number>();

  for (const p of state.players) {
    const ls = lines(p, season);
    const name = fullName(p);
    const isMine = mineIds.has(p.id);
    const careerVals: number[] = [];
    const franVals: number[] = [];
    cats.forEach((cat, i) => {
      let logged = 0;
      let fran = 0;
      for (const l of ls) {
        const v = cat.value(l.stats);
        if (!(v > 0)) continue;
        logged += v;
        if (l.teamId === userTeamId) fran += v;
        if (l.current) continue;
        finishedSeasons.add(l.season);
        const mark = { value: v, name, playerId: p.id };
        leagueSeason[i] = better(leagueSeason[i], mark);
        if (l.teamId === userTeamId) franchiseSeason[i] = better(franchiseSeason[i], mark);
      }
      const total = Math.max(logged, p.careerStats ? cat.value(p.careerStats) || 0 : 0);
      careerVals.push(total);
      franVals.push(fran);
      offer(leagueCareer[i], { value: total, name, playerId: p.id });
      offer(franchiseCareer[i], { value: fran, name, playerId: p.id });
    });
    if (isMine) { career.set(p.id, careerVals); franchiseCareerOf.set(p.id, franVals); }
  }

  const hasRecords = finishedSeasons.size >= MIN_RECORD_SEASONS;
  const hasCareerRecords = finishedSeasons.size >= MIN_CAREER_RECORD_SEASONS;
  const chases: RecordChase[] = [];

  for (const p of mine) {
    const games = p.stats.gamesPlayed;
    cats.forEach((cat, i) => {
      const seasonValue = cat.value(p.stats);
      if (!(seasonValue > 0)) return;
      const perGame = seasonValue / games;
      const careerValue = career.get(p.id)![i];
      const franValue = franchiseCareerOf.get(p.id)![i];

      const consider = (scope: RecordScope, current: number, target: number, holderName: string | undefined, toPass: boolean) => {
        if (!(target > 0)) return;
        // Where he stood when the season started: over the mark already means it isn't this season's story.
        const atStart = scope.endsWith('season') ? 0 : current - seasonValue;
        const beatenAtStart = toPass ? atStart > target : atStart >= target;
        if (beatenAtStart) return;
        const done = toPass ? current > target : current >= target;
        if (done) {
          chases.push({ playerId: p.id, playerName: fullName(p), category: cat.key, scope, current, target, holderName, needed: 0, gamesLeft, needPerGame: 0, status: 'broken', historySeasons: finishedSeasons.size });
          return;
        }
        if (gamesLeft <= 0 || games < MIN_GAMES_FOR_PACE) return;
        // Sacks come in halves, so half a sack passes a record; everything else takes one more.
        const step = HALF_STEP.has(cat.key) ? 0.5 : 1;
        const needed = toPass ? target - current + step : target - current;
        const needPerGame = needed / gamesLeft;
        if (needPerGame > perGame * REACH_PACE) return;
        chases.push({
          playerId: p.id, playerName: fullName(p), category: cat.key, scope, current, target, holderName,
          needed, gamesLeft, needPerGame, status: needed <= perGame ? 'next-game' : 'in-reach',
          historySeasons: finishedSeasons.size,
        });
      };

      const ls = hasRecords ? leagueSeason[i] : undefined;
      const fs = hasRecords ? franchiseSeason[i] : undefined;
      if (ls) consider('league-season', seasonValue, ls.value, ls.name, true);
      // The franchise mark is only its own story when it is a different mark from the league's.
      if (fs && (!ls || fs.value !== ls.value)) consider('franchise-season', seasonValue, fs.value, fs.name, true);

      const lc = hasCareerRecords ? bestOther(leagueCareer[i], p.id) : undefined;
      const fc = hasCareerRecords ? bestOther(franchiseCareer[i], p.id) : undefined;
      if (lc) consider('league-career', careerValue, lc.value, lc.name, true);
      if (fc && fc.value > 0) consider('franchise-career', franValue, fc.value, fc.name, true);

      const stepSize = MILESTONE_STEP[cat.key];
      if (stepSize) {
        const startValue = careerValue - seasonValue;
        // Every round number crossed this season, and the next one ahead.
        for (let t = (Math.floor(startValue / stepSize) + 1) * stepSize; t <= careerValue; t += stepSize) {
          consider('career-milestone', careerValue, t, undefined, false);
        }
        consider('career-milestone', careerValue, (Math.floor(careerValue / stepSize) + 1) * stepSize, undefined, false);
      }
    });
  }

  return chases.sort((a, b) =>
    STATUS_RANK[b.status] - STATUS_RANK[a.status]
    || SCOPE_RANK[b.scope] - SCOPE_RANK[a.scope]
    || (a.needPerGame * a.gamesLeft) / Math.max(a.target, 1) - (b.needPerGame * b.gamesLeft) / Math.max(b.target, 1)
    || a.playerName.localeCompare(b.playerName)
    || a.category.localeCompare(b.category));
}

/** A chase's identity: the same mark for the same player. */
export const chaseKey = (c: RecordChase) => `${c.playerId}|${c.category}|${c.scope}|${c.target}`;

/** The top chases for the hub card: one per player and stat, so one great season doesn't fill it. */
export function topChases(chases: RecordChase[], limit = 3): RecordChase[] {
  const seen = new Set<string>();
  const out: RecordChase[] = [];
  for (const c of chases) {
    const k = `${c.playerId}|${c.category}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(c);
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * Records and milestones that fell between two states: broken now, not broken
 * before. A record that stays broken for the rest of the season is in `next`
 * every week but only in this list once.
 */
export function recordBreaks(
  prev: RecordWatchState,
  next: RecordWatchState,
  only: (c: RecordChase) => boolean = () => true,
): RecordChase[] {
  if (prev.season !== next.season || prev.userTeamId !== next.userTeamId) return [];
  const nowBroken = recordChases(next).filter(c => c.status === 'broken' && only(c));
  if (!nowBroken.length) return [];
  const before = new Set(recordChases(prev).filter(c => c.status === 'broken').map(chaseKey));
  const fresh = nowBroken.filter(c => !before.has(chaseKey(c)));
  // One break per player and stat: passing the franchise and league marks in the same game is one story, told at its biggest.
  return topChases(fresh, fresh.length);
}

/**
 * Whether a broken mark is rare enough for a moment: a round career number
 * always is (it shows as a banner), a record only once it has stood against
 * enough seasons of history.
 */
export function isMomentWorthy(c: RecordChase): boolean {
  if (c.scope === 'career-milestone') return true;
  const min = c.scope === 'franchise-season' ? MOMENT_MIN_FRANCHISE_SEASON_SEASONS : MOMENT_MIN_SEASONS;
  return c.historySeasons >= min;
}

/** The breaks between two states that earn a moment. The rest are still in the news and on Record Watch. */
export const momentBreaks = (prev: RecordWatchState, next: RecordWatchState): RecordChase[] =>
  recordBreaks(prev, next, isMomentWorthy);

/* ─── Words ─── */

const SCOPE_RECORD: Record<Exclude<RecordScope, 'career-milestone'>, string> = {
  'league-career': 'league career record',
  'league-season': 'league single-season record',
  'franchise-career': 'franchise career record',
  'franchise-season': 'franchise single-season record',
};

const lastName = (name: string | undefined) => (name ? name.trim().split(/\s+/).slice(1).join(' ') || name : '');
const possessive = (name: string) => (name.endsWith('s') ? `${name}'` : `${name}'s`);

/** "84 yds to pass Johnson's franchise single-season record" / "212 yds to 30,000 career passing yards". */
export function chaseLine(c: RecordChase): string {
  const need = amount(c.needed, c.category);
  const stat = STAT_NAME[c.category] ?? c.category;
  if (c.scope === 'career-milestone') {
    return c.status === 'broken'
      ? `Reached ${fmt(c.target)} career ${stat}`
      : `${need} to ${fmt(c.target)} career ${stat}`;
  }
  const record = SCOPE_RECORD[c.scope];
  if (c.status === 'broken') return `New ${record}: ${fmt(c.current)} ${stat}`;
  const holder = lastName(c.holderName);
  // Chasing his own earlier season.
  if (c.holderName === c.playerName) return `${need} to pass his own ${record}`;
  return `${need} to pass ${holder ? `${possessive(holder)} ` : 'the '}${record}`;
}

/** The headline for the break moment and the news item. */
export function breakHeadline(c: RecordChase): string {
  const stat = STAT_NAME[c.category] ?? c.category;
  if (c.scope === 'career-milestone') return `${c.playerName} reaches ${fmt(c.target)} career ${stat}`;
  return `${c.playerName} sets the ${SCOPE_RECORD[c.scope]} for ${stat}`;
}

/** The line under it: the old mark and whose it was. */
export function breakDetail(c: RecordChase): string {
  const stat = STAT_NAME[c.category] ?? c.category;
  if (c.scope === 'career-milestone') return `He is at ${fmt(c.current)} and counting.`;
  if (c.holderName === c.playerName) return `He passed his own mark of ${fmt(c.target)} and is at ${fmt(c.current)} ${stat}.`;
  return `He passed ${c.holderName ? possessive(c.holderName) : 'the old mark of'} ${fmt(c.target)} and is at ${fmt(c.current)} ${stat}.`;
}
