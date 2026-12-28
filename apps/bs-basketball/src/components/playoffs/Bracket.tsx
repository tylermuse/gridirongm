'use client';

/**
 * The playoff bracket, drawn as a bracket at every screen width.
 *
 *   - `ConferenceTree`: one conference as First Round → Semis → Conf Finals
 *     with connector lines, so who plays the winner of what is on the page
 *     instead of in the reader's head.
 *   - `StackedBracket` (below xl): the two trees with the Finals between them,
 *     three columns wide, so a phone shows a whole conference without side
 *     scrolling. `WideBracket` (xl+): East ← Finals → West.
 *   - `PlayInStrip`: the three play-in games of a conference in one row, each
 *     saying what winning and losing it leads to.
 *   - `PathCard`: the user's own road, step by step, to the Finals.
 *
 * The user's road is drawn on the tree as well: series they are (or were) in
 * are outlined, the ones a win leads to are dashed, and the lines between them
 * are in the accent color.
 */

import Link from 'next/link';
import type { CSSProperties, ReactNode } from 'react';
import { TeamLogo } from '@/components/ui/TeamLogo';
import {
  describeOpponent,
  openSlotHint,
  slotFeeder,
  type PathState,
  type PathStep,
  type PlayoffBracket,
  type PlayoffSeries,
  type SeriesSlot,
} from '@/lib/playoffs';
import type { BasketballTeam } from '@bs/sport-basketball';

type Conference = 'Eastern' | 'Western';

/** Everything the bracket pieces need to draw a series. */
export interface BracketView {
  bracket: PlayoffBracket;
  teamById: Map<string, BasketballTeam>;
  userTeamId: string | null;
  /** The user's road: series id → where they stand in it. */
  path: Map<string, PathState>;
  /** Final score of each single-game series (the play-in), by series id. */
  scores: Map<string, { a: number; b: number }>;
}

/** Three round columns with a narrow lane between each for the connectors. */
const TRACKS = 'minmax(0, 1fr) 0.75rem minmax(0, 1fr) 0.75rem minmax(0, 1fr)';
const ROUND_LABELS = ['First Round', 'Semifinals', 'Conf Finals'];
/** Spoken name of a series' round: the column labels are only visual. */
const ROUND_SPOKEN: Record<number, string> = {
  0: 'Play-In', 1: 'First Round', 2: 'Conference Semifinals', 3: 'Conference Finals', 4: 'Finals',
};

// ===========================================================================
// Lines
// ===========================================================================

/** off: not on the user's road. ahead: where a win would take them. done:
 *  a series they already won. */
type Tone = 'off' | 'ahead' | 'done';

function toneOf(view: BracketView, series: PlayoffSeries | undefined): Tone {
  const state = series ? view.path.get(series.id) : undefined;
  if (state === 'won') return 'done';
  if (state === 'now' || state === 'ahead') return 'ahead';
  return 'off';
}

function stroke(tone: Tone): string {
  if (tone === 'done') return '2px solid var(--accent)';
  if (tone === 'ahead') return '2px solid color-mix(in srgb, var(--accent) 55%, transparent)';
  return '1px solid color-mix(in srgb, var(--text-sec) 45%, transparent)';
}

function strongest(a: Tone, b: Tone): Tone {
  if (a === 'done' || b === 'done') return 'done';
  if (a === 'ahead' || b === 'ahead') return 'ahead';
  return 'off';
}

/** Joins two stacked series to the one their winners meet in: an arm from the
 *  middle of each, meeting halfway, and a stub into the next card. It spans
 *  the grid rows of both series, so 25% / 75% are their centers. */
function Connector({ upper, lower, mirror, style }: { upper: Tone; lower: Tone; mirror: boolean; style: CSSProperties }) {
  return (
    <div className="relative" style={{ ...style, transform: mirror ? 'scaleX(-1)' : undefined }} aria-hidden>
      <div className="absolute left-0 right-1/2 rounded-tr-md" style={{ top: '25%', bottom: '50%', borderTop: stroke(upper), borderRight: stroke(upper) }} />
      <div className="absolute left-0 right-1/2 rounded-br-md" style={{ top: '50%', bottom: '25%', borderBottom: stroke(lower), borderRight: stroke(lower) }} />
      <div className="absolute left-1/2 right-0" style={{ top: '50%', borderTop: stroke(strongest(upper, lower)) }} />
    </div>
  );
}

