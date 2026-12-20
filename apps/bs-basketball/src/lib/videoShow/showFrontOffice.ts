/**
 * Team Spotlight video show — the front-office topics (BS Hoops).
 *
 * The viewer is the GM, so the show should be about what the GM did and what
 * he has to decide next: the moves he just made, the contracts coming up,
 * and the trades around the league. These topics are built from the save
 * (the transaction log, contracts, box-score stats) and carry nothing but
 * facts as their notes, so the writer has something real to argue about
 * instead of a stock debate. Pure (client-safe).
 */
import type { BasketballPlayer, BasketballTeam } from '@bs/sport-basketball';
import type { FetchOptions } from '../ai/aiSpotlight';
import type { TransactionEntry } from '../transactions/transactions';
import type { SpotlightStory, StoryCategory } from '../show/spotlight';

export interface FrontOfficeTopic {
  kind: 'moves' | 'contracts' | 'leagueTrade';
  headline: string;
  icon: string;
  exchanges: { speakerId: 'stats' | 'hottake'; text: string }[];
  playerIds?: string[];
}

/** In season, a move is news for this many days. */
export const MOVE_WINDOW_DAYS = 21;
/** The deadline is worth a mention this many days out. */
const DEADLINE_WINDOW_DAYS = 21;
const MAX_MOVES = 4;

const fullName = (p: BasketballPlayer) => `${p.firstName} ${p.lastName}`;
const money = (n: number) => `$${(n / 1_000_000).toFixed(1)}M`;
const inSeason = (phase: string) => phase === 'regular_season' || phase === 'playoffs';

function salaryIn(p: BasketballPlayer, season: number): number {
  const y = p.contract?.years.find(yr => yr.season === season);
  return y ? y.baseSalary + y.proratedBonus : 0;
}

/** The last season the player's contract covers (null: unsigned). */
function lastContractSeason(p: BasketballPlayer): number | null {
  const years = p.contract?.years ?? [];
  return years.length ? Math.max(...years.map(y => y.season)) : null;
}

/** "18.2 points, 6.1 rebounds and 4.0 assists a game", or null before he has played. */
function perGame(p: BasketballPlayer): string | null {
  const s = p.seasonStats;
  const gp = s?.gamesPlayed ?? 0;
  if (!s || gp <= 0) return null;
  const f = (n: number) => (n / gp).toFixed(1);
  return `${f(s.points)} points, ${f(s.totalRebounds)} rebounds and ${f(s.assists)} assists a game`;
}

/** A player in a sentence or two: who he is, what he's producing, what he's paid. */
export function playerFact(p: BasketballPlayer, season: number, teamOf: Map<string, BasketballTeam>): string {
  const team = teamOf.get(p.id as string);
  const line = perGame(p);
  let out = `${fullName(p)} is ${p.age}, a ${p.ratings.overall} overall ${p.sportData.position}${team ? ` for ${team.city}` : ''}${line ? `, at ${line}` : ''}.`;
  const pay = salaryIn(p, season);
  const last = lastContractSeason(p);
  if (pay > 0 && last != null) {
    const left = last - season;
    out += ` He makes ${money(pay)} this season, ${left <= 0 ? 'the last year of his deal' : `with ${left} more ${left === 1 ? 'year' : 'years'} after it`}.`;
  }
  return out;
}

/** Each rostered player's current team. */
const teamOfCache = new WeakMap<FetchOptions, Map<string, BasketballTeam>>();
function teamOfPlayer(opts: FetchOptions): Map<string, BasketballTeam> {
  let m = teamOfCache.get(opts);
  if (!m) {
    m = new Map();
    for (const t of opts.allTeams) for (const id of t.playerIds) m.set(id as string, t);
    teamOfCache.set(opts, m);
  }
  return m;
}

/** Players a transaction names, best first. */
function playersNamed(tx: TransactionEntry, players: BasketballPlayer[]): BasketballPlayer[] {
  const text = `${tx.summary} ${tx.detail}`;
  return players.filter(p => text.includes(fullName(p))).sort((a, b) => b.ratings.overall - a.ratings.overall);
}

function isRecent(tx: TransactionEntry, opts: FetchOptions): boolean {
  if (inSeason(opts.phase)) return tx.season === opts.season && (tx.day == null || opts.dayIndex - tx.day <= MOVE_WINDOW_DAYS);
  // Offseason and preseason: everything since last season ended is still news.
  return tx.season >= opts.season;
}

const MOVE_KINDS = new Set<TransactionEntry['kind']>(['trade', 'signing', 'release', 'draft']);

