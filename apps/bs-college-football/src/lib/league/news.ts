/**
 * News (docs/college/NEXT-BUILD.md step 21): headlines and short recaps written
 * from templates.
 *
 * Nothing here is stored. Every story is worked out from what the save already
 * holds (games and their leaders, the rankings, the recruiting log and the
 * offseason summaries), so the news costs no save space. Past weeks can be read
 * until the season's players start leaving in the winter; after that only the
 * offseason's news is shown, because the names behind the old stories are gone.
 */
import { rankPrograms } from './rankings';
import { REGULAR_SEASON_WEEKS, type Game, type LeagueState } from './types';

export type NewsKind = 'yours' | 'upset' | 'ranked' | 'rivalry' | 'star' | 'blowout' | 'shootout' | 'unbeaten' | 'recruiting' | 'title' | 'playoff' | 'champion' | 'award' | 'coach' | 'portal' | 'signing' | 'preseason';
export interface NewsItem {
  id: string;
  kind: NewsKind;
  headline: string;
  body: string;
  /** Links: the game's box score, a program, a player. */
  gameId?: string;
  programId?: string;
  playerId?: string;
}
export interface NewsPage {
  /** What the stories are about: "Week 6", "Conference championships", "The offseason". */
  title: string;
  /** The week shown, 0 for preseason; null in the offseason. */
  week: number | null;
  items: NewsItem[];
  /** Weeks of this season that have stories, oldest first. */
  weeks: number[];
}

export const KIND_LABEL: Record<NewsKind, string> = {
  yours: 'Your game', upset: 'Upset', ranked: 'Top 25', rivalry: 'Rivalry', star: 'Star of the week', blowout: 'Blowout', shootout: 'Shootout', unbeaten: 'Unbeaten',
  recruiting: 'Recruiting', title: 'Conference title', playoff: 'Playoff', champion: 'National champion', award: 'Award', coach: 'Coaching', portal: 'Transfer portal', signing: 'Signing day', preseason: 'Preseason',
};
const ITEMS_MAX = 14;