function VerticalLine({ tone }: { tone: Tone }) {
  return <div className="h-full" style={{ borderLeft: stroke(tone) }} aria-hidden />;
}

// ===========================================================================
// Series card
// ===========================================================================

type CardSize = 'md' | 'lg';

function SlotRow({ view, series, slot, size }: { view: BracketView; series: PlayoffSeries; slot: SeriesSlot; size: CardSize }) {
  const teamId = slot === 'A' ? series.teamA : series.teamB;
  const team = teamId ? view.teamById.get(teamId) : null;
  const height = size === 'lg' ? 'h-10' : 'h-8 sm:h-9';
  // Below 350px (small phones, and larger ones in zoomed display mode) the
  // row gives up padding so "WAS 120" still fits a play-in card whole.
  const pad = size === 'lg' ? 'px-3 gap-2.5' : 'px-1.5 max-[350px]:px-1 sm:px-2 gap-1 sm:gap-2';
  // A played single game shows its score, a series its games won.
  const single = (series.winsNeeded ?? 4) === 1;
  const score = single ? view.scores.get(series.id) : undefined;
  // Seed numbers give way first when a row runs out of room: on the very
  // narrowest phones, and on any phone once a three-digit score moves in
  // (the widest abbreviations would otherwise be cut off).
  const seedCls = `${score ? 'hidden sm:block' : 'hidden min-[350px]:block'} text-[10px] w-3 shrink-0 text-center opacity-50 tabular-nums`;

  if (!team) {
    const hint = openSlotHint(view.bracket, series, slot);
    return (
      <div className={`flex items-center ${pad} ${height}`}>
        {hint?.seed != null && size !== 'lg' && <span className={seedCls}>{hint.seed}</span>}
        {hint && (
          <span className={`${size === 'lg' ? 'text-sm' : 'text-[11px]'} italic text-[var(--text-sec)] truncate pr-0.5`}>{hint.text}</span>
        )}
      </div>
    );
  }

  const decided = series.winnerTeamId != null;
  const isWinner = decided && series.winnerTeamId === team.id;
  // The user's franchise is findable at a glance wherever it lands: an accent
  // tint, a left bar and its name in the accent color. A star joins only when
  // the row itself has room (a container query, not a breakpoint: the same
  // row is 109px wide on a phone, 184px on a tablet and 125px in the seven
  // columns of the desktop bracket, where the star would cut "GSW" short).
  const isUser = view.userTeamId === team.id;
  const seed = slot === 'A' ? series.seedA : series.seedB;
  // Nothing at all before a series tips off: a column of 0s says less than a blank.
  const wins = slot === 'A' ? series.winsA : series.winsB;
  const started = decided || series.winsA + series.winsB > 0;
  const figure = single ? (score ? (slot === 'A' ? score.a : score.b) : decided ? wins : '') : started ? wins : '';

  return (
    <Link
      href={`/team/${team.id}`}
      className={`@container flex items-center ${pad} ${height} transition-colors`}
      style={{
        opacity: decided && !isWinner ? 0.55 : 1,
        background: isUser ? 'color-mix(in srgb, var(--accent) 14%, transparent)' : undefined,
        boxShadow: isUser ? 'inset 3px 0 0 0 var(--accent)' : undefined,
      }}
    >
      {seed != null && size !== 'lg' && <span className={seedCls}>{seed}</span>}
      <TeamLogo
        abbreviation={team.abbreviation}
        primaryColor={team.primaryColor}
        secondaryColor={team.secondaryColor}
        size={size === 'lg' ? 'sm' : 'xs'}
      />
      <span
        className={`${size === 'lg' ? 'text-sm' : 'text-xs'} truncate flex-1 min-w-0 ${isWinner || isUser ? 'font-bold' : 'font-semibold'}`}
        style={isUser ? { color: 'var(--accent)' } : undefined}
      >
        {size === 'lg' ? `${team.city} ${team.name}` : team.abbreviation}
        {isUser && <span className={`ml-1 text-[9px] font-bold align-middle ${size === 'lg' ? '' : 'hidden @min-[7.75rem]:inline'}`}>★</span>}
      </span>
      <span
        className={`${single ? 'text-[11px] sm:text-xs font-bold' : 'text-sm font-black'} tabular-nums shrink-0 text-right`}
        style={{ color: isWinner ? 'var(--accent)' : undefined, minWidth: '0.75rem' }}
      >
        {figure}
      </span>
    </Link>
  );
}