/** "Trade: Dallas Mavericks ↔ Utah Jazz" reads badly on a lower third. */
function moveHeadline(tx: TransactionEntry, team: BasketballTeam, teamById: Map<string, BasketballTeam>): string {
  if (tx.kind !== 'trade') return tx.summary;
  const other = tx.teamIds.map(id => teamById.get(id as string)).find(t => t && t.id !== team.id);
  return other ? `${team.city} make a trade with the ${other.name}` : `${team.city} make a trade`;
}

/** What the move was, as a sentence a host could say. */
function moveNote(tx: TransactionEntry): string {
  if (tx.kind === 'trade') return `The trade: ${tx.detail}`;
  const summary = tx.summary.replace(/\.$/, '');
  return tx.detail ? `${summary}. ${tx.detail}` : `${summary}.`;
}

/** The GM's own recent moves: what he did, and who the players are. */
function movesTopic(opts: FetchOptions, teamById: Map<string, BasketballTeam>): FrontOfficeTopic | null {
  const { team } = opts;
  const mine = (opts.transactions ?? []).filter(tx => MOVE_KINDS.has(tx.kind) && tx.teamIds.includes(team.id) && isRecent(tx, opts));
  if (!mine.length) return null;
  // Newest first (the log's order); a draft class shouldn't crowd out a trade.
  let drafts = 0;
  const moves = mine.filter(tx => tx.kind !== 'draft' || ++drafts <= 2).slice(0, MAX_MOVES);
  const named = [...new Set(moves.flatMap(tx => playersNamed(tx, opts.allPlayers)))].slice(0, 4);
  const headline = moves.length === 1
    ? moveHeadline(moves[0], team, teamById)
    : `${team.city}'s front office has been busy: ${moves.length} moves`;
  return {
    kind: 'moves',
    headline,
    icon: moves.some(tx => tx.kind === 'trade') ? '🔄' : '✍️',
    exchanges: [
      ...moves.map(tx => ({ speakerId: 'stats' as const, text: moveNote(tx) })),
      ...named.map(p => ({ speakerId: 'stats' as const, text: playerFact(p, opts.season, teamOfPlayer(opts)) })),
      { speakerId: 'hottake', text: `That's what the ${team.city} front office did. The question is whether it was the right call, and what it cost.` },
    ],
    playerIds: named.map(p => p.id as string),
  };
}

/** Contracts that run out with this season, best player first. */
export function expiringContracts(opts: FetchOptions): BasketballPlayer[] {
  return opts.roster
    .filter(p => { const last = lastContractSeason(p); return last != null && last <= opts.season; })
    .sort((a, b) => b.ratings.overall - a.ratings.overall);
}

/** Who's up for a new deal, what they make, and how much room there is. */
function contractsTopic(opts: FetchOptions): FrontOfficeTopic | null {
  const { team, season } = opts;
  const expiring = expiringContracts(opts);
  if (!expiring.length) return null;
  const top = expiring.slice(0, 3);
  // A weekly show shouldn't open this topic on the same name every week, so
  // the lead rotates among the players close to the best of them.
  const leads = top.filter(p => top[0].ratings.overall - p.ratings.overall <= 4);
  const lead = inSeason(opts.phase) ? leads[Math.floor(opts.dayIndex / 7) % leads.length] : top[0];
  const rest = expiring.length - 1;
  const now = !inSeason(opts.phase) && opts.phase !== 'preseason';
  const headline = now
    ? `Decision time on ${fullName(lead)}${rest ? ` and ${rest} more free ${rest === 1 ? 'agent' : 'agents'}` : ''}`
    : `${fullName(lead)}${rest ? ` and ${rest} more` : ''} headed for free agency this summer`;

  const notes: FrontOfficeTopic['exchanges'] = [
    { speakerId: 'stats', text: `${expiring.length === 1 ? 'One contract is' : `${expiring.length} contracts are`} up ${now ? 'right now' : 'after this season'}: ${expiring.slice(0, 5).map(fullName).join(', ')}.` },
    ...[lead, ...top.filter(p => p !== lead)].map(p => ({ speakerId: 'stats' as const, text: playerFact(p, season, teamOfPlayer(opts)) })),
  ];
  const committed = opts.roster.reduce((sum, p) => sum + salaryIn(p, season + 1), 0);
  const cap = team.capState;
  if (cap && cap.salaryCap > 0) {
    const room = cap.salaryCap - cap.currentPayroll;
    notes.push({
      speakerId: 'stats',
      text: `Payroll is ${money(cap.currentPayroll)} against a ${money(cap.salaryCap)} cap, ${room >= 0 ? `${money(room)} under` : `${money(-room)} over`}. ${money(committed)} is already committed for next season.`,
    });
  }
  const toDeadline = (opts.tradeDeadlineDay ?? 0) - opts.dayIndex;
  if (opts.phase === 'regular_season' && toDeadline > 0 && toDeadline <= DEADLINE_WINDOW_DAYS) {
    notes.push({ speakerId: 'stats', text: `The trade deadline is ${toDeadline} ${toDeadline === 1 ? 'day' : 'days'} away, so an expiring deal is also a trade chip.` });
  }
  notes.push({ speakerId: 'hottake', text: `Somebody gets paid and somebody walks. Who is it?` });
  return { kind: 'contracts', headline, icon: '💰', exchanges: notes, playerIds: [lead, ...top.filter(p => p !== lead)].map(p => p.id as string) };
}

