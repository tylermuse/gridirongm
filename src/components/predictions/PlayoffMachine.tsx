'use client';

import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { TeamLogo } from '@/components/ui/TeamLogo';
import {
  TIE,
  TIEBREAK_LABEL,
  decodeScenario,
  encodeScenario,
  favoritePicks,
  gameKey,
  projectSeason,
  runPlayoffMachine,
  type MachineGame,
  type MachineResult,
  type MachineTeam,
  type Picks,
} from '@/lib/predictions/playoffMachine';

export interface PlayoffMachineTeam extends MachineTeam {
  slug: string;
  color: string;
  color2: string;
  logo: string;
}

interface Props {
  teams: PlayoffMachineTeam[];
  games: MachineGame[];
  season: number;
  /** Last week with results in. */
  throughWeek: number;
}

/**
 * Layout
 * - A dark title bar with the team filter (whole league, or one team).
 * - Desktop (lg+): a sticky rail of games on the left; on the right the
 *   playoff picture for both conferences, what your picks changed, and the
 *   standings (now / projected / in-or-out) for both conferences.
 * - Mobile: Games / Picture / Standings tabs in a sticky bar under the site
 *   header (at the top so it never sits under the fixed Feedback button).
 *
 * The picture and standings are one concrete season (your picks, favorites
 * everywhere else) so they always read In / Out / Bye. Playoff % only shows
 * while some games are left unpicked, because that is the only time it says
 * anything.
 */

const SIMS = 2000;
const CONFS = ['AFC', 'NFC'] as const;
type Conf = (typeof CONFS)[number];
type View = 'games' | 'picture' | 'standings';
type StandView = 'division' | 'conference';
/** Starting point the user toggles between; picks are edited on top of it. */
type Mode = 'favorites' | 'none';
const NO_PICKS: Picks = {};

function pct(v: number): string {
  if (v >= 99.95) return '100';
  if (v <= 0) return '0';
  if (v < 1) return '<1';
  if (v > 99) return '>99';
  return `${Math.round(v)}`;
}