/** Two slots, one over the other. Outlined when the user's team is in it;
 *  dashed when it is still ahead on their road. */
export function SeriesCard({ view, series, size = 'md' }: {
  view: BracketView;
  series: PlayoffSeries;
  size?: CardSize;
}) {
  const userIn = !!view.userTeamId && (series.teamA === view.userTeamId || series.teamB === view.userTeamId);
  const ahead = !userIn && view.path.get(series.id) === 'ahead';
  return (
    <div
      role="group"
      aria-label={ROUND_SPOKEN[series.round] ?? series.roundName}
      className="w-full min-w-0 rounded-lg border bg-[var(--surface)] overflow-hidden"
      style={{
        borderColor: userIn ? 'var(--accent)' : ahead ? 'color-mix(in srgb, var(--accent) 65%, transparent)' : 'var(--border)',
        borderStyle: ahead ? 'dashed' : 'solid',
      }}
    >
      <SlotRow view={view} series={series} slot="A" size={size} />
      <div className="h-px" style={{ background: 'var(--border)' }} />
      <SlotRow view={view} series={series} slot="B" size={size} />
    </div>
  );
}

// ===========================================================================
// One conference as a tree
// ===========================================================================

function RoundLabels({ mirror = false, className = '' }: { mirror?: boolean; className?: string }) {
  return (
    <div className={`grid ${className}`} style={{ gridTemplateColumns: TRACKS }} aria-hidden>
      {ROUND_LABELS.map((label, i) => (
        <div
          key={label}
          className="text-[9px] sm:text-[10px] uppercase tracking-wider sm:tracking-widest text-center font-bold text-[var(--text-sec)] truncate"
          style={{ gridColumn: mirror ? 5 - 2 * i : 1 + 2 * i, gridRow: 1 }}
        >
          {label}
        </div>
      ))}
    </div>
  );
}

/** First Round (4 series) → Semifinals (2) → Conf Finals (1) on a 4-row grid:
 *  a first-round series takes one row, a semifinal two, the conference final
 *  all four, each centered in its rows so the connectors meet them mid-card.
 *
 *  `mirror` runs it right to left (the West at xl+). `exit` draws the line
 *  from the conference final toward the Finals: below or above it when the
 *  conferences are stacked. */
export function ConferenceTree({ view, conference, mirror = false, exit = 'none' }: {
  view: BracketView;
  conference: Conference;
  mirror?: boolean;
  exit?: 'none' | 'down' | 'up';
}) {
  const of = (round: number) => (view.bracket.rounds[round] ?? []).filter(s => s.conference === conference);
  const r1 = of(0);
  const sf = of(1);
  const cf = of(2)[0];
  const col = (n: number) => (mirror ? 6 - n : n);
  const exitTone = toneOf(view, cf);

  return (
    <div className="grid" style={{ gridTemplateColumns: TRACKS, gridTemplateRows: 'repeat(4, minmax(0, 1fr))' }}>
      {r1.map((s, i) => (
        <div key={s.id} className="flex items-center py-1" style={{ gridColumn: col(1), gridRow: i + 1 }}>
          <SeriesCard view={view} series={s} />
        </div>
      ))}
      {[0, 1].map(i => (
        <Connector
          key={i}
          upper={toneOf(view, r1[2 * i])}
          lower={toneOf(view, r1[2 * i + 1])}
          mirror={mirror}
          style={{ gridColumn: col(2), gridRow: `${2 * i + 1} / span 2` }}
        />
      ))}
      {sf.map((s, i) => (
        <div key={s.id} className="flex items-center" style={{ gridColumn: col(3), gridRow: `${2 * i + 1} / span 2` }}>
          <SeriesCard view={view} series={s} />
        </div>
      ))}
      <Connector
        upper={toneOf(view, sf[0])}
        lower={toneOf(view, sf[1])}
        mirror={mirror}
        style={{ gridColumn: col(4), gridRow: '1 / span 4' }}
      />
      {cf && (
        <div className="flex flex-col" style={{ gridColumn: col(5), gridRow: '1 / span 4' }}>
          <div className="flex-1 flex justify-center">{exit === 'up' && <VerticalLine tone={exitTone} />}</div>
          <SeriesCard view={view} series={cf} />
          <div className="flex-1 flex justify-center">{exit === 'down' && <VerticalLine tone={exitTone} />}</div>
        </div>
      )}
    </div>
  );
}