/** The biggest recent trade the GM wasn't part of. */
function leagueTradeTopic(opts: FetchOptions, teamById: Map<string, BasketballTeam>): FrontOfficeTopic | null {
  const { team } = opts;
  const trades = (opts.transactions ?? [])
    .filter(tx => tx.kind === 'trade' && !tx.teamIds.includes(team.id) && isRecent(tx, opts))
    .slice(0, 8)
    .map(tx => ({ tx, named: playersNamed(tx, opts.allPlayers) }))
    .filter(t => t.named.length > 0)
    .sort((a, b) => b.named[0].ratings.overall - a.named[0].ratings.overall);
  const best = trades[0];
  if (!best) return null;
  const sides = best.tx.teamIds.map(id => teamById.get(id as string)).filter((t): t is BasketballTeam => !!t);
  const star = best.named[0];
  const headline = sides.length === 2
    ? `${fullName(star)} on the move: ${sides[0].city} and ${sides[1].city} make a trade`
    : `${fullName(star)} on the move`;
  return {
    kind: 'leagueTrade',
    headline,
    icon: '🔄',
    exchanges: [
      { speakerId: 'stats', text: `Around the league. ${moveNote(best.tx)}` },
      ...best.named.slice(0, 2).map(p => ({ speakerId: 'stats' as const, text: playerFact(p, opts.season, teamOfPlayer(opts)) })),
      { speakerId: 'hottake', text: `So who won that one, and does it change anything for ${team.city}?` },
    ],
    playerIds: best.named.slice(0, 2).map(p => p.id as string),
  };
}

/**
 * The front-office topics for this episode, in the order the show should
 * run them: the GM's moves, the contracts coming up, the league's big trade.
 */
export function buildFrontOfficeTopics(opts: FetchOptions | null): FrontOfficeTopic[] {
  if (!opts) return [];
  const teamById = new Map(opts.allTeams.map(t => [t.id as string, t]));
  return [movesTopic(opts, teamById), contractsTopic(opts), leagueTradeTopic(opts, teamById)]
    .filter((t): t is FrontOfficeTopic => !!t);
}

/**
 * The Hoops Tonight storylines the show can still fall back on, most
 * specific first. The broad ones (the record, a stat callout) go last: with
 * three storylines an episode they used to be the whole show.
 */
const STORY_ORDER: StoryCategory[] = [
  'Injury', 'Star Watch', 'Playoff Picture', 'Breakout', 'Streak', 'Upset', 'Statement', 'Rivalry', 'Discipline',
  'MVP Race', 'Cap', 'Young Core', 'Record', 'By the Numbers', 'Your Team', 'AI',
];

export function orderStories(stories: SpotlightStory[], opts: { hasGame: boolean; hasContracts: boolean }): SpotlightStory[] {
  const rank = (s: SpotlightStory) => { const i = STORY_ORDER.indexOf(s.category); return i < 0 ? STORY_ORDER.length : i; };
  return stories
    // The last game already gets its own breakdown; the contracts topic covers the cap.
    .filter(s => !(opts.hasGame && s.category === 'Your Team') && !(opts.hasContracts && s.category === 'Cap'))
    .map((s, i) => ({ s, i }))
    .sort((a, b) => rank(a.s) - rank(b.s) || a.i - b.i)
    .map(x => x.s);
}

/**
 * A storyline's notes for the writer: the headline, which is the one real
 * fact in it. The stock debate lines written for the text recap are left
 * out. They invent detail ("the defensive rating was elite") that the
 * writer then treats as fact.
 */
export function storyNotes(story: SpotlightStory): FrontOfficeTopic['exchanges'] {
  const fact = story.headline.replace(/\s+—\s+/g, ', ').replace(/[.!?]*$/, '.');
  return [{ speakerId: 'stats', text: fact }];
}
