/**
 * Team Spotlight, the weekly show with Marcus Cole and Tony Blaze: what an
 * episode is about.
 *
 * Nothing here is stored. Like the news (lib/league/news.ts), an episode's
 * topics are worked out from what the save already holds: the program's last
 * game, where the program stands, and the week's stories. The writer (server,
 * lib/show/writer.ts) turns these notes into the hosts' conversation, and may
 * use no fact that is not in them.
 *
 * Pure and client-safe. The same save state always gives the same episode, so
 * an episode that has been made once is replayed from the cache.
 */
import { newsPage, type NewsItem, type NewsKind } from '../league/news';
import { rankPrograms } from '../league/rankings';
import { REGULAR_SEASON_WEEKS, type Game, type LeagueState } from '../league/types';
import { gameClips, type ShowClip } from './clips';

export type Host = 'marcus' | 'tony';

export interface ShowTopic {
  headline: string;
  icon: string;
  /** The coach's own game: the hosts spend real time on it. */
  deep?: true;
  /** Facts for the writer, one per line. */
  notes: string[];
}

/** A number for the screen while a topic is talked about. */
export interface ShowStat { label: string; value: string; note?: string }
/**
 * What the screen shows for a topic: number tiles, or the stories it covers.
 * Drawn by the player only. It is never sent to the writer and is no part of
 * the episode's identity, so changing it does not make a new episode.
 */
export interface TopicGraphic {
  stats?: ShowStat[]; points?: string[]; board?: ShowBoard; line?: LineScore;
  /** The viewer's game: its scores that can be replayed in the 3D sim, and who played. */
  clips?: ShowClip[]; homeId?: string; awayId?: string;
}
/** A row of a ranking on screen: a program, its place and what it is ranked on. */
export interface BoardRow {
  rank: number; abbr: string; school: string; color: string;
  /** A record, "6-2". */
  value?: string;
  /** A signing class: its five-, four- and three-star signees, and how many signed in all. */
  stars?: [number, number, number];
  size?: number;
  /** The viewer's own program. */
  mine?: boolean;
}
export interface ShowBoard { title: string; rows: BoardRow[] }
/** The viewer's game, quarter by quarter. */
export interface LineScore { periods: string[]; teams: { abbr: string; school: string; color: string; byPeriod: number[]; total: number; mine?: boolean }[] }
/** Rows a ranking shows: the top of it, with the viewer's program always among them. */
export const BOARD_ROWS = 5;
function boardRows(rows: BoardRow[]): BoardRow[] {
  const top = rows.slice(0, BOARD_ROWS);
  const mine = rows.find(r => r.mine);
  if (mine && !top.includes(mine)) top[top.length - 1] = mine;
  return top;
}
type Drafted = ShowTopic & { graphic: TopicGraphic };

export type ShowPhase = 'preseason' | 'regular' | 'titles' | 'playoff' | 'offseason';

export interface EpisodeInput {
  school: string;
  nickname: string;
  conference: string;
  season: number;
  phase: ShowPhase;
  /** The week the episode looks back on; 0 outside the regular season. */
  week: number;
  /** "6-2"; "" before a game has been played. */
  record: string;
  /** Top 25 place, or 0. */
  rank: number;
  topics: ShowTopic[];
}

/** Topics an episode covers after the coach's game. Every line is voiced and billed, so this sets the cost. */
export const MAX_STORY_TOPICS = 3;
export const MAX_TOPIC_NOTES = 7;
const NOTE_MAX = 320;
/** The scoring summary is the one long note. */
const SCORING_MAX = 960;

const OFFSEASON_PHASES = new Set(['departures', 'portal', 'development', 'incoming']);