// ===========================================================================
// Finals
// ===========================================================================

/** The Finals with the conference champions in page order: `order[0]`'s
 *  champion on top, so each row sits on the side its conference comes from. */
function finalsSlots(view: BracketView, finals: PlayoffSeries, order: [Conference, Conference]): [SeriesSlot, SeriesSlot] {
  const confOf = (slot: SeriesSlot): Conference | null => {
    const teamId = slot === 'A' ? finals.teamA : finals.teamB;
    if (teamId) return view.bracket.seedInfo[teamId]?.conference ?? null;
    // Open slot: the conference final that feeds it.
    const feeder = (view.bracket.rounds[2] ?? []).find(s => s.next?.seriesId === finals.id && s.next.slot === slot);
    return feeder && feeder.conference !== 'Finals' ? feeder.conference : null;
  };
  return confOf('A') === order[1] || confOf('B') === order[0] ? ['B', 'A'] : ['A', 'B'];
}

function FinalsCard({ view, finals, order, size }: {
  view: BracketView;
  finals: PlayoffSeries;
  order: [Conference, Conference];
  size: CardSize;
}) {
  const [top, bottom] = finalsSlots(view, finals, order);
  return (
    <div
      role="group"
      aria-label="Finals"
      className="w-full min-w-0 rounded-lg border-2 bg-[var(--surface)] overflow-hidden"
      style={{ borderColor: 'var(--accent)' }}
    >
      <div
        aria-hidden
        className="flex items-center justify-between gap-2 px-2 py-1 text-[10px] font-bold uppercase tracking-widest"
        style={{ background: 'color-mix(in srgb, var(--accent) 12%, transparent)', color: 'var(--accent)' }}
      >
        <span className="truncate">🏆 {size === 'lg' ? 'The Finals' : 'Finals'}</span>
        {size === 'lg' && <span className="opacity-80 shrink-0">Best of 7</span>}
      </div>
      <SlotRow view={view} series={finals} slot={top} size={size} />
      <div className="h-px" style={{ background: 'var(--border)' }} />
      <SlotRow view={view} series={finals} slot={bottom} size={size} />
    </div>
  );
}

// ===========================================================================
// Whole bracket
// ===========================================================================

function ConferenceTitle({ conference, mine, className = '', style }: { conference: Conference; mine: boolean; className?: string; style?: CSSProperties }) {
  return (
    <h2
      className={`text-[11px] uppercase tracking-widest font-bold truncate ${className}`}
      style={{ color: mine ? 'var(--accent)' : 'var(--text-sec)', ...style }}
    >
      {conference} Conference
    </h2>
  );
}

/** Key for the highlight, shown while the user still has a road ahead. */
function PathLegend({ view, className = '' }: { view: BracketView; className?: string }) {
  const live = [...view.path.values()].some(state => state === 'now' || state === 'ahead');
  if (!live) return null;
  return (
    <span className={`inline-flex items-center gap-1.5 text-[10px] font-semibold text-[var(--text-sec)] whitespace-nowrap ${className}`}>
      <span
        className="inline-block w-4 h-2.5 rounded-[3px] border border-dashed"
        style={{ borderColor: 'color-mix(in srgb, var(--accent) 75%, transparent)' }}
        aria-hidden
      />
      Your path
    </span>
  );
}

/** Below xl: `top` conference, the Finals, then the other one. Three columns
 *  wide, so nothing scrolls sideways; the conference finals connect down and
 *  up into the Finals. */