/** Dark or light text for a team-color fill. */
function inkOn(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return '#ffffff';
  const n = parseInt(m[1], 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.45 ? '#111827' : '#ffffff';
}

const TZ = 'America/New_York';
const fmtDay = (iso: string) => new Date(iso).toLocaleDateString('en-US', { timeZone: TZ, weekday: 'long', month: 'short', day: 'numeric' });
const fmtShort = (iso: string) => new Date(iso).toLocaleDateString('en-US', { timeZone: TZ, weekday: 'short', month: 'numeric', day: 'numeric' });
const fmtMonthDay = (iso: string) => new Date(iso).toLocaleDateString('en-US', { timeZone: TZ, month: 'short', day: 'numeric' });
const fmtDayNum = (iso: string) => new Date(iso).toLocaleDateString('en-US', { timeZone: TZ, day: 'numeric' });
const fmtMonth = (iso: string) => new Date(iso).toLocaleDateString('en-US', { timeZone: TZ, month: 'short' });

const LABEL = 'text-[11px] font-bold uppercase tracking-wider text-gray-500';
const recStr = (r: { w: number; l: number; t: number }) => `${r.w}-${r.l}${r.t ? `-${r.t}` : ''}`;
const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`;
const listNames = (names: string[]) =>
  names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

function Delta({ d, className = '' }: { d: number; className?: string }) {
  if (Math.abs(d) < 1) return null;
  return (
    <span className={`tabular-nums font-bold ${d > 0 ? 'text-emerald-700' : 'text-red-600'} ${className}`}>
      {d > 0 ? '+' : '−'}{Math.round(Math.abs(d))}
    </span>
  );
}

function Chevron({ dir }: { dir: 'left' | 'right' | 'down' }) {
  const d = dir === 'left' ? 'M10 3L5 8l5 5' : dir === 'right' ? 'M6 3l5 5-5 5' : 'M3 6l5 5 5-5';
  return (
    <svg viewBox="0 0 16 16" className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d={d} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

type Status = 'Bye' | 'In' | 'Out';
const statusOf = (seed: number | null): Status => (seed === 1 ? 'Bye' : seed ? 'In' : 'Out');

function StatusBadge({ status, large = false }: { status: Status; large?: boolean }) {
  const inIt = status !== 'Out';
  const size = large ? 'w-7 h-7' : 'w-4 h-4';
  return (
    <span className={`inline-flex items-center justify-end gap-1.5 ${large ? '' : 'text-xs font-semibold'} ${inIt ? 'text-gray-900' : 'text-gray-500'}`}>
      {!large && status}
      <svg viewBox="0 0 16 16" className={`${size} shrink-0`} aria-hidden>
        <circle cx="8" cy="8" r="8" fill={inIt ? '#059669' : '#dc2626'} />
        {inIt ? (
          <path d="M4.5 8.3l2.3 2.2 4.7-4.9" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        ) : (
          <path d="M5.3 5.3l5.4 5.4M10.7 5.3l-5.4 5.4" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" />
        )}
      </svg>
    </span>
  );
}

export default function PlayoffMachine({ teams, games, season, throughWeek }: Props) {
  const byAbbrev = useMemo(() => new Map(teams.map((t) => [t.abbrev, t])), [teams]);
  const remaining = useMemo(() => games.filter((g) => !g.done), [games]);
  const weeks = useMemo(() => [...new Set(remaining.map((g) => g.week))].sort((a, b) => a - b), [remaining]);

  const realRecord = useMemo(() => {
    const m = new Map<string, { w: number; l: number; t: number }>();
    for (const t of teams) m.set(t.abbrev, { w: 0, l: 0, t: 0 });
    for (const g of games) {
      if (!g.done) continue;
      const h = m.get(g.home), a = m.get(g.away);
      if (!h || !a) continue;
      if (g.homePts === g.awayPts) { h.t++; a.t++; } else if (g.homePts > g.awayPts) { h.w++; a.l++; } else { a.w++; h.l++; }
    }
    return m;
  }, [teams, games]);

  // Every game starts picked for the model's favorite; the user flips or clears from there.
  const defaultPicks = useMemo(() => favoritePicks(games), [games]);
  const [picks, setPicks] = useState<Picks>(defaultPicks);
  const [mode, setMode] = useState<Mode>('favorites');
  const [focus, setFocus] = useState<string>('');
  const [week, setWeek] = useState<number>(weeks[0] ?? 0);
  const [view, setView] = useState<View>('games');
  const [standView, setStandView] = useState<StandView>('division');
  const [pickerOpen, setPickerOpen] = useState(false);
  // Simulated odds can differ by a point between Node and the browser
  // (floating-point), so they render only after hydration to avoid a
  // text mismatch that makes React throw away the server HTML.
  const [hydrated, setHydrated] = useState(false);
  const loaded = useRef(false);
  const topRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const hasScenario = q.has('p') || q.has('u') || q.has('t');
    const fromUrl = hasScenario ? decodeScenario(games, q.get('p'), q.get('u'), q.get('t')) : null;
    const team = (q.get('team') ?? '').toUpperCase();
    // Reading the address bar is a one-time sync from outside React; it can't
    // happen during render without breaking hydration of the static page.
    /* eslint-disable react-hooks/set-state-in-effect */
    if (q.get('u') === 'all') {
      setMode('none');
      setPicks(fromUrl ?? NO_PICKS);
    } else if (fromUrl) setPicks(fromUrl);
    if (byAbbrev.has(team)) setFocus(team);
    /* eslint-enable react-hooks/set-state-in-effect */
    loaded.current = true;
    setHydrated(true);
  }, [games, byAbbrev]);

  useEffect(() => {
    if (!loaded.current) return;
    const q = new URLSearchParams(window.location.search);
    const enc = encodeScenario(games, picks, mode);
    for (const k of ['p', 'u', 't'] as const) { if (enc[k]) q.set(k, enc[k]); else q.delete(k); }
    if (focus) q.set('team', focus.toLowerCase()); else q.delete('team');
    const s = q.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${s ? `?${s}` : ''}`);
  }, [picks, focus, games, mode]);

  useEffect(() => {
    if (!pickerOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setPickerOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pickerOpen]);

  // ─── The projected season (picture + standings) ───────────────────────

  const proj = useMemo(() => projectSeason(teams, games, picks), [teams, games, picks]);
  /** Every favorite winning: what the picture looks like before you touch it. */
  const chalk = useMemo(() => projectSeason(teams, games, defaultPicks), [teams, games, defaultPicks]);

  /** Teams whose seed your picks moved, biggest news first. */
  const changes = useMemo(() => {
    const out: Array<{ abbrev: string; was: number | null; now: number | null }> = [];
    for (const t of teams) {
      const was = chalk.teams.get(t.abbrev)?.seed ?? null;
      const now = proj.teams.get(t.abbrev)?.seed ?? null;
      if (was !== now) out.push({ abbrev: t.abbrev, was, now });
    }
    const weight = (c: { was: number | null; now: number | null }) =>
      (c.was === null || c.now === null ? 100 : 0) + Math.abs((c.was ?? 8) - (c.now ?? 8));
    return out.sort((a, b) => weight(b) - weight(a) || a.abbrev.localeCompare(b.abbrev));
  }, [teams, chalk, proj]);

  // ─── Odds (only while some games are unpicked) ────────────────────────

  const pickCount = Object.keys(picks).length;
  const openCount = remaining.length - pickCount;
  // Odds re-simulate on a deferred copy so the tapped team fills immediately.
  const deferredPicks = useDeferredValue(picks);
  const busy = deferredPicks !== picks;
  const deferredOpen = remaining.length - Object.keys(deferredPicks).length;
  const result: MachineResult | null = useMemo(
    () => (hydrated && deferredOpen > 0 ? runPlayoffMachine(teams, games, deferredPicks, SIMS) : null),
    [hydrated, deferredOpen, deferredPicks, teams, games],
  );
  // "No picks" compares against the straight forecast. (With favorites as the
  // start, the comparison is the seed changes above, not an odds delta.)
  const forecast = useMemo(
    () => (hydrated && mode === 'none' ? runPlayoffMachine(teams, games, NO_PICKS, SIMS) : null),
    [hydrated, mode, teams, games],
  );
  const odds = useMemo(() => new Map((result?.teams ?? []).map((t) => [t.abbrev, t])), [result]);
  const forecastBy = useMemo(() => new Map((forecast?.teams ?? []).map((t) => [t.abbrev, t])), [forecast]);
  const showOdds = openCount > 0 && !!result;
  const oddsDelta = (a: string) => {
    const now = odds.get(a), base = forecastBy.get(a);
    return now && base && pickCount > 0 ? now.playoffs - base.playoffs : 0;
  };

  const enc = encodeScenario(games, picks, mode);
  // Edited = the user changed picks on top of the chosen starting point.
  const edited = mode === 'favorites' ? !!(enc.p || enc.u || enc.t) : pickCount > 0;

  // ─── Actions ──────────────────────────────────────────────────────────

  const toggle = (g: MachineGame, pick: string) => {
    const k = gameKey(g);
    setPicks((p) => {
      const next = { ...p };
      if (next[k] === pick) delete next[k]; else next[k] = pick;
      return next;
    });
  };
  const applyMode = (m: Mode) => {
    setMode(m);
    setPicks(m === 'favorites' ? defaultPicks : NO_PICKS);
  };
  const chooseFocus = (abbrev: string) => {
    setFocus(abbrev);
    setPickerOpen(false);
    // On a phone the team view opens on its summary; desktop shows everything at once.
    if (abbrev && view === 'standings') setView('picture');
    const el = topRef.current;
    if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const winOut = () => {
    if (!focus) return;
    setPicks((p) => {
      const next = { ...p };
      for (const g of remaining) if (g.home === focus || g.away === focus) next[gameKey(g)] = focus;
      return next;
    });
  };

  const logo = (abbrev: string, size: 'xs' | 'sm' | 'md' | 'lg' | 'xl' = 'sm') => {
    const t = byAbbrev.get(abbrev);
    return <TeamLogo abbreviation={abbrev} primaryColor={t?.color || '#6b7280'} secondaryColor={t?.color2 || '#ffffff'} logoUrl={t?.logo || undefined} logoOnWhite size={size} />;
  };
  const nameOf = (abbrev: string) => byAbbrev.get(abbrev)?.name ?? abbrev;

  if (!remaining.length) {
    return (
      <div>
        <h1 className="text-3xl font-extrabold tracking-tight text-gray-900 mb-2">NFL Playoff Machine {season}</h1>
        <p className="text-gray-600">The regular season is over, so there are no games left to pick. See the <Link href="/predictions" className="text-blue-600 hover:underline">final playoff odds</Link>.</p>
      </div>
    );
  }

  const focusTeam = focus ? byAbbrev.get(focus) : undefined;
  const fp = focus ? proj.teams.get(focus) : undefined;

  // ─── Game card ────────────────────────────────────────────────────────

  const finalCard = (g: MachineGame) => {
    const homeWon = g.homePts > g.awayPts, awayWon = g.awayPts > g.homePts;
    const side = (abbrev: string, pts: number, won: boolean, right: boolean) => (
      <span className={`flex-1 min-w-0 flex items-center gap-2 px-2.5 py-2 ${right ? 'flex-row-reverse text-right' : ''}`}>
        <span className={won ? '' : 'opacity-50'}>{logo(abbrev, 'md')}</span>
        <span className="min-w-0">
          <span className={`block text-base leading-tight tabular-nums ${won ? 'font-extrabold text-gray-900' : 'font-semibold text-gray-400'}`}>{pts}</span>
          <span className="block text-[11px] font-semibold text-gray-500">{abbrev}</span>
        </span>
      </span>
    );
    return (
      <div key={gameKey(g)} className="flex items-center rounded-lg border border-gray-200 bg-gray-50">
        {side(g.away, g.awayPts, awayWon, false)}
        <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider text-gray-400">Final</span>
        {side(g.home, g.homePts, homeWon, true)}
      </div>
    );
  };

  const gameCard = (g: MachineGame, label?: string) => {
    const k = gameKey(g);
    const pick = picks[k];
    const pHome = g.homeWinProb ?? 0.5;
    const tied = pick === TIE;
    const awayColor = byAbbrev.get(g.away)?.color || '#9ca3af';
    const homeColor = byAbbrev.get(g.home)?.color || '#4b5563';

    const side = (abbrev: string, prob: number, right: boolean) => {
      const t = byAbbrev.get(abbrev);
      const on = pick === abbrev;
      const off = pick !== undefined && !on;
      const fill = t?.color || '#1f2937';
      return (
        <button
          type="button"
          onClick={() => toggle(g, abbrev)}
          aria-pressed={on}
          aria-label={`${on ? 'Unpick' : 'Pick'} the ${t?.city ?? ''} ${t?.name ?? abbrev}, ${Math.round(prob * 100)}% to win`}
          className={`flex-1 min-w-0 flex items-center gap-2 px-2.5 py-2 transition-colors ${right ? 'flex-row-reverse text-right' : 'text-left'} ${on ? '' : 'bg-white hover:bg-gray-50'}`}
          style={on ? { backgroundColor: fill, color: inkOn(fill) } : undefined}
        >
          <span className={`shrink-0 transition ${off ? 'opacity-40 grayscale' : ''}`}>{logo(abbrev, 'md')}</span>
          <span className="min-w-0">
            <span className={`block text-sm font-bold leading-tight ${off ? 'text-gray-400' : on ? '' : 'text-gray-900'}`}>{abbrev}</span>
            <span className={`block text-[11px] tabular-nums whitespace-nowrap ${on ? 'opacity-85' : 'text-gray-400'}`}>
              {recStr(realRecord.get(abbrev)!)} · <span className={on ? 'font-bold' : prob >= 0.5 && !off ? 'font-bold text-gray-700' : ''}>{Math.round(prob * 100)}%</span>
            </span>
          </span>
        </button>
      );
    };

    return (
      <div key={k}>
        {label && <div className="text-[11px] font-semibold text-gray-500 mb-1">{label}</div>}
        <div className="rounded-lg border border-gray-200 overflow-hidden bg-white">
          <div className="flex items-stretch">
            {side(g.away, 1 - pHome, false)}
            <button
              type="button"
              onClick={() => toggle(g, TIE)}
              aria-pressed={tied}
              aria-label={`${tied ? 'Unpick' : 'Pick'} a tie between ${g.away} and ${g.home}`}
              title={g.neutral ? 'Neutral site' : `${g.away} at ${g.home}`}
              className={`shrink-0 w-10 self-center h-8 rounded-md border text-[11px] font-bold transition-colors ${
                tied ? 'bg-gray-900 border-gray-900 text-white' : 'bg-white border-gray-200 text-gray-500 hover:border-gray-400 hover:text-gray-900'
              }`}
            >
              Tie
            </button>
            {side(g.home, pHome, true)}
          </div>
          {/* Win-chance bar: away share on the left, home on the right. */}
          <div className="flex h-1" aria-hidden>
            <span style={{ width: `${(1 - pHome) * 100}%`, backgroundColor: awayColor, opacity: pick && pick !== g.away ? 0.2 : 1 }} />
            <span style={{ width: `${pHome * 100}%`, backgroundColor: homeColor, opacity: pick && pick !== g.home ? 0.2 : 1 }} />
          </div>
        </div>
      </div>
    );
  };

  // ─── Games rail ───────────────────────────────────────────────────────

  const weekGames = games.filter((g) => g.week === week);
  const weekOpen = weekGames.filter((g) => !g.done);
  const weekDone = weekOpen.filter((g) => picks[gameKey(g)]).length;
  const wi = weeks.indexOf(week);
  const first = weekGames[0]?.date, last = weekGames[weekGames.length - 1]?.date;
  const weekRange = first && last
    ? fmtMonth(first) === fmtMonth(last) ? `${fmtMonthDay(first)}–${fmtDayNum(last)}` : `${fmtMonthDay(first)} – ${fmtMonthDay(last)}`
    : '';
  const days: Array<{ label: string; games: MachineGame[] }> = [];
  for (const g of weekGames) {
    const label = fmtDay(g.date);
    const prev = days[days.length - 1];
    if (prev && prev.label === label) prev.games.push(g); else days.push({ label, games: [g] });
  }
  const focusGames = focus ? remaining.filter((g) => g.home === focus || g.away === focus) : [];
  const focusPicked = focusGames.filter((g) => picks[gameKey(g)]).length;

  const arrow = (dir: 'left' | 'right', target: number | undefined) => (
    <button
      type="button"
      onClick={() => target !== undefined && setWeek(target)}
      disabled={target === undefined}
      aria-label={dir === 'left' ? 'Previous week' : 'Next week'}
      className="w-9 h-9 rounded-full flex items-center justify-center text-gray-700 hover:bg-gray-100 disabled:opacity-25 disabled:hover:bg-transparent"
    >
      <Chevron dir={dir} />
    </button>
  );

  const rail = (
    <section className="flex flex-col rounded-xl border border-gray-200 bg-white lg:sticky lg:top-[81px] lg:max-h-[calc(100vh-97px)]">
      <div className="px-3 pt-3 pb-2.5 border-b border-gray-100">
        {focusTeam ? (
          <div className="flex items-center gap-2">
            <div className="flex-1 min-w-0">
              <h2 className="text-sm font-extrabold text-gray-900 truncate">{focusTeam.name} games left</h2>
              <p className="text-xs text-gray-500 tabular-nums">{focusPicked} of {focusGames.length} picked</p>
            </div>
            <button
              type="button"
              onClick={winOut}
              className="shrink-0 h-8 px-3 rounded-full text-xs font-bold"
              style={{ backgroundColor: focusTeam.color || '#111827', color: inkOn(focusTeam.color || '#111827') }}
            >
              Win out
            </button>
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between">
              {arrow('left', weeks[wi - 1])}
              <label className="relative text-center cursor-pointer">
                <span className="flex items-center justify-center gap-1 text-sm font-extrabold text-gray-900">Week {week} <Chevron dir="down" /></span>
                <span className="block text-[11px] text-gray-500">{weekRange}</span>
                <select
                  aria-label="Week"
                  value={week}
                  onChange={(e) => setWeek(Number(e.target.value))}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                >
                  {weeks.map((w) => <option key={w} value={w}>Week {w}</option>)}
                </select>
              </label>
              {arrow('right', weeks[wi + 1])}
            </div>
            <p className="mt-1 text-xs text-gray-500 tabular-nums text-center" aria-live="polite">
              {weekDone} of {weekOpen.length} picked this week · {pickCount} of {remaining.length} overall
            </p>
          </>
        )}
      </div>

      <div className="lg:flex-1 lg:min-h-0 lg:overflow-y-auto px-3 py-3 space-y-2">
        {focusTeam
          ? focusGames.length
            ? focusGames.map((g) => gameCard(g, `Week ${g.week} · ${fmtShort(g.date)}`))
            : <p className="text-sm text-gray-500 py-4 text-center">No games left.</p>
          : days.map((d) => (
              <div key={d.label} className="space-y-2">
                <div className={LABEL}>{d.label}</div>
                {d.games.map((g) => (g.done ? finalCard(g) : gameCard(g)))}
              </div>
            ))}
        {!focusTeam && weeks[wi + 1] !== undefined && (
          <button
            type="button"
            onClick={() => { setWeek(weeks[wi + 1]); topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}
            className="lg:hidden w-full h-11 rounded-lg border border-gray-200 text-sm font-bold text-gray-800"
          >
            Next: Week {weeks[wi + 1]} →
          </button>
        )}
      </div>

      <div className="flex items-center gap-2 px-3 py-2.5 border-t border-gray-100">
        <span className="text-xs text-gray-500">Start from</span>
        <div className="grid grid-cols-2 h-8 rounded-lg bg-gray-100 p-0.5" role="radiogroup" aria-label="Starting picks">
          {([['favorites', 'Favorites'], ['none', 'No picks']] as const).map(([m, label]) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={mode === m}
              onClick={() => applyMode(m)}
              className={`px-2.5 rounded-md text-xs font-bold whitespace-nowrap transition ${mode === m ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-900'}`}
            >
              {label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => applyMode(mode)}
          disabled={!edited}
          title={mode === 'favorites' ? 'Undo your changes: every favorite picked again' : 'Undo your picks'}
          className="ml-auto h-8 px-2.5 rounded-lg text-xs font-bold text-gray-700 hover:bg-gray-100 disabled:opacity-30 disabled:hover:bg-transparent"
        >
          Reset
        </button>
      </div>
    </section>
  );

  // ─── Playoff picture (both conferences) ───────────────────────────────

  const slot = (abbrev: string, seed: number, right = false) => {
    const p = proj.teams.get(abbrev)!;
    return (
      <button
        type="button"
        onClick={() => chooseFocus(abbrev)}
        className={`flex-1 min-w-0 flex items-center gap-2.5 px-3 py-2.5 hover:bg-white/10 transition-colors ${right ? 'flex-row-reverse text-right' : 'text-left'}`}
      >
        {logo(abbrev, 'lg')}
        <span className="min-w-0">
          <span className="block text-[15px] font-bold text-white leading-tight truncate">{nameOf(abbrev)}</span>
          <span className="block text-xs text-white/60 tabular-nums whitespace-nowrap">#{seed} · {recStr(p)}</span>
        </span>
      </button>
    );
  };

  const ROW = 'flex items-stretch rounded-lg bg-white/[0.06] ring-1 ring-inset ring-white/10 overflow-hidden';
  const DARK_LABEL = 'text-[11px] font-bold uppercase tracking-wider text-white/50';

  const confPicture = (c: Conf) => {
    const s = proj.seeds[c] ?? [];
    if (s.length < 7) return null;
    return (
      <div key={c} className="min-w-0">
        <h3 className="text-center text-sm font-extrabold text-white mb-2">{c}</h3>
        <div className={ROW}>
          {slot(s[0], 1)}
          <span className="self-center mr-3 px-2 py-0.5 rounded bg-white/90 text-[11px] font-bold text-gray-900">Bye</span>
        </div>
        <div className={`${DARK_LABEL} mt-3 mb-1.5`}>Wild Card round</div>
        <div className="space-y-1.5">
          {[[6, 1], [5, 2], [4, 3]].map(([lo, hi]) => (
            <div key={hi} className={ROW}>
              {slot(s[lo], lo + 1)}
              <span className="self-center text-xs font-bold text-white/40" aria-label="at">@</span>
              {slot(s[hi], hi + 1, true)}
            </div>
          ))}
        </div>
      </div>
    );
  };

  // ─── One team's outlook ───────────────────────────────────────────────

  const teamOutlook = () => {
    if (!focusTeam || !fp) return null;
    const c = focusTeam.conference;
    const seeds = proj.seeds[c] ?? [];
    const status = statusOf(fp.seed);
    const tie = (kind: 'division' | 'seed', won: boolean) =>
      proj.ties.find((t) => t.kind === kind && (won ? t.winner === focus : t.losers.includes(focus)));
    const beat = (kind: 'division' | 'seed') => {
      const t = tie(kind, true);
      return t ? `${listNames(t.losers.map(nameOf))} on ${TIEBREAK_LABEL[t.step]}` : '';
    };
    const opp = fp.seed && fp.seed > 1 ? nameOf(seeds[8 - fp.seed]) : ''; // 2v7, 3v6, 4v5

    let kicker: string, headline: string, reason: string;
    if (fp.seed === 1) {
      kicker = `Top seed in the ${c}`;
      headline = 'First-round bye';
      reason = beat('seed') ? `Gets the #1 seed over the ${beat('seed')}.` : `Best record in the ${c}.`;
    } else if (fp.seed && fp.seed <= 4) {
      kicker = `${focusTeam.division} champion`;
      headline = `#${fp.seed} seed`;
      reason = `Hosts the ${opp} in the Wild Card round.`;
      if (beat('division')) reason += ` Wins the division over the ${beat('division')}.`;
      else if (beat('seed')) reason += ` Seeded ahead of the ${beat('seed')}.`;
    } else if (fp.seed) {
      kicker = 'Wild card';
      headline = `#${fp.seed} seed`;
      reason = `Plays at the ${opp} in the Wild Card round.`;
      if (beat('seed')) reason += ` Gets in ahead of the ${beat('seed')}.`;
    } else {
      const lastIn = proj.teams.get(seeds[6]);
      const back = lastIn ? (lastIn.w - fp.w + (fp.l - lastIn.l)) / 2 : 0;
      const lost = tie('seed', false);
      kicker = fp.confRank === 8 ? 'First team out' : 'Misses the playoffs';
      headline = 'Out';
      reason = `${ordinal(fp.confRank)} in the ${c}`;
      reason += back > 0
        ? `, ${back === 1 ? '1 game' : `${back} games`} behind the last wild card.`
        : lost
          ? `. Same record as the ${nameOf(lost.winner)}, who finish ahead on ${TIEBREAK_LABEL[lost.step]}.`
          : '.';
    }

    const o = odds.get(focus), base = forecastBy.get(focus);
    const tiles: Array<[string, string]> = [
      ['Projected record', recStr(fp)],
      ['Current record', recStr(realRecord.get(focus)!)],
      ['Seed', fp.seed ? `#${fp.seed}` : '–'],
      [focusTeam.division, ordinal(fp.divRank)],
    ];

    return (
      <div>
        <div className="flex flex-col md:flex-row md:items-center gap-5">
          <div className="flex items-center gap-4 flex-1 min-w-0">
            <span className="shrink-0">{logo(focus, 'xl')}</span>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white/70">{focusTeam.city} {focusTeam.name} · {kicker}</p>
              <p className="flex items-center gap-2.5 text-3xl sm:text-4xl font-extrabold tracking-tight text-white leading-tight">
                {headline}
                <StatusBadge status={status} large />
              </p>
              <p className="mt-1 text-sm text-white/80 leading-snug">{reason}</p>
            </div>
          </div>
          <dl className="grid grid-cols-2 gap-1.5 md:w-72 shrink-0">
            {tiles.map(([label, value]) => (
              <div key={label} className="rounded-lg bg-white/[0.06] ring-1 ring-inset ring-white/10 px-3 py-2 text-center">
                <dd className="text-xl font-extrabold text-white tabular-nums leading-tight">{value}</dd>
                <dt className="text-[11px] text-white/60">{label}</dt>
              </div>
            ))}
          </dl>
        </div>
        <div className="mt-4 pt-3 border-t border-white/10 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
          {showOdds && o ? (
            ([['Playoffs', o.playoffs, base?.playoffs], ['Division', o.division, base?.division], ['Super Bowl', o.champion, base?.champion]] as const).map(([label, now, was]) => (
              <span key={label} className="text-white/60">
                {label} <span className="font-bold text-white tabular-nums">{pct(now)}%</span>
                {was !== undefined && pickCount > 0 && Math.abs(now - was) >= 1 && (
                  <span className={`ml-1 text-xs font-bold tabular-nums ${now > was ? 'text-emerald-400' : 'text-red-400'}`}>{now > was ? '+' : '−'}{Math.round(Math.abs(now - was))}</span>
                )}
              </span>
            ))
          ) : (
            <span className="text-white/50">Every game is picked, so this is one exact season. Tap a picked team to leave a game open and see odds.</span>
          )}
          <Link href={`/predictions/${focusTeam.slug}`} className="ml-auto font-semibold text-white/80 hover:text-white whitespace-nowrap">{focusTeam.name} outlook →</Link>
        </div>
      </div>
    );
  };

  const picture = (
    <section className="rounded-xl bg-[#0b1220] p-4 sm:p-5">
      {focusTeam ? teamOutlook() : <div className="grid md:grid-cols-2 gap-x-4 gap-y-6">{CONFS.map(confPicture)}</div>}
    </section>
  );

  // ─── What your picks changed ──────────────────────────────────────────

  const changeLabel = (c: { was: number | null; now: number | null }) =>
    c.was === null ? `In as #${c.now}` : c.now === null ? `Out (was #${c.was})` : `#${c.was} → #${c.now}`;
  const changeGood = (c: { was: number | null; now: number | null }) => c.now !== null && (c.was === null || c.now < c.was);

  const changesPanel = changes.length > 0 && (
    <section className="rounded-xl border border-gray-200 bg-white px-4 py-3">
      <div className="flex items-baseline justify-between gap-3 mb-2">
        <h2 className="text-sm font-extrabold text-gray-900">What your picks change</h2>
        <span className="text-[11px] text-gray-500">vs. every favorite winning</span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {changes.slice(0, 10).map((c) => (
          <button
            key={c.abbrev}
            type="button"
            onClick={() => chooseFocus(c.abbrev)}
            className="h-8 pl-1.5 pr-2.5 rounded-full border border-gray-200 bg-white hover:border-gray-400 flex items-center gap-1.5 text-xs"
          >
            {logo(c.abbrev, 'xs')}
            <span className="font-bold text-gray-900">{nameOf(c.abbrev)}</span>
            <span className={`font-bold tabular-nums ${changeGood(c) ? 'text-emerald-700' : 'text-red-600'}`}>{changeLabel(c)}</span>
          </button>
        ))}
      </div>
    </section>
  );

  // ─── Standings ────────────────────────────────────────────────────────

  const TH = `${LABEL} py-2 font-bold`;
  const table = (title: string, list: string[], opts: { cut?: boolean; rank?: boolean } = {}) => (
    <div key={title} className="rounded-lg border border-gray-200 overflow-hidden">
      <table className="w-full text-sm">
        <thead>
          <tr className="bg-gray-50 border-b border-gray-200">
            <th className={`${TH} text-left pl-3`}>{title}</th>
            <th className={`${TH} text-right w-14`} title="Record right now">Now</th>
            <th className={`${TH} text-right w-14`} title="Record with your picks, favorites winning the rest">Proj</th>
            {showOdds && <th className={`${TH} text-right w-[4.5rem]`} title="Chance to make the playoffs with the open games simulated">Odds</th>}
            <th className={`${TH} text-right w-[4.25rem] pr-3`}>Status</th>
          </tr>
        </thead>
        <tbody>
          {list.map((a, i) => {
            const p = proj.teams.get(a)!;
            const cur = realRecord.get(a)!;
            return (
              <tr
                key={a}
                onClick={() => chooseFocus(a)}
                className={`cursor-pointer ${focus === a ? 'bg-amber-50' : 'hover:bg-gray-50'} ${opts.cut && i === 7 ? 'border-t-2 border-dashed border-gray-300' : i ? 'border-t border-gray-100' : ''}`}
              >
                <td className="py-2 pl-3">
                  <span className="flex items-center gap-2 min-w-0">
                    {opts.rank && <span className="w-4 text-xs font-bold tabular-nums text-gray-400">{i + 1}</span>}
                    {logo(a, 'sm')}
                    <span className="font-semibold text-gray-900 truncate">{nameOf(a)}</span>
                  </span>
                </td>
                <td className="py-2 text-right tabular-nums text-gray-500">{recStr(cur)}</td>
                <td className="py-2 text-right tabular-nums font-semibold text-gray-900">{recStr(p)}</td>
                {showOdds && (
                  <td className="py-2 text-right tabular-nums whitespace-nowrap text-gray-700">
                    <Delta d={oddsDelta(a)} className="text-[11px] mr-1" />
                    {pct(odds.get(a)?.playoffs ?? 0)}%
                  </td>
                )}
                <td className="py-2 pr-3 text-right"><StatusBadge status={statusOf(p.seed)} /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );

  const confOrder = (c: string) => [...(proj.seeds[c] ?? []), ...(proj.rest[c] ?? [])];
  const confHeading = (c: string) => <h3 className="text-base font-extrabold text-gray-900 mb-2">{c} standings</h3>;
  const divisionsOf = (c: string) => Object.keys(proj.divisions).filter((d) => d.startsWith(c)).sort();

  const standings = (
    <section className="rounded-xl border border-gray-200 bg-white p-4">
      {focusTeam ? (
        <div className="grid md:grid-cols-2 gap-4 items-start">
          <div>{confHeading(focusTeam.conference)}{table('Conference', confOrder(focusTeam.conference), { cut: true, rank: true })}</div>
          <div><h3 className="text-base font-extrabold text-gray-900 mb-2">Division</h3>{table(focusTeam.division, proj.divisions[focusTeam.division] ?? [])}</div>
        </div>
      ) : (
        <>
          <div className="flex justify-center mb-4">
            <div className="grid grid-cols-2 w-64 h-9 rounded-full bg-gray-100 p-0.5" role="tablist" aria-label="Standings view">
              {([['division', 'Division'], ['conference', 'Conference']] as const).map(([v, label]) => (
                <button
                  key={v}
                  type="button"
                  role="tab"
                  aria-selected={standView === v}
                  onClick={() => setStandView(v)}
                  className={`rounded-full text-sm font-bold transition ${standView === v ? 'bg-gray-900 text-white' : 'text-gray-600 hover:text-gray-900'}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          {standView === 'conference' ? (
            <div className="grid md:grid-cols-2 gap-4 items-start">
              {CONFS.map((c) => <div key={c}>{confHeading(c)}{table('Team', confOrder(c), { cut: true, rank: true })}</div>)}
            </div>
          ) : (
            <div className="space-y-6">
              {CONFS.map((c) => (
                <div key={c}>
                  {confHeading(c)}
                  <div className="grid md:grid-cols-2 gap-3">{divisionsOf(c).map((d) => table(d, proj.divisions[d]))}</div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
      <p className="mt-3 text-[11px] leading-snug text-gray-500">
        Proj and Status are one season: your picks, plus the favorite winning every game you leave open. Ties in the standings follow the NFL tiebreakers through strength of schedule.
        {showOdds && ` Odds = playoff chance across ${SIMS.toLocaleString('en-US')} simulated seasons with the open games played out.`}
      </p>
    </section>
  );

  // ─── Team filter ──────────────────────────────────────────────────────

  const picker = pickerOpen && (
    <div className="fixed inset-0 z-[60] flex items-start sm:items-center justify-center p-4 bg-black/50" onClick={() => setPickerOpen(false)}>
      <div role="dialog" aria-modal="true" aria-label="Filter the playoff picture" className="w-full max-w-lg max-h-full overflow-y-auto rounded-xl bg-white shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100">
          <h2 className="text-sm font-extrabold text-gray-900">Filter the playoff picture</h2>
          <button type="button" onClick={() => setPickerOpen(false)} className="text-sm font-bold text-blue-700 hover:text-blue-900">Done</button>
        </div>
        <div className="p-4">
          <button
            type="button"
            onClick={() => chooseFocus('')}
            className={`w-full h-11 rounded-lg border text-sm font-bold ${focus ? 'border-gray-200 text-gray-800 hover:border-gray-400' : 'border-gray-900 text-gray-900'}`}
          >
            Whole league
          </button>
          <p className={`${LABEL} mt-4 mb-2`}>Or follow one team</p>
          <div className="grid grid-cols-4 sm:grid-cols-8 gap-1.5">
            {[...teams].sort((a, b) => a.abbrev.localeCompare(b.abbrev)).map((t) => (
              <button
                key={t.abbrev}
                type="button"
                onClick={() => chooseFocus(t.abbrev)}
                aria-label={`${t.city} ${t.name}`}
                className={`flex flex-col items-center gap-1 py-2 rounded-lg border text-[11px] font-bold text-gray-700 ${focus === t.abbrev ? 'border-gray-900' : 'border-gray-200 hover:border-gray-400'}`}
              >
                {logo(t.abbrev, 'md')}
                {t.abbrev}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );

  // ─── Layout ───────────────────────────────────────────────────────────

  const mobileTabs: Array<[View, string]> = [['games', 'Games'], ['picture', focusTeam ? focusTeam.name : 'Picture'], ['standings', 'Standings']];
  const show = (v: View) => (view === v ? '' : 'hidden lg:block');

  return (
    <div>
      <header className="flex items-center gap-3 rounded-xl bg-[#0b1220] px-4 sm:px-5 py-3 mb-3">
        <div className="flex-1 min-w-0">
          <h1 className="text-base sm:text-2xl font-extrabold tracking-tight text-white leading-tight">NFL Playoff Machine {season}</h1>
          <p className="text-xs text-white/60">Pick the games. See who gets in. <span className="whitespace-nowrap">Through Week {throughWeek} · Updated Tuesdays</span></p>
        </div>
        {focusTeam && (
          <button type="button" onClick={() => chooseFocus('')} className="hidden sm:block text-xs font-semibold text-white/70 hover:text-white">Whole league</button>
        )}
        <button
          type="button"
          onClick={() => setPickerOpen(true)}
          aria-haspopup="dialog"
          className="shrink-0 h-9 pl-2 pr-2.5 rounded-full border border-white/30 text-sm font-bold text-white hover:bg-white/10 flex items-center gap-1.5"
        >
          {focusTeam ? logo(focus, 'xs') : null}
          <span className={focusTeam ? '' : 'pl-1'}>{focusTeam ? focus : 'All teams'}</span>
          <Chevron dir="down" />
        </button>
      </header>

      <div ref={topRef} className="scroll-mt-[65px]" />

      {/* Mobile sticky bar: view tabs + what your picks changed. */}
      <div className="lg:hidden sticky top-[65px] z-30 -mx-4 sm:-mx-6 px-4 sm:px-6 pt-2 pb-2 mb-3 bg-[#f0f4f8]/95 backdrop-blur-sm border-b border-gray-200">
        <div className="grid grid-cols-3 rounded-lg bg-gray-200/70 p-0.5" role="tablist" aria-label="View">
          {mobileTabs.map(([v, label]) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={view === v}
              onClick={() => setView(v)}
              className={`h-8 px-1 rounded-md text-sm font-bold truncate transition ${view === v ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500'}`}
            >
              {label}
            </button>
          ))}
        </div>
        {view === 'games' && changes.length > 0 && (
          <div className="mt-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar -mx-1 px-1" aria-live="polite">
            {changes.slice(0, 8).map((c) => (
              <button key={c.abbrev} type="button" onClick={() => chooseFocus(c.abbrev)} className="shrink-0 h-7 pl-1 pr-2 rounded-full bg-white border border-gray-200 flex items-center gap-1 text-xs">
                {logo(c.abbrev, 'xs')}
                <span className="font-semibold text-gray-900">{c.abbrev}</span>
                <span className={`font-bold tabular-nums ${changeGood(c) ? 'text-emerald-700' : 'text-red-600'}`}>{c.now === null ? 'Out' : `#${c.now}`}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="grid lg:grid-cols-[340px_minmax(0,1fr)] gap-3 items-start">
        <div className={show('games')}>{rail}</div>
        <div className="min-w-0 space-y-3">
          <div className={show('picture')}>{picture}</div>
          {changesPanel && <div className={show('picture')}>{changesPanel}</div>}
          <div className={focusTeam ? (view === 'games' ? 'hidden lg:block' : '') : show('standings')}>{standings}</div>
        </div>
      </div>
      <p className="sr-only" aria-live="polite">{busy ? 'Simulating' : ''}</p>

      {picker}
    </div>
  );
}