interface Group { headline: string; icon: string; kinds: NewsKind[]; max: number }
/** How stories become topics, most worth talking about first. */
const GROUPS: Group[] = [
  { headline: 'The national championship', icon: '👑', kinds: ['champion', 'award'], max: 5 },
  { headline: 'The postseason', icon: '🏆', kinds: ['playoff', 'title'], max: 5 },
  { headline: 'Signing day', icon: '✍️', kinds: ['signing'], max: 5 },
  { headline: 'The transfer portal', icon: '🔄', kinds: ['portal'], max: 4 },
  { headline: 'The coaching carousel', icon: '🎓', kinds: ['coach'], max: 4 },
  { headline: 'On the recruiting trail', icon: '⭐', kinds: ['recruiting'], max: 3 },
  { headline: 'Around the country', icon: '📈', kinds: ['upset', 'ranked', 'rivalry', 'star', 'unbeaten', 'blowout', 'shootout'], max: 5 },
  { headline: 'The preseason picture', icon: '📋', kinds: ['preseason'], max: 4 },
];

const clip = (text: string) => (text.length > NOTE_MAX ? `${text.slice(0, NOTE_MAX - 1).trimEnd()}…` : text);
const story = (item: NewsItem) => clip(item.body ? `${item.headline}. ${item.body}` : item.headline);

function phaseOf(state: LeagueState, week: number | null): ShowPhase {
  const { meta } = state;
  if (OFFSEASON_PHASES.has(meta.phase)) return 'offseason';
  if (week === 0 || week === null) return 'preseason';
  if (week <= REGULAR_SEASON_WEEKS) return 'regular';
  return state.games.some(g => g.season === meta.season && g.week === week && g.kind === 'playoff') ? 'playoff' : 'titles';
}