export function StackedBracket({ view, top }: { view: BracketView; top: Conference }) {
  const bottom: Conference = top === 'Eastern' ? 'Western' : 'Eastern';
  const finals = view.bracket.rounds[3]?.[0];
  const userConf = view.userTeamId ? view.bracket.seedInfo[view.userTeamId]?.conference : undefined;
  const cfOf = (conf: Conference) => (view.bracket.rounds[2] ?? []).find(s => s.conference === conf);
  return (
    <div className="max-w-xl mx-auto">
      <div className="flex items-baseline justify-between gap-2 mb-1.5">
        <ConferenceTitle conference={top} mine={userConf === top} />
        <PathLegend view={view} />
      </div>
      <RoundLabels className="mb-0.5" />
      <ConferenceTree view={view} conference={top} exit="down" />
      <div className="grid h-3" style={{ gridTemplateColumns: TRACKS }}>
        <div className="flex justify-center" style={{ gridColumn: 5 }}><VerticalLine tone={toneOf(view, cfOf(top))} /></div>
      </div>
      {finals && <FinalsCard view={view} finals={finals} order={[top, bottom]} size="lg" />}
      <div className="grid items-end" style={{ gridTemplateColumns: TRACKS }}>
        <ConferenceTitle conference={bottom} mine={userConf === bottom} className="pt-3 pb-0.5" style={{ gridColumn: '1 / span 4' }} />
        <div className="flex justify-center self-stretch" style={{ gridColumn: 5 }}><VerticalLine tone={toneOf(view, cfOf(bottom))} /></div>
      </div>
      <ConferenceTree view={view} conference={bottom} exit="up" />
      <RoundLabels className="mt-0.5" />
    </div>
  );
}

/** xl+: the symmetric tree, East on the left running right, West mirrored. */
export function WideBracket({ view }: { view: BracketView }) {
  const finals = view.bracket.rounds[3]?.[0];
  const cfOf = (conf: Conference) => (view.bracket.rounds[2] ?? []).find(s => s.conference === conf);
  const stub = (conf: Conference) => (
    <div className="w-3 shrink-0" style={{ borderTop: stroke(toneOf(view, cfOf(conf))) }} aria-hidden />
  );
  const userConf = view.userTeamId ? view.bracket.seedInfo[view.userTeamId]?.conference : undefined;
  return (
    <div className="flex items-stretch">
      <div className="min-w-0" style={{ flex: '3 1 0%' }}>
        <ConferenceTitle conference="Eastern" mine={userConf === 'Eastern'} className="mb-1.5" />
        <RoundLabels className="mb-1" />
        <ConferenceTree view={view} conference="Eastern" />
      </div>
      <div className="min-w-0 flex flex-col" style={{ flex: '1.15 1 0%' }}>
        {/* Same two header rows as the trees, so the card lines up with the conference finals. */}
        <div className="text-[11px] mb-1.5 flex justify-center items-baseline">
          <span aria-hidden>&nbsp;</span>
          <PathLegend view={view} />
        </div>
        <div className="text-[10px] mb-1" aria-hidden>&nbsp;</div>
        <div className="flex-1 flex items-center">
          {stub('Eastern')}
          {finals && <FinalsCard view={view} finals={finals} order={['Eastern', 'Western']} size="md" />}
          {stub('Western')}
        </div>
      </div>
      <div className="min-w-0" style={{ flex: '3 1 0%' }}>
        <ConferenceTitle conference="Western" mine={userConf === 'Western'} className="mb-1.5 text-right" />
        <RoundLabels mirror className="mb-1" />
        <ConferenceTree view={view} conference="Western" mirror />
      </div>
    </div>
  );
}

// ===========================================================================
// Play-in
// ===========================================================================

/** What winning and losing each play-in game leads to, or (once played) where
 *  each team went. */
function playInOutcome(view: BracketView, series: PlayoffSeries): [string, string] {
  const winnerGoes = series.feedsSeed != null ? `#${series.feedsSeed} seed` : 'plays for #8';
  const loserGoes = series.loserNext ? 'plays for #8' : 'out';
  if (!series.winnerTeamId) return [`Win: ${winnerGoes}`, `Lose: ${loserGoes}`];
  const loserId = series.winnerTeamId === series.teamA ? series.teamB : series.teamA;
  const abbr = (id: string | null) => (id ? view.teamById.get(id)?.abbreviation ?? '?' : '?');
  return [`${abbr(series.winnerTeamId)}: ${winnerGoes}`, `${abbr(loserId)}: ${loserGoes}`];
}