/** A stable number from a string, so a story always picks the same wording. */
function hash(text: string): number { let h = 2166136261; for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
const choose = <T,>(key: string, options: T[]): T => options[hash(key) % options.length];
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

interface Ctx {
  state: LeagueState;
  school: (id: string) => string;
  name: (id: string) => string;
  /** Top 25 place going into the week, or 0. */
  rank: (id: string) => number;
  tag: (id: string) => string;
  record: (id: string, through: number) => string;
}

function context(state: LeagueState, week: number): Ctx {
  const { meta } = state;
  const programs = new Map(state.programs.map(p => [p.id, p]));
  const players = new Map(state.players.map(p => [p.id, p]));
  // The rankings as they stood before this week's games.
  const before: LeagueState = { ...state, games: state.games.map(g => (g.season === meta.season && g.week >= week ? { ...g, played: false } : g)) };
  const ranks = week > 1 ? rankPrograms(before, { playersById: players }).rank : rankPrograms({ ...state, games: [] }, { playersById: players }).rank;
  const rank = (id: string) => { const r = ranks.get(id) ?? 99; return r <= 25 ? r : 0; };
  const school = (id: string) => programs.get(id)?.school ?? id;
  const season = state.games.filter(g => g.season === meta.season && g.played);
  return {
    state, school, rank,
    name: id => { const p = players.get(id); return p ? `${p.firstName} ${p.lastName}` : ''; },
    tag: id => (rank(id) ? `No. ${rank(id)} ${school(id)}` : school(id)),
    record: (id, through) => {
      let w = 0, l = 0;
      for (const g of season) if (g.week <= through && (g.homeId === id || g.awayId === id)) { const won = (g.homeId === id) === (g.homeScore > g.awayScore); if (won) w++; else l++; }
      return `${w}-${l}`;
    },
  };
}

const winnerOf = (g: Game) => (g.homeScore > g.awayScore ? g.homeId : g.awayId);
const loserOf = (g: Game) => (g.homeScore > g.awayScore ? g.awayId : g.homeId);
const scoreOf = (g: Game) => `${Math.max(g.homeScore, g.awayScore)}-${Math.min(g.homeScore, g.awayScore)}`;
const marginOf = (g: Game) => Math.abs(g.homeScore - g.awayScore);

/** One sentence on a team's best player in a game. */
function leaderLine(c: Ctx, g: Game, programId: string): string {
  const line = g.homeId === programId ? g.home : g.away;
  const best = [...(line?.leaders ?? [])].sort((a, b) => (b[1] === 'pass' ? b[2] / 2.4 : b[2]) + 25 * b[3] - ((a[1] === 'pass' ? a[2] / 2.4 : a[2]) + 25 * a[3]))[0];
  if (!best) return '';
  const [id, what, yards, tds] = best;
  if (!c.name(id)) return '';
  const verb = what === 'pass' ? 'threw for' : what === 'rush' ? 'ran for' : 'caught passes for';
  return `${c.name(id)} ${verb} ${plural(yards, 'yard')}${tds ? ` and ${plural(tds, 'touchdown')}` : ''}.`;
}

function gameStory(c: Ctx, g: Game, kind: NewsKind, mine: string | null): NewsItem {
  const w = winnerOf(g), l = loserOf(g), margin = marginOf(g), score = scoreOf(g);
  const where = !g.neutral && g.awayId === w ? ' It was a road win.' : '';
  const verb = margin <= 3 ? choose(g.id, ['edges', 'survives', 'holds off', 'slips past']) : margin <= 10 ? choose(g.id, ['beats', 'gets past', 'tops', 'handles'])
    : margin <= 24 ? choose(g.id, ['pulls away from', 'beats', 'rolls past', 'takes care of']) : choose(g.id, ['routs', 'hammers', 'runs away from', 'buries']);
  let headline = `${c.tag(w)} ${verb} ${c.tag(l)}, ${score}`;
  if (kind === 'upset') headline = `${c.rank(w) ? `No. ${c.rank(w)} ` : 'Unranked '}${c.school(w)} ${choose(g.id, ['stuns', 'shocks', 'knocks off', 'upsets'])} No. ${c.rank(l)} ${c.school(l)}, ${score}`;
  if (kind === 'blowout') headline = `${c.tag(w)} wins by ${margin}: ${score} over ${c.school(l)}`;
  if (kind === 'shootout') headline = `${g.homeScore + g.awayScore} points: ${c.tag(w)} outlasts ${c.tag(l)}, ${score}`;
  if (g.label && g.kind === 'title') headline = `${c.school(w)} wins the ${g.label}, ${score} over ${c.school(l)}`;
  if (g.label && g.kind === 'playoff') headline = `${g.label}: ${c.school(w)} ${verb} ${c.school(l)}, ${score}`;
  const parts = [leaderLine(c, g, w)];
  if (mine && l === mine) parts.push(leaderLine(c, g, l));
  if (!g.kind) parts.push(`${c.school(w)} is ${c.record(w, g.week)} and ${c.school(l)} is ${c.record(l, g.week)}.${where}`);
  if (g.rivalry) parts.push('It was a rivalry game.');
  return { id: `${kind}:${g.id}`, kind, headline, body: parts.filter(Boolean).join(' '), gameId: g.id, programId: mine ?? w };
}

/** The stories for one week of the current season: regular season or postseason. */
function weekStories(state: LeagueState, week: number): NewsItem[] {
  const { meta } = state;
  const me = meta.userProgramId;
  const games = state.games.filter(g => g.season === meta.season && g.week === week && g.played);
  if (!games.length) return [];
  const c = context(state, week);
  const items: NewsItem[] = [];
  const used = new Set<string>();
  const add = (g: Game, kind: NewsKind, mine: string | null = null) => { if (!used.has(g.id)) { used.add(g.id); items.push(gameStory(c, g, kind, mine)); } };

  const mine = games.find(g => g.homeId === me || g.awayId === me);
  if (mine) {
    const story = gameStory(c, mine, mine.kind === 'title' ? 'title' : mine.kind === 'playoff' ? 'playoff' : 'yours', me);
    const next = state.games.filter(g => g.season === meta.season && g.week > week && !g.kind && (g.homeId === me || g.awayId === me)).sort((a, b) => a.week - b.week)[0];
    if (next) story.body += ` Next: ${next.homeId === me ? `${c.school(next.awayId)} at home` : `at ${c.school(next.homeId)}`} in week ${next.week}.`;
    used.add(mine.id); items.push({ ...story, kind: 'yours' });
  }

  if (week > REGULAR_SEASON_WEEKS) {
    const title = games.filter(g => g.kind === 'playoff' && !state.games.some(x => x.season === meta.season && x.kind === 'playoff' && (x.round ?? 0) > (g.round ?? 0)));
    const final = meta.postseason?.championId ? title.find(g => winnerOf(g) === meta.postseason!.championId) : undefined;
    if (final) { used.add(final.id); items.push({ id: `champion:${final.id}`, kind: 'champion', headline: `${c.school(winnerOf(final))} wins the national championship`, body: `${scoreOf(final)} over ${c.school(loserOf(final))} in the title game. ${leaderLine(c, final, winnerOf(final))}`, gameId: final.id, programId: winnerOf(final) }); }
    for (const g of games.filter(x => x.kind === 'playoff').sort((a, b) => (a.homeSeed ?? 99) - (b.homeSeed ?? 99))) add(g, 'playoff');
    for (const g of games.filter(x => x.kind === 'title').sort((a, b) => (c.rank(winnerOf(a)) || 99) - (c.rank(winnerOf(b)) || 99))) add(g, 'title');
    if (final) for (const a of (meta.postseason?.awards ?? []).filter(x => !/finalist/i.test(x.award) && c.name(x.playerId)).slice(0, 5)) items.push({ id: `award:${a.award}`, kind: 'award', headline: `${c.name(a.playerId)} of ${c.school(a.programId)} wins ${a.award}`, body: 'The full list is on the Awards page.', playerId: a.playerId, programId: a.programId });
    return items.slice(0, ITEMS_MAX);
  }

  // Upsets: a ranked team beaten by an unranked one, or by one at least ten places below it.
  const upsets = games.filter(g => { const w = c.rank(winnerOf(g)), l = c.rank(loserOf(g)); return l > 0 && (w === 0 || w - l >= 10); }).sort((a, b) => c.rank(loserOf(a)) - c.rank(loserOf(b)));
  for (const g of upsets.slice(0, 3)) add(g, 'upset');
  // Games between two ranked teams, best first.
  const ranked = games.filter(g => c.rank(g.homeId) && c.rank(g.awayId)).sort((a, b) => Math.min(c.rank(a.homeId), c.rank(a.awayId)) - Math.min(c.rank(b.homeId), c.rank(b.awayId)));
  for (const g of ranked.slice(0, 3)) add(g, 'ranked');
  for (const g of games.filter(x => x.rivalry).sort((a, b) => marginOf(a) - marginOf(b)).slice(0, 2)) add(g, 'rivalry');

  // The best day anyone had.
  let star: { g: Game; id: string; what: string; yards: number; tds: number; value: number; programId: string } | null = null;
  for (const g of games) for (const [programId, line] of [[g.homeId, g.home], [g.awayId, g.away]] as const) for (const [id, what, yards, tds] of line?.leaders ?? []) {
    const value = (what === 'pass' ? yards / 2.4 : yards) + 25 * tds;
    if (c.name(id) && (!star || value > star.value)) star = { g, id, what, yards, tds, value, programId };
  }
  if (star) {
    const s = star, opponent = s.g.homeId === s.programId ? s.g.awayId : s.g.homeId;
    const did = s.what === 'pass' ? 'threw for' : s.what === 'rush' ? 'ran for' : 'had';
    const unit = s.what === 'rec' ? 'receiving yards' : 'yards';
    items.push({
      id: `star:${week}`, kind: 'star', headline: `${c.name(s.id)} ${did} ${s.yards} ${unit}${s.tds ? ` and ${plural(s.tds, 'touchdown')}` : ''} for ${c.school(s.programId)}`,
      body: `It came ${winnerOf(s.g) === s.programId ? 'in a win over' : 'in a loss to'} ${c.school(opponent)}, ${scoreOf(s.g)}.`, playerId: s.id, programId: s.programId, gameId: s.g.id,
    });
  }
  const blowout = [...games].sort((a, b) => marginOf(b) - marginOf(a))[0];
  if (blowout && marginOf(blowout) >= 35) add(blowout, 'blowout');
  const shootout = [...games].sort((a, b) => b.homeScore + b.awayScore - (a.homeScore + a.awayScore))[0];
  if (shootout && shootout.homeScore + shootout.awayScore >= 85) add(shootout, 'shootout');

  if (week >= 7) {
    const lost = new Set<string>(), played = new Set<string>();
    for (const g of state.games) if (g.season === meta.season && g.played && g.week <= week) { lost.add(loserOf(g)); played.add(g.homeId); played.add(g.awayId); }
    const perfect = state.programs.filter(p => played.has(p.id) && !lost.has(p.id)).sort((a, b) => (c.rank(a.id) || 99) - (c.rank(b.id) || 99));
    if (perfect.length && perfect.length <= 8) items.push({
      id: `unbeaten:${week}`, kind: 'unbeaten', headline: perfect.length === 1 ? `${perfect[0].school} is the last unbeaten team` : `${perfect.length} teams are still unbeaten`,
      body: `${perfect.map(p => `${p.school} (${c.record(p.id, week)})`).join(', ')}.`, programId: perfect[0].id,
    });
  }

  // The coach's own recruiting news for the week.
  const board = state.boards?.find(b => b.programId === me);
  const recruits = new Map((state.recruits ?? []).map(r => [r.id, r]));
  for (const e of (board?.log ?? []).filter(x => x.week === week && /^(Committed to you|Flipped to you)/.test(x.text)).slice(0, 2)) {
    const r = recruits.get(e.recruitId);
    if (r) items.push({ id: `recruiting:${week}:${r.id}`, kind: 'recruiting', headline: `${r.stars}-star ${r.position} ${r.firstName} ${r.lastName} commits to ${c.school(me)}`, body: `${e.text === 'Committed to you' ? 'He chose you over the rest of his list.' : `${e.text}.`} He is from ${r.homeState}.`, programId: me });
  }
  return items.slice(0, ITEMS_MAX);
}

/** Before week 1: who starts on top, and what the coach's school expects. */
function preseasonStories(state: LeagueState): NewsItem[] {
  const players = new Map(state.players.map(p => [p.id, p]));
  const ranking = rankPrograms({ ...state, games: [] }, { playersById: players });
  const programs = new Map(state.programs.map(p => [p.id, p]));
  const top = ranking.order.slice(0, 5).map(id => programs.get(id)!).filter(Boolean);
  const me = programs.get(state.meta.userProgramId)!;
  const myRank = ranking.rank.get(me.id) ?? 0;
  const opener = state.games.filter(g => g.season === state.meta.season && !g.kind && (g.homeId === me.id || g.awayId === me.id)).sort((a, b) => a.week - b.week)[0];
  const items: NewsItem[] = [];
  if (top.length) items.push({ id: 'preseason:top', kind: 'preseason', headline: `${top[0].school} opens the ${state.meta.season} season at No. 1`, body: `The rest of the preseason top five: ${top.slice(1).map(p => p.school).join(', ')}.`, programId: top[0].id });
  items.push({
    id: 'preseason:you', kind: 'preseason', headline: myRank && myRank <= 25 ? `${me.school} starts at No. ${myRank}` : `${me.school} starts outside the Top 25`,
    body: `The roster ranks ${myRank} of ${state.programs.length}.${opener ? ` The opener is ${opener.homeId === me.id ? `at home against ${programs.get(opener.awayId)?.school}` : `at ${programs.get(opener.homeId)?.school}`} in week ${opener.week}.` : ''}`, programId: me.id,
  });
  const signing = state.meta.offseason?.signing;
  const best = signing?.classes.find(row => row.rank === 1);
  if (best) items.push({ id: 'preseason:class', kind: 'signing', headline: `${programs.get(best.programId)?.school} signed the No. 1 recruiting class`, body: `${plural(best.stars[0], 'five-star')} and ${plural(best.stars[1], 'four-star')} among ${plural(best.size, 'signee')}.`, programId: best.programId });
  return items;
}

/** The winter: coaching changes, the portal and signing day, as far as it has got. */
function offseasonStories(state: LeagueState): NewsItem[] {
  const { meta } = state;
  const school = (id: string) => state.programs.find(p => p.id === id)?.school ?? id;
  const items: NewsItem[] = [];
  const signing = meta.offseason?.signing;
  if (signing) {
    const best = signing.classes.find(row => row.rank === 1), mine = signing.classes.find(row => row.programId === meta.userProgramId);
    if (best) items.push({ id: 'signing:top', kind: 'signing', headline: `${school(best.programId)} signs the No. 1 class`, body: `${plural(best.stars[0], 'five-star')} and ${plural(best.stars[1], 'four-star')} among ${plural(best.size, 'signee')}. ${signing.signed.toLocaleString()} prospects signed across the country and ${plural(signing.flips, 'commitment')} flipped on the day.`, programId: best.programId });
    if (mine) items.push({ id: 'signing:you', kind: 'signing', headline: `${school(mine.programId)}'s class ranks No. ${mine.rank}`, body: `${plural(mine.size, 'signee')}: ${mine.stars[0]} five-star, ${mine.stars[1]} four-star, ${mine.stars[2]} three-star.`, programId: mine.programId });
    for (const note of [...signing.notes].reverse().slice(0, 3)) items.push({ id: `signing:${note.name}`, kind: 'signing', headline: `${note.stars}-star ${note.position} ${note.name} signs with ${school(note.to)}`, body: note.from ? `He had been committed to ${school(note.from)}.` : note.over ? `He picked them over ${school(note.over)}.` : `He was the No. ${note.rank} prospect in the class.`, programId: note.to });
  }
  const portal = meta.portal;
  if (portal) {
    items.push({ id: 'portal:count', kind: 'portal', headline: portal.closed ? `The portal closes: ${portal.moved} players have new schools` : `${portal.entered} players are in the transfer portal`, body: portal.closed ? `${portal.entered} entered. ${portal.returned} went back to their old school and ${portal.leftSport} left the game.` : `Day ${portal.day} of 10. ${portal.moved} have picked a new school so far.` });
    for (const move of portal.news.filter(m => m.to && m.to !== m.from).slice(0, 3)) items.push({ id: `portal:${move.playerId}`, kind: 'portal', headline: `${move.position} ${move.name} transfers from ${school(move.from)} to ${school(move.to!)}`, body: `He was rated ${move.overall} overall.`, playerId: move.playerId, programId: move.to! });
  }
  const carousel = meta.carousel;
  if (carousel && carousel.season === (meta.offseason?.season ?? meta.season)) {
    const changes = carousel.moves.filter(m => m.why !== 'you').length;
    if (changes) items.push({ id: 'coach:count', kind: 'coach', headline: `${plural(changes, 'head coaching job')} changed hands this winter`, body: `${carousel.moves.filter(m => m.why === 'fired').length} fired, ${carousel.moves.filter(m => m.why === 'retired').length} retired and ${carousel.moves.filter(m => m.why === 'left').length} left for other jobs.` });
    for (const m of carousel.moves.slice(0, 4)) items.push({
      id: m.why === 'you' ? 'coach:you' : `coach:${m.programId}`, kind: 'coach',
      headline: m.why === 'you' ? `You are the new GM at ${school(m.programId)}` : m.why === 'fired' ? `${school(m.programId)} fires ${m.out || 'its head coach'}${m.record ? ` after a ${m.record[0]}-${m.record[1]} season` : ''}` : m.why === 'retired' ? `${m.out} retires at ${school(m.programId)}` : `${m.out} leaves ${school(m.programId)}`,
      body: m.why === 'you' ? (m.in && m.in !== 'You' ? `${m.in} is the head coach.` : 'You run the program now.') : `${m.in} takes over${m.from ? `, coming from ${school(m.from)} where he was ${m.fromRole === 'HC' ? 'head coach' : 'a coordinator'}` : ''}.`, programId: m.programId,
    });
  }
  const left = meta.offseason?.left ?? [];
  const drafted = left.filter(p => p.reason === 'draft');
  if (left.length) items.push({ id: 'departures', kind: 'yours', headline: `${plural(left.length, 'player')} left ${school(meta.userProgramId)}`, body: drafted.length ? `${plural(drafted.length, 'player')} went to the draft, led by ${drafted[0].position} ${drafted[0].name}.` : 'None of them went to the draft.', programId: meta.userProgramId });
  return items.slice(0, ITEMS_MAX);
}

const OFFSEASON_PHASES = new Set(['departures', 'portal', 'development', 'incoming']);

/** Weeks of the current season with played games, oldest first; 0 is the preseason. None once the winter starts. */
export function newsWeeks(state: LeagueState): number[] {
  if (OFFSEASON_PHASES.has(state.meta.phase)) return [];
  const weeks = new Set<number>([0]);
  for (const g of state.games) if (g.season === state.meta.season && g.played) weeks.add(g.week);
  return [...weeks].sort((a, b) => a - b);
}

/** The news for a week of this season, or the latest there is. In the winter the latest is the offseason's. */
export function newsPage(state: LeagueState, week?: number): NewsPage {
  const weeks = newsWeeks(state);
  const latest = weeks[weeks.length - 1];
  if (OFFSEASON_PHASES.has(state.meta.phase)) return { title: 'The offseason', week: null, items: offseasonStories(state), weeks };
  const w = week !== undefined && weeks.includes(week) ? week : latest;
  if (w === 0) return { title: `${state.meta.season} preseason`, week: 0, items: preseasonStories(state), weeks };
  const kind = state.games.find(g => g.season === state.meta.season && g.week === w && g.kind);
  const title = w <= REGULAR_SEASON_WEEKS ? `Week ${w}` : kind?.kind === 'title' ? 'Conference championships' : kind?.round ? (kind.label ?? 'Playoff') : 'Postseason';
  return { title, week: w, items: weekStories(state, w), weeks };
}

/** The top few stories right now, for the league's front page. */
export const headlines = (state: LeagueState, count = 3): NewsItem[] => newsPage(state).items.slice(0, count);