/** The coach's game as notes: the result, how the scoring went and who did what. */
function gameTopic(state: LeagueState, item: NewsItem, game: Game): Drafted {
  const me = state.meta.userProgramId;
  const school = (id: string) => state.programs.find(p => p.id === id)?.school ?? id;
  const usHome = game.homeId === me;
  const them = usHome ? game.awayId : game.homeId;
  const us = usHome ? game.homeScore : game.awayScore, opp = usHome ? game.awayScore : game.homeScore;
  const notes = [story(item)];
  notes.push(`${school(me)} ${us > opp ? 'won' : 'lost'} ${Math.max(us, opp)}-${Math.min(us, opp)} ${game.neutral ? 'at a neutral site against' : usHome ? 'at home against' : 'on the road at'} ${school(them)}.${game.rivalry ? ' It was a rivalry game.' : ''}${game.conference ? ' It was a conference game.' : ''}${game.label ? ` It was the ${game.label}.` : ''}`);
  const mine = usHome ? game.home : game.away, theirs = usHome ? game.away : game.home;
  if (mine && theirs) notes.push(`${school(me)}: ${mine.passYards} passing yards, ${mine.rushYards} rushing yards, ${mine.interceptions} interceptions thrown. ${school(them)}: ${theirs.passYards} passing, ${theirs.rushYards} rushing, ${theirs.interceptions} interceptions thrown.`);
  const box = state.boxScores.find(b => b.id === game.id);
  if (box?.scoringPlays.length) {
    const quarter = (q: number) => (q > 4 ? 'overtime' : `Q${q}`);
    // Enough of the scoring to tell how the game went, without reading the whole summary out.
    const plays = box.scoringPlays.length > 10 ? [...box.scoringPlays.slice(0, 4), ...box.scoringPlays.slice(-5)] : box.scoringPlays;
    // Each score carries its number in the game, so the writer can say which one a line is about and the stage can show it (lib/show/clips.ts).
    notes.push(`Scoring, in order and numbered${plays.length < box.scoringPlays.length ? ' (first four and last five scores)' : ''}, running score with ${school(me)} first: ${plays.map(p => `#${box.scoringPlays.indexOf(p) + 1} ${quarter(p.quarter)} ${school(p.teamId)} ${p.description} (${p.score[usHome ? 1 : 0]}-${p.score[usHome ? 0 : 1]})`).join('; ')}.`.slice(0, SCORING_MAX));
  }
  const stats: ShowStat[] = [
    { label: school(me), value: String(us), note: us > opp ? 'Final · Win' : 'Final · Loss' },
    { label: school(them), value: String(opp), note: game.neutral ? 'Neutral site' : usHome ? 'Visitor' : 'Home team' },
  ];
  if (mine && theirs) stats.push(
    { label: 'Passing yards', value: String(mine.passYards), note: `${school(them)} ${theirs.passYards}` },
    { label: 'Rushing yards', value: String(mine.rushYards), note: `${school(them)} ${theirs.rushYards}` },
  );
  const clips = gameClips(box?.scoringPlays ?? [], game.homeId, me);
  return { headline: `${school(me)} ${us > opp ? 'beats' : 'falls to'} ${school(them)}, ${Math.max(us, opp)}-${Math.min(us, opp)}`, icon: '🏈', deep: true, notes, graphic: { stats, line: lineScore(state, game, box?.scoringPlays ?? []), ...(clips.length ? { clips, homeId: game.homeId, awayId: game.awayId } : {}) } };
}

/** The game by quarter, from its scoring plays; nothing when they do not add up to the final score. */
function lineScore(state: LeagueState, game: Game, plays: { quarter: number; score: [number, number] }[]): LineScore | undefined {
  if (!plays.length) return undefined;
  const last = Math.max(4, ...plays.map(p => p.quarter));
  // Running score is [away, home].
  const by = [Array<number>(last).fill(0), Array<number>(last).fill(0)];
  let prev: [number, number] = [0, 0];
  for (const p of plays) {
    const q = Math.min(last, Math.max(1, p.quarter)) - 1;
    by[0][q] += p.score[0] - prev[0]; by[1][q] += p.score[1] - prev[1];
    prev = p.score;
  }
  if (prev[0] !== game.awayScore || prev[1] !== game.homeScore || by.some(t => t.some(n => n < 0))) return undefined;
  const team = (id: string, i: number, total: number) => {
    const p = state.programs.find(x => x.id === id);
    return { abbr: p?.abbreviation ?? id, school: p?.school ?? id, color: p?.primaryColor ?? '#475569', byPeriod: by[i], total, ...(id === state.meta.userProgramId ? { mine: true } : {}) };
  };
  return { periods: Array.from({ length: last }, (_, i) => (i < 4 ? String(i + 1) : last === 5 ? 'OT' : `OT${i - 3}`)), teams: [team(game.awayId, 0, game.awayScore), team(game.homeId, 1, game.homeScore)] };
}

/** Where the program stands: record, ranking, the conference race and what comes next. */
function standingTopic(state: LeagueState, rank: number, week: number): Drafted | null {
  const { meta } = state;
  const me = state.programs.find(p => p.id === meta.userProgramId);
  const mine = state.standings.find(s => s.programId === meta.userProgramId && s.season === meta.season);
  if (!me || !mine || mine.wins + mine.losses === 0) return null;
  const games = mine.wins + mine.losses;
  const notes = [`${me.school} is ${mine.wins}-${mine.losses}, ${mine.conferenceWins}-${mine.conferenceLosses} in the ${me.conference}. ${rank ? `Ranked No. ${rank} in the Top 25.` : 'Not in the Top 25.'}`];
  notes.push(`Scoring ${(mine.pointsFor / games).toFixed(1)} points a game and allowing ${(mine.pointsAgainst / games).toFixed(1)}.`);
  const table = state.programs.filter(p => p.conference === me.conference)
    .map(p => ({ p, s: state.standings.find(x => x.programId === p.id && x.season === meta.season) }))
    .sort((a, b) => (b.s?.conferenceWins ?? 0) - (a.s?.conferenceWins ?? 0) || (a.s?.conferenceLosses ?? 0) - (b.s?.conferenceLosses ?? 0) || (b.s?.wins ?? 0) - (a.s?.wins ?? 0) || a.p.school.localeCompare(b.p.school));
  const place = table.findIndex(r => r.p.id === me.id) + 1;
  if (table.length > 2 && place) {
    const top = table[0];
    notes.push(`${me.conference} standings: ${me.school} is ${place} of ${table.length}.${top.p.id !== me.id ? ` ${top.p.school} leads at ${top.s?.conferenceWins ?? 0}-${top.s?.conferenceLosses ?? 0} in conference play.` : ' They lead it.'}`);
  }
  if (meta.phase === 'regular' || meta.phase === 'preseason') {
    const next = state.games.filter(g => g.season === meta.season && !g.played && !g.kind && g.week > week && (g.homeId === me.id || g.awayId === me.id)).sort((a, b) => a.week - b.week)[0];
    if (next) {
      const home = next.homeId === me.id, oppId = home ? next.awayId : next.homeId;
      const opp = state.programs.find(p => p.id === oppId), s = state.standings.find(x => x.programId === oppId && x.season === meta.season);
      notes.push(`Next game: week ${next.week}, ${home ? 'at home against' : 'on the road at'} ${opp?.school ?? oppId} (${s?.wins ?? 0}-${s?.losses ?? 0})${next.rivalry ? ', a rivalry game' : ''}.${next.week > week + 1 ? ' They have an open week first.' : ''}`);
    } else notes.push(`The regular season is over for ${me.school}.`);
  }
  const stats: ShowStat[] = [
    { label: 'Record', value: `${mine.wins}-${mine.losses}`, note: `${mine.conferenceWins}-${mine.conferenceLosses} ${me.conference}` },
    { label: 'Top 25', value: rank ? `No. ${rank}` : 'NR', note: place ? `${place} of ${table.length} in conference` : undefined },
    { label: 'Points a game', value: (mine.pointsFor / games).toFixed(1), note: 'Scored' },
    { label: 'Points a game', value: (mine.pointsAgainst / games).toFixed(1), note: 'Allowed' },
  ];
  const board: ShowBoard = {
    title: `${me.conference} standings`,
    rows: boardRows(table.map((r, i) => ({ rank: i + 1, abbr: r.p.abbreviation, school: r.p.school, color: r.p.primaryColor, value: `${r.s?.conferenceWins ?? 0}-${r.s?.conferenceLosses ?? 0}`, ...(r.p.id === me.id ? { mine: true } : {}) }))),
  };
  return { headline: `Where ${me.school} stands`, icon: '📊', notes, graphic: { stats, ...(table.length > 2 ? { board } : {}) } };
}

/** What this week's episode is about, or null when there is nothing to talk about yet. */
export function buildEpisode(state: LeagueState): EpisodeInput | null {
  return buildShow(state)?.episode ?? null;
}

const POINT_MAX = 110;
const points = (items: NewsItem[]): TopicGraphic => ({ points: items.map(i => (i.headline.length > POINT_MAX ? `${i.headline.slice(0, POINT_MAX - 1).trimEnd()}…` : i.headline)) });

/** The episode, and what the screen shows for each of its topics (same order). */
export function buildShow(state: LeagueState): { episode: EpisodeInput; graphics: TopicGraphic[] } | null {
  const { meta } = state;
  const me = state.programs.find(p => p.id === meta.userProgramId);
  if (!me) return null;
  const page = newsPage(state);
  const phase = phaseOf(state, page.week);
  const week = page.week ?? 0;
  const ranking = meta.postseason?.ranking ?? rankPrograms(state).order;
  const place = ranking.indexOf(me.id) + 1;
  const rank = place > 0 && place <= 25 ? place : 0;
  const standing = state.standings.find(s => s.programId === me.id && s.season === meta.season);
  const played = (standing?.wins ?? 0) + (standing?.losses ?? 0) > 0;

  // In the winter the standings may already be next season's: last season's mark is in the history.
  const last = [...state.history].sort((a, b) => b.season - a.season)[0]?.records[me.id];
  const record = played ? `${standing!.wins}-${standing!.losses}` : phase === 'offseason' && last ? `${last[0]}-${last[1]}` : '';

  const topics: Drafted[] = [];
  const used = new Set<string>();
  const own = page.items.find(i => i.kind === 'yours' && i.gameId);
  const game = own && state.games.find(g => g.id === own.gameId);
  if (own && game) { topics.push(gameTopic(state, own, game)); used.add(own.id); }

  // What goes on screen beside a group of stories: the ranking the hosts are reading from.
  const prog = new Map(state.programs.map(p => [p.id, p]));
  const row = (id: string, at: number, extra: Partial<BoardRow>): BoardRow[] => {
    const p = prog.get(id);
    return p ? [{ rank: at, abbr: p.abbreviation, school: p.school, color: p.primaryColor, ...extra, ...(id === me.id ? { mine: true } : {}) }] : [];
  };
  const screenFor = (kinds: NewsKind[]): TopicGraphic => {
    if (kinds.includes('signing')) {
      const classes = [...(meta.offseason?.signing?.classes ?? [])].sort((a, b) => a.rank - b.rank);
      return classes.length ? { board: { title: 'Recruiting class rankings', rows: boardRows(classes.flatMap(c => row(c.programId, c.rank, { stars: [c.stars[0], c.stars[1], c.stars[2]], size: c.size }))) } } : {};
    }
    if (kinds.includes('portal')) {
      const portal = meta.portal;
      return portal ? { stats: [
        { label: 'Entered the portal', value: String(portal.entered) },
        { label: 'New schools', value: String(portal.moved) },
        { label: 'Went back', value: String(portal.returned) },
        { label: 'Left the sport', value: String(portal.leftSport) },
      ] } : {};
    }
    if (kinds.includes('coach') || kinds.includes('recruiting')) return {};
    const rows = ranking.flatMap((id, i) => {
      const st = state.standings.find(x => x.programId === id && x.season === meta.season);
      return row(id, i + 1, st && st.wins + st.losses > 0 ? { value: `${st.wins}-${st.losses}` } : {});
    });
    return rows.length ? { board: { title: phase === 'preseason' ? 'Preseason Top 25' : 'Top 25', rows: boardRows(rows) } } : {};
  };

  const stories: Drafted[] = [];
  if (phase !== 'offseason' && phase !== 'preseason') { const t = standingTopic(state, rank, week); if (t) stories.push(t); }
  for (const g of GROUPS) {
    const items = page.items.filter(i => !used.has(i.id) && g.kinds.includes(i.kind)).slice(0, g.max);
    if (items.length) stories.push({ headline: g.headline, icon: g.icon, notes: items.map(story), graphic: { ...points(items.slice(0, MAX_TOPIC_NOTES)), ...screenFor(g.kinds) } });
  }
  // What is left of the coach's own news (who left the program in the winter).
  const rest = page.items.filter(i => i.kind === 'yours' && !used.has(i.id));
  if (rest.length) stories.push({ headline: `Changes at ${me.school}`, icon: '🚪', notes: rest.map(story), graphic: points(rest.slice(0, MAX_TOPIC_NOTES)) });
  // The program's own place leads an episode with no game in it; otherwise the bigger stories do.
  if (topics.length && stories.length > MAX_STORY_TOPICS) {
    const mine = stories.findIndex(t => t.icon === '📊');
    if (mine >= MAX_STORY_TOPICS) stories.splice(MAX_STORY_TOPICS - 1, 0, ...stories.splice(mine, 1));
  }
  topics.push(...stories.slice(0, MAX_STORY_TOPICS));
  if (!topics.length) return null;

  return {
    episode: {
      school: me.school, nickname: me.nickname, conference: me.conference, season: meta.season, phase, week: phase === 'regular' ? week : 0,
      record, rank,
      topics: topics.map(t => ({ headline: t.headline, icon: t.icon, ...(t.deep ? { deep: true as const } : {}), notes: t.notes.slice(0, MAX_TOPIC_NOTES) })),
    },
    graphics: topics.map(t => t.graphic),
  };
}

/** What the episode is called on the card. */
export function episodeLabel(e: Pick<EpisodeInput, 'phase' | 'week' | 'season'>): string {
  if (e.phase === 'preseason') return `${e.season} Season Preview`;
  if (e.phase === 'titles') return 'Championship Week';
  if (e.phase === 'playoff') return 'Playoff Edition';
  if (e.phase === 'offseason') return 'Offseason Special';
  return `Week ${e.week} Breakdown`;
}

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
export function numberWords(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n > 99) return String(n);
  return n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : '');
}
/** "6-2" as a host says it: "six and two". */
export function recordWords(record: string): string | null {
  const m = /^(\d+)-(\d+)$/.exec(record);
  return m ? `${numberWords(Number(m[1]))} and ${numberWords(Number(m[2]))}` : null;
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The line Marcus says right after his welcome, before the first topic. */
export function hookLine(e: EpisodeInput): string {
  const r = recordWords(e.record);
  const today = `Today, ${e.school}.`;
  const ranked = e.rank ? `, number ${numberWords(e.rank)} in the country` : '';
  if (e.phase === 'preseason') return `A brand new season, and a lot to sort out. ${today}`;
  if (e.phase === 'offseason') return r ? `${cap(r)} last season, and now the winter's work starts. ${today}` : `The season's over and the winter's work starts. ${today}`;
  if (e.phase === 'playoff') return r ? `${cap(r)}, and it's playoff time. ${today}` : `It's playoff time. ${today}`;
  if (e.phase === 'titles') return r ? `${cap(r)}, and it's championship week. ${today}` : `It's championship week. ${today}`;
  return r ? `${cap(r)}${ranked} after week ${numberWords(e.week)}. ${today}` : `And today we're breaking down ${e.school}.`;
}

/** The writer's MOMENT line: what is true about the calendar right now. */
export function momentNote(e: EpisodeInput): string {
  const rec = e.record ? ` Record: ${e.record}.` : '';
  const rank = e.rank ? ` Ranked No. ${e.rank}.` : ' Not ranked.';
  if (e.phase === 'preseason') return 'PRESEASON. No games have been played yet this season. Talk about expectations and questions, not results.';
  if (e.phase === 'offseason') return `THE OFFSEASON (winter).${rec} That record is LAST season's final mark. No games are left and none are coming up. Never talk about the rest of the season, a playoff race or an upcoming opponent. Talk about the season that ended and the winter: who left, the transfer portal, signing day, coaching changes, next year's roster.`;
  if (e.phase === 'titles') return `CHAMPIONSHIP WEEK. The regular season is over and the conference title games have been played.${rec}${rank} The playoff field comes from the final ranking.`;
  if (e.phase === 'playoff') return `THE PLAYOFF is under way or just finished (see the notes).${rec}${rank}`;
  return `REGULAR SEASON, after week ${e.week} of ${REGULAR_SEASON_WEEKS}.${rec}${rank}`;
}

const HEADLINE_MAX = 90, NAME_MAX = 60, PHASES = new Set<string>(['preseason', 'regular', 'titles', 'playoff', 'offseason']);
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/**
 * An episode as sent by the browser, checked and cut to size. The notes are
 * read by a model and voiced line by line, so an old or altered client must
 * not be able to send more than an episode's worth.
 */
export function sanitizeEpisode(raw: unknown): EpisodeInput | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const school = text(r.school, NAME_MAX);
  if (!school || !Array.isArray(r.topics) || typeof r.phase !== 'string' || !PHASES.has(r.phase)) return null;
  let stories = 0;
  const topics: ShowTopic[] = [];
  for (const t of r.topics as Record<string, unknown>[]) {
    if (!t || typeof t !== 'object' || !Array.isArray(t.notes)) continue;
    const deep = t.deep === true && !topics.some(x => x.deep);
    if (!deep && ++stories > MAX_STORY_TOPICS) break;
    const notes = (t.notes as unknown[]).map(n => text(n, deep ? SCORING_MAX : NOTE_MAX)).filter(Boolean).slice(0, MAX_TOPIC_NOTES);
    const headline = text(t.headline, HEADLINE_MAX);
    if (headline && notes.length) topics.push({ headline, icon: text(t.icon, 4) || '🎙️', ...(deep ? { deep: true as const } : {}), notes });
  }
  if (!topics.length) return null;
  const int = (v: unknown, lo: number, hi: number) => (Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi ? (v as number) : 0);
  const record = text(r.record, 8);
  return {
    school, nickname: text(r.nickname, NAME_MAX), conference: text(r.conference, NAME_MAX), season: int(r.season, 1900, 3000),
    phase: r.phase as ShowPhase, week: int(r.week, 0, 30), record: /^\d{1,2}-\d{1,2}$/.test(record) ? record : '', rank: int(r.rank, 0, 25), topics,
  };
}