/** A conference's play-in in one row: 7 v 8, 9 v 10, then the game for the
 *  8 seed between the first game's loser and the second's winner. */
export function PlayInStrip({ view, conference }: { view: BracketView; conference: Conference }) {
  const games = (view.bracket.playIn ?? []).filter(s => s.conference === conference);
  const seven = games.find(s => s.feedsSeed === 7);
  const eight = games.find(s => s.feedsSeed === 8);
  const nine = games.find(s => s !== seven && s !== eight);
  const row: [string, PlayoffSeries | undefined][] = [['7 vs 8', seven], ['9 vs 10', nine], ['#8 seed game', eight]];
  const userConf = view.userTeamId ? view.bracket.seedInfo[view.userTeamId]?.conference : undefined;
  return (
    <div>
      <div
        className="text-[10px] uppercase tracking-widest font-bold mb-1.5"
        style={{ color: userConf === conference ? 'var(--accent)' : 'var(--text-sec)' }}
      >
        {conference === 'Eastern' ? 'East' : 'West'}
      </div>
      <div className="grid" style={{ gridTemplateColumns: TRACKS }}>
        {row.map(([label, s], i) => s && (
          <div key={s.id} className="min-w-0" style={{ gridColumn: 1 + 2 * i }}>
            <div className="text-[9px] sm:text-[10px] uppercase tracking-wider font-bold text-[var(--text-sec)] mb-1 truncate">{label}</div>
            <SeriesCard view={view} series={s} />
            <div className="mt-1 text-[10px] leading-snug text-[var(--text-sec)]">
              {playInOutcome(view, s).map(line => <div key={line}>{line}</div>)}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ===========================================================================
// The user's road
// ===========================================================================

const STEP_LABEL: Record<number, string> = { 1: 'First Round', 2: 'Conf. Semis', 3: 'Conf. Finals', 4: 'Finals' };

function stepLabel(step: PathStep): string {
  const s = step.series;
  if (s.round === 0) return s.feedsSeed === 8 ? '#8 seed game' : 'Play-In';
  return STEP_LABEL[s.round] ?? s.roundName;
}

/** The line under a step: the result, the series score, or what is at stake. */
function stepDetail(view: BracketView, step: PathStep): string | null {
  const s = step.series;
  const single = (s.winsNeeded ?? 4) === 1;
  const mine = step.slot === 'A' ? s.winsA : s.winsB;
  const theirs = step.slot === 'A' ? s.winsB : s.winsA;
  const score = view.scores.get(s.id);
  const points = score ? (step.slot === 'A' ? `${score.a}–${score.b}` : `${score.b}–${score.a}`) : null;

  if (step.state === 'won') return single ? (points ? `Won ${points}` : 'Won') : `Won ${mine}–${theirs}`;
  if (step.state === 'lost') {
    if (!single) return `Lost ${mine}–${theirs}`;
    return `${points ? `Lost ${points}` : 'Lost'}${s.loserNext ? ' · one more chance' : ''}`;
  }
  if (step.state === 'now') {
    if (!s.teamA || !s.teamB) {
      const feeder = slotFeeder(view.bracket, s.id, step.slot === 'A' ? 'B' : 'A');
      return feeder?.series.round === 0 && s.round > 0 ? 'Waiting on the play-in' : 'Waiting for an opponent';
    }
    if (single) {
      if (s.feedsSeed === 7) return 'Win and you are the #7 seed. Lose and you play once more for #8.';
      if (s.feedsSeed === 8) return 'Win and you are the #8 seed. Lose and you are out.';
      return 'Win to play for the #8 seed. Lose and you are out.';
    }
    if (mine + theirs === 0) return 'Best of 7 · Game 1';
    const lead = mine === theirs ? `tied ${mine}–${theirs}` : mine > theirs ? `you lead ${mine}–${theirs}` : `you trail ${mine}–${theirs}`;
    return `Game ${mine + theirs + 1} · ${lead}`;
  }
  // Ahead: say which seed the team would carry out of the play-in.
  if (s.round === 0 && s.feedsSeed === 8) return 'Winner is the #8 seed';
  return null;
}

function StepDot({ state }: { state: PathState }) {
  const base = 'relative z-10 mt-[3px] w-[11px] h-[11px] rounded-full shrink-0';
  if (state === 'won') return <span className={base} style={{ background: 'var(--accent)' }} aria-hidden />;
  if (state === 'lost') return <span className={base} style={{ background: '#dc2626' }} aria-hidden />;
  if (state === 'now') {
    return (
      <span
        className={base}
        style={{ background: 'var(--surface)', border: '3px solid var(--accent)', boxShadow: '0 0 0 3px color-mix(in srgb, var(--accent) 22%, transparent)' }}
        aria-hidden
      />
    );
  }
  return <span className={base} style={{ background: 'var(--surface)', border: '2px solid var(--border)' }} aria-hidden />;
}

/** The user's team, where it stands, and its road: a list down the page on
 *  phones, a row of steps across it from lg. */
export function PathCard({ view, team, pill, title, steps }: {
  view: BracketView;
  team: BasketballTeam;
  pill: { label: string; detail?: string; cls: string };
  title: string;
  steps: PathStep[];
}) {
  const abbr = (id: string) => view.teamById.get(id)?.abbreviation ?? '?';
  return (
    <div className="mb-5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 sm:p-4">
      <div className="flex items-center gap-3">
        <TeamLogo abbreviation={team.abbreviation} primaryColor={team.primaryColor} secondaryColor={team.secondaryColor} size="lg" />
        <div className="flex-1 min-w-0">
          {/* Wraps instead of cutting off: long names share the row with the pill on phones. */}
          <div className="font-bold text-sm leading-tight">{team.city} {team.name}</div>
          <div className="text-xs text-[var(--text-sec)] tabular-nums">{team.record.wins}–{team.record.losses} regular season</div>
        </div>
        <span className={`shrink-0 inline-flex items-center font-semibold rounded-full uppercase tracking-wide px-2.5 py-1 text-[10px] sm:text-xs whitespace-nowrap ${pill.cls}`}>
          {pill.label}
          {pill.detail && <span className="max-sm:hidden">&nbsp;— {pill.detail}</span>}
        </span>
      </div>

      {steps.length > 0 && (
        <div className="mt-3 pt-3 border-t border-[var(--border)]">
          <div className="text-[10px] uppercase tracking-widest font-bold text-[var(--text-sec)] mb-2">{title}</div>
          <ol className="flex flex-col lg:flex-row">
            {steps.map((step, i) => {
              const last = i === steps.length - 1;
              const detail = stepDetail(view, step);
              const railColor = step.state === 'won' ? 'var(--accent)' : 'var(--border)';
              const muted = step.state === 'ahead';
              return (
                <li key={step.series.id} className={`relative flex lg:flex-col lg:flex-1 gap-2.5 lg:gap-1.5 min-w-0 ${last ? '' : 'pb-2.5 lg:pb-0 lg:pr-3'}`}>
                  {!last && (
                    <>
                      <span className="lg:hidden absolute w-px" style={{ left: 5, top: 14, bottom: 0, background: railColor }} aria-hidden />
                      <span className="hidden lg:block absolute h-px" style={{ top: 8, left: 14, right: 0, background: railColor }} aria-hidden />
                    </>
                  )}
                  <StepDot state={step.state} />
                  <div className="min-w-0 flex-1">
                    <div className="flex lg:block items-baseline gap-2 text-xs">
                      <span
                        className="font-bold shrink-0 w-[5.75rem] lg:w-auto lg:block"
                        style={{ color: step.state === 'now' ? 'var(--accent)' : muted ? 'var(--text-sec)' : undefined }}
                      >
                        {stepLabel(step)}
                      </span>
                      <span className={`min-w-0 lg:block ${muted ? 'text-[var(--text-sec)]' : 'font-semibold'}`}>
                        vs {describeOpponent(view.bracket, step, abbr)}
                      </span>
                    </div>
                    {detail && (
                      <div className="text-[11px] leading-snug text-[var(--text-sec)] pl-[6.25rem] lg:pl-0">{detail}</div>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </div>
  );
}

/** Small section heading shared by the play-in and bracket blocks. */
export function BracketHeading({ children }: { children: ReactNode }) {
  return (
    <div className="text-xs uppercase tracking-widest text-center font-bold text-[var(--text-sec)] mb-3">{children}</div>
  );
}
