'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { trackEvent } from '@bs/core/analytics/track';
import { textOn } from '@/lib/tradeMachine/types';
import {
  CONFS,
  FINALS,
  SLOT_IDS,
  decodeScenario,
  defaultOrder,
  encodeScenario,
  moveTeam,
  pickFavorites,
  resolveBracket,
  sameOrder,
  simRest,
  slotId,
  titleChances,
  type Conf,
  type ConfSlot,
  type Entrant,
  type MachineTeam,
  type Matchup,
  type Order,
  type Picks,
} from '@/lib/predictions/playoffMachine';

/**
 * The public NBA playoff machine (/predictions/playoff-machine).
 *
 * Per conference: the standings (move a team to change the seeds), the three
 * play-in games, then the first round, semifinals and conference finals. Then
 * the Finals, the champion, and every team's title chances with the bracket as
 * it stands. Each team in a matchup is a button showing the model's chance to
 * win that game or series; "Sim the rest" plays out whatever is still open.
 *
 * Desktop shows both conferences and the Finals in one column. On a phone they
 * are three tabs (East / West / Finals).
 *
 * The first render is the projected standings with nothing picked, the same on
 * the server and in the browser. A scenario in the page address (?e= ?w= ?p=,
 * see encodeScenario) and a followed team (?team=bos) are applied after mount.
 */

type Tab = Conf | 'Finals';
interface Scenario { order: Order; picks: Picks }

const TOTAL = SLOT_IDS.length;
const SERIES_ROUNDS: Array<{ title: string; slots: ConfSlot[] }> = [
  { title: 'First round', slots: ['r1a', 'r1b', 'r1c', 'r1d'] },
  { title: 'Semifinals', slots: ['sfa', 'sfb'] },
  { title: 'Conference finals', slots: ['cf'] },
];
const PLAY_IN: ConfSlot[] = ['pi78', 'pi910', 'pi8'];

/** Card heading, the note beside it, and what to show in a side that is not settled yet. */
const SLOT_COPY: Record<ConfSlot | typeof FINALS, { label: string; note: string; open: [string, string] }> = {
  pi78: { label: '7 vs 8', note: 'Winner is the 7 seed', open: ['7th place', '8th place'] },
  pi910: { label: '9 vs 10', note: 'Loser is out', open: ['9th place', '10th place'] },
  pi8: { label: 'Last spot', note: 'Winner is the 8 seed', open: ['Loser of 7 vs 8', 'Winner of 9 vs 10'] },
  r1a: { label: '1 vs 8', note: 'Best of 7', open: ['1 seed', '8 seed, from the play-in'] },
  r1b: { label: '4 vs 5', note: 'Best of 7', open: ['4 seed', '5 seed'] },
  r1c: { label: '3 vs 6', note: 'Best of 7', open: ['3 seed', '6 seed'] },
  r1d: { label: '2 vs 7', note: 'Best of 7', open: ['2 seed', '7 seed, from the play-in'] },
  sfa: { label: 'Semifinal', note: 'Best of 7', open: ['Winner of 1 vs 8', 'Winner of 4 vs 5'] },
  sfb: { label: 'Semifinal', note: 'Best of 7', open: ['Winner of 3 vs 6', 'Winner of 2 vs 7'] },
  cf: { label: 'Conference finals', note: 'Best of 7', open: ['Semifinal winner', 'Semifinal winner'] },
  finals: { label: 'NBA Finals', note: 'Best of 7', open: ['East champion', 'West champion'] },
};

const slotOf = (id: string): ConfSlot | typeof FINALS => (id === FINALS ? FINALS : (id.split('.')[1] as ConfSlot));

/** Whole percent for a matchup: never 0 or 100, because no game is certain. */
function matchPct(p: number): string {
  const v = Math.round(p * 100);
  return v < 1 ? '<1%' : v > 99 ? '>99%' : `${v}%`;
}

/** One decimal for the title table, as on /predictions. */
function pct(v: number): string {
  if (v >= 99.95) return v >= 99.9999 ? '100%' : '>99.9%';
  if (v <= 0.000001) return '0%';
  if (v < 0.1) return '<0.1%';
  return `${v.toFixed(1)}%`;
}

const CARD = 'rounded-2xl border border-[var(--border)] bg-[var(--surface)]';
const LABEL = 'text-[11px] font-bold uppercase tracking-wider text-[var(--text-sec)]';
const BTN = 'inline-flex items-center justify-center rounded-lg px-3.5 h-10 text-sm font-semibold transition-colors disabled:opacity-40';
const BTN_QUIET = `${BTN} border border-[var(--border)] bg-[var(--surface)] hover:border-[var(--accent)] disabled:hover:border-[var(--border)]`;

function Arrow({ up }: { up: boolean }) {
  return (
    <svg viewBox="0 0 16 16" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden>
      <path d={up ? 'M3.5 10l4.5-4.5 4.5 4.5' : 'M3.5 6l4.5 4.5L12.5 6'} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function PlayoffMachine({ teams, season }: { teams: MachineTeam[]; season: string }) {
  const by = useMemo(() => new Map(teams.map(t => [t.abbrev, t])), [teams]);
  const base = useMemo(() => defaultOrder(teams), [teams]);
  const [scenario, setScenario] = useState<Scenario>(() => ({ order: defaultOrder(teams), picks: {} }));
  const [focus, setFocus] = useState('');
  const [tab, setTab] = useState<Tab>('East');
  const [copied, setCopied] = useState(false);
  const loaded = useRef(false);
  const topRef = useRef<HTMLDivElement>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  const finalsRef = useRef<HTMLElement>(null);

  // A shared link reopens its bracket; ?team= follows one team.
  useEffect(() => {
    if (loaded.current) return;
    loaded.current = true;
    const q = new URLSearchParams(window.location.search);
    const team = (q.get('team') ?? '').toUpperCase();
    // Reading the address bar is a one-time sync from outside React; doing it
    // during render would break hydration of the static page.
    /* eslint-disable react-hooks/set-state-in-effect */
    if (q.has('e') || q.has('w') || q.has('p')) setScenario(decodeScenario(teams, { e: q.get('e'), w: q.get('w'), p: q.get('p') }));
    if (by.has(team)) {
      setFocus(team);
      setTab(by.get(team)!.conference);
    }
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [teams, by]);

  const { order, picks } = scenario;
  const bracket = useMemo(() => resolveBracket(teams, order, picks), [teams, order, picks]);
  const chances = useMemo(() => titleChances(teams, order, picks), [teams, order, picks]);
  /** The projected standings with nothing picked: what the chances are compared against. */
  const baseline = useMemo(() => titleChances(teams, base, {}), [teams, base]);

  // Keep the address in step with the bracket (no navigation), so it can be copied and shared.
  useEffect(() => {
    if (!loaded.current) return;
    const q = new URLSearchParams(window.location.search);
    const enc = encodeScenario(teams, order, picks);
    for (const k of ['e', 'w', 'p'] as const) { if (enc[k]) q.set(k, enc[k]!); else q.delete(k); }
    if (focus) q.set('team', focus.toLowerCase()); else q.delete('team');
    const s = q.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${s ? `?${s}` : ''}`);
  }, [teams, order, picks, focus]);

  const reordered = !sameOrder(order, base);
  const untouched = bracket.decided === 0 && !reordered;
  const champion = bracket.champion ? by.get(bracket.champion) : undefined;
  const finals = bracket.matchups[FINALS];

  // ─── Actions ──────────────────────────────────────────────────────────

  /** Pick a team; tapping the picked team again reopens the matchup. Later picks that no longer fit are dropped. */
  const choose = (id: string, abbrev: string) => {
    setScenario(s => {
      const next: Picks = { ...s.picks };
      if (next[id]?.winner === abbrev) delete next[id]; else next[id] = { winner: abbrev };
      return { order: s.order, picks: resolveBracket(teams, s.order, next).picks };
    });
    if (id === FINALS && finals.winner !== abbrev) trackEvent('playoff_machine_champion', { team: abbrev, how: 'pick' });
  };
  const move = (conf: Conf, from: number, to: number) => {
    setScenario(s => {
      const nextOrder = moveTeam(s.order, conf, from, to);
      return nextOrder === s.order ? s : { order: nextOrder, picks: resolveBracket(teams, nextOrder, s.picks).picks };
    });
  };
  const resetOrder = (conf: Conf) => {
    setScenario(s => {
      const nextOrder = { ...s.order, [conf]: base[conf] };
      return { order: nextOrder, picks: resolveBracket(teams, nextOrder, s.picks).picks };
    });
  };
  const showFinals = () => {
    setTab('Finals');
    // After the tab's content is on the page.
    window.setTimeout(() => finalsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  };
  const sim = () => {
    const next = simRest(teams, order, picks);
    const champ = resolveBracket(teams, order, next).champion;
    trackEvent('playoff_machine_sim', { picked_before: bracket.decided, reordered, champion: champ ?? '' });
    if (champ && champ !== bracket.champion) trackEvent('playoff_machine_champion', { team: champ, how: 'sim' });
    setScenario({ order, picks: next });
    showFinals();
  };
  const favorites = () => {
    trackEvent('playoff_machine_favorites', { picked_before: bracket.decided, reordered });
    setScenario({ order, picks: pickFavorites(teams, order, picks) });
    showFinals();
  };
  const reset = () => {
    setScenario({ order: base, picks: {} });
    setTab('East');
    topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch { /* clipboard blocked */ }
    trackEvent('playoff_machine_link_copied', { picked: bracket.decided, champion: bracket.champion ?? '' });
  };

  // ─── A matchup ────────────────────────────────────────────────────────

  const side = (m: Matchup, e: Entrant | null, chance: number | null, open: string) => {
    if (!e) {
      return <div className="flex items-center h-11 px-3 text-sm italic text-[var(--text-sec)] border-t border-[var(--border)]">{open}</div>;
    }
    const t = by.get(e.abbrev);
    const on = m.winner === e.abbrev;
    const off = !!m.winner && !on;
    const ready = !!(m.home && m.away);
    const color = t?.color || '#6b7280';
    const kind = m.bestOf === 1 ? 'game' : 'series';
    const inner = (
      <>
        <span className={`w-4 shrink-0 text-xs font-bold tabular-nums ${on ? 'opacity-80' : 'text-[var(--text-sec)]'}`}>{e.seed}</span>
        <span className={`flex-1 min-w-0 truncate text-sm font-bold ${off ? 'line-through decoration-1' : ''}`}>{t?.name ?? e.abbrev}</span>
        {on && m.games ? <span className="shrink-0 text-[11px] font-semibold opacity-85">in {m.games}</span> : null}
        {chance !== null && <span className={`shrink-0 text-sm tabular-nums ${on ? 'font-black' : 'font-semibold'}`}>{matchPct(chance)}</span>}
      </>
    );
    const cls = `w-full flex items-center gap-2 h-11 pl-3 pr-3 text-left border-t border-[var(--border)] ${focus === e.abbrev && !on ? 'bg-[var(--accent-glow)]' : ''}`;
    const style = on
      ? { background: color, color: textOn(color) }
      : { boxShadow: `inset 4px 0 0 ${color}`, opacity: off ? 0.5 : 1 };
    if (!ready) return <div className={cls} style={style}>{inner}</div>;
    return (
      <button
        type="button"
        onClick={() => choose(m.id, e.abbrev)}
        aria-pressed={on}
        aria-label={`${on ? 'Unpick' : 'Pick'} the ${t?.city ?? ''} ${t?.name ?? e.abbrev} to win the ${kind}${chance !== null ? `, ${matchPct(chance)} chance` : ''}`}
        className={`${cls} transition-colors ${on ? '' : 'hover:bg-[var(--muted)]'}`}
        style={style}
      >
        {inner}
      </button>
    );
  };

  const card = (m: Matchup, big = false) => {
    const copyFor = SLOT_COPY[slotOf(m.id)];
    return (
      <div key={m.id} className={`min-w-0 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] ${big ? 'shadow-sm' : ''}`}>
        <div className="flex items-center justify-between gap-2 px-3 h-7 bg-[var(--muted)] text-[11px] font-bold uppercase tracking-wide text-[var(--text-sec)]">
          <span className="truncate">{copyFor.label}</span>
          <span className="shrink-0 font-semibold normal-case tracking-normal">{copyFor.note}</span>
        </div>
        {side(m, m.home, m.homeWin, copyFor.open[0])}
        {side(m, m.away, m.homeWin === null ? null : 1 - m.homeWin, copyFor.open[1])}
      </div>
    );
  };

  // ─── A conference ─────────────────────────────────────────────────────

  const standings = (c: Conf) => {
    const list = order[c];
    const changed = list.some((a, i) => a !== base[c][i]);
    const groups: Array<{ title: string; from: number; to: number }> = [
      { title: 'Playoffs', from: 0, to: 6 },
      { title: 'Play-in', from: 6, to: 10 },
      { title: 'Out', from: 10, to: list.length },
    ];
    return (
      <div className={`${CARD} overflow-hidden`}>
        <div className="flex items-center justify-between gap-2 px-3 py-2.5 border-b border-[var(--border)]">
          <div>
            <h3 className="font-black leading-tight">Standings</h3>
            <p className="text-xs text-[var(--text-sec)]">Move a team to change the seeds.</p>
          </div>
          <button type="button" onClick={() => resetOrder(c)} disabled={!changed} className="shrink-0 text-xs font-semibold text-[var(--accent)] hover:underline disabled:opacity-0">
            Projected order
          </button>
        </div>
        {groups.map(g => (
          <div key={g.title}>
            <div className={`${LABEL} px-3 py-1 bg-[var(--muted)]`}>{g.title}</div>
            <ol start={g.from + 1} className="divide-y divide-[var(--border)]">
              {list.slice(g.from, g.to).map((a, k) => {
                const i = g.from + k;
                const t = by.get(a)!;
                return (
                  <li
                    key={a}
                    className={`flex items-center gap-2 h-11 pl-2 pr-1.5 ${focus === a ? 'bg-[var(--accent-glow)]' : ''} ${i >= 10 ? 'text-[var(--text-sec)]' : ''}`}
                    style={{ boxShadow: `inset 4px 0 0 ${t.color}` }}
                  >
                    <select
                      aria-label={`Place for the ${t.city} ${t.name}`}
                      value={i + 1}
                      onChange={ev => move(c, i, Number(ev.target.value) - 1)}
                      className="shrink-0 w-11 h-8 rounded-md border border-[var(--border)] bg-[var(--surface)] text-center text-sm font-bold tabular-nums text-[var(--foreground)]"
                    >
                      {list.map((_, n) => <option key={n} value={n + 1}>{n + 1}</option>)}
                    </select>
                    <span className="flex-1 min-w-0">
                      <span className="block truncate text-sm font-bold leading-tight">{t.name}</span>
                      <span className="block truncate text-[11px] tabular-nums text-[var(--text-sec)]">{t.record} · {t.projectedWins.toFixed(0)} proj. W</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => move(c, i, i - 1)}
                      disabled={i === 0}
                      aria-label={`Move the ${t.name} up`}
                      className="shrink-0 w-8 h-8 inline-flex items-center justify-center rounded-md text-[var(--text-sec)] hover:bg-[var(--muted)] hover:text-[var(--foreground)] disabled:opacity-25"
                    >
                      <Arrow up />
                    </button>
                    <button
                      type="button"
                      onClick={() => move(c, i, i + 1)}
                      disabled={i === list.length - 1}
                      aria-label={`Move the ${t.name} down`}
                      className="shrink-0 w-8 h-8 inline-flex items-center justify-center rounded-md text-[var(--text-sec)] hover:bg-[var(--muted)] hover:text-[var(--foreground)] disabled:opacity-25"
                    >
                      <Arrow up={false} />
                    </button>
                  </li>
                );
              })}
            </ol>
          </div>
        ))}
      </div>
    );
  };

  const conference = (c: Conf) => {
    const m = (s: ConfSlot) => bracket.matchups[slotId(c, s)];
    const champ = m('cf').winner ? by.get(m('cf').winner!) : undefined;
    const next: Tab = c === 'East' ? 'West' : 'Finals';
    return (
      <section key={c} aria-labelledby={`pm-${c}`} className={tab === c ? '' : 'hidden lg:block'}>
        <div className="flex flex-wrap items-baseline gap-x-3 mb-3">
          <h2 id={`pm-${c}`} className="text-2xl font-black" style={{ fontFamily: 'var(--font-display)' }}>{`${c}ern Conference`}</h2>
          {champ && <span className="text-sm font-semibold text-[var(--text-sec)]">Champion: {champ.city} {champ.name}</span>}
        </div>
        <div className="grid gap-4 lg:grid-cols-[272px_minmax(0,1fr)] items-start">
          {standings(c)}
          <div className="min-w-0 space-y-4">
            <div>
              <h3 className={`${LABEL} mb-2`}>Play-in tournament</h3>
              <div className="grid gap-2 sm:grid-cols-3">{PLAY_IN.map(s => card(m(s)))}</div>
            </div>
            <div className="grid gap-x-3 gap-y-4 sm:grid-cols-3">
              {SERIES_ROUNDS.map(r => (
                <div key={r.title} className="min-w-0 flex flex-col">
                  <h3 className={`${LABEL} mb-2`}>{r.title}</h3>
                  <div className="flex-1 flex flex-col justify-around gap-2">{r.slots.map(s => card(m(s)))}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
        <button type="button" onClick={() => { setTab(next); tabsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }} className={`${BTN_QUIET} lg:hidden w-full mt-4`}>
          {`Next: ${next === 'Finals' ? 'the Finals' : `${next}ern Conference`} →`}
        </button>
      </section>
    );
  };

  // ─── The Finals, the champion and the title chances ───────────────────

  const ranked = [...teams]
    .map(t => ({ t, now: chances.get(t.abbrev)!, was: baseline.get(t.abbrev)! }))
    .sort((a, b) => b.now.champion - a.now.champion || b.now.confTitle - a.now.confTitle || b.now.playoffs - a.now.playoffs || a.t.abbrev.localeCompare(b.t.abbrev));
  const shown = ranked.filter((r, i) => i < 8 || r.t.abbrev === focus);
  const topChance = Math.max(1, ranked[0]?.now.champion ?? 1);
  const focusTeam = focus ? by.get(focus) : undefined;
  const finalsLoser = finals.loser ? by.get(finals.loser) : undefined;

  const delta = (now: number, was: number) => {
    const d = now - was;
    if (untouched || Math.abs(d) < 0.5) return null;
    return <span className={`ml-1 text-[11px] font-bold tabular-nums ${d > 0 ? 'text-emerald-600' : 'text-red-600'}`}>{d > 0 ? '+' : '−'}{Math.abs(d).toFixed(0)}</span>;
  };

  const finalsSection = (
    <section ref={finalsRef} aria-labelledby="pm-finals" className={`scroll-mt-4 ${tab === 'Finals' ? '' : 'hidden lg:block'}`}>
      <h2 id="pm-finals" className="text-2xl font-black mb-3" style={{ fontFamily: 'var(--font-display)' }}>NBA Finals</h2>
      <div className="grid gap-4 lg:grid-cols-2 items-start">
        <div className="min-w-0 space-y-3">
          {card(finals, true)}
          {finals.home && finals.away && (
            <p className="text-xs text-[var(--text-sec)]">
              Home court: {by.get(finals.home.abbrev)?.name}, the {finals.home.seed === finals.away.seed ? 'team projected for more wins' : 'better seed'}.
            </p>
          )}
          {champion ? (
            <div className="rounded-2xl px-5 py-5" style={{ background: champion.color, color: textOn(champion.color) }} aria-live="polite">
              <div className="text-[11px] font-bold uppercase tracking-widest opacity-80">Your {season} NBA champion</div>
              <div className="text-3xl sm:text-4xl font-black leading-tight mt-1" style={{ fontFamily: 'var(--font-display)' }}>{champion.city} {champion.name}</div>
              <p className="mt-1.5 text-sm opacity-90">
                {finalsLoser ? `They beat the ${finalsLoser.name}${finals.games ? ` in ${finals.games}` : ''}. ` : ''}
                Our weekly forecast gives them a {pct(champion.champion)} chance at the title.
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <Link
                  href={`/trade-machine/play?team=${champion.slug}`}
                  onClick={() => trackEvent('playoff_machine_play_clicked', { team: champion.abbrev })}
                  className="inline-flex items-center rounded-lg px-4 h-10 text-sm font-bold bg-white text-gray-900 hover:bg-gray-100"
                >
                  Play the season as the {champion.name} →
                </Link>
                <button type="button" onClick={copy} className="inline-flex items-center rounded-lg px-4 h-10 text-sm font-bold border border-white/40 bg-black/25 hover:bg-black/35" style={{ color: '#fff' }}>
                  {copied ? 'Link copied ✓' : 'Copy link to this bracket'}
                </button>
              </div>
            </div>
          ) : (
            <div className={`${CARD} px-4 py-4`}>
              <p className="font-bold">{bracket.decided} of {TOTAL} picked.</p>
              <p className="text-sm text-[var(--text-sec)] mt-1">
                Pick both conference finals and the Finals to crown a champion, or let the machine play out everything you have left open.
              </p>
              <button type="button" onClick={sim} className={`${BTN} mt-3 text-white hover:brightness-95`} style={{ background: 'var(--accent)' }}>Sim the rest</button>
            </div>
          )}
        </div>

        <div className={`${CARD} min-w-0 overflow-hidden`}>
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-[var(--border)]">
            <div>
              <h3 className="font-black leading-tight">Title chances from this bracket</h3>
              <p className="text-xs text-[var(--text-sec)]">With your standings and picks. Open games go to the model.</p>
            </div>
            <label className="flex items-center gap-1.5 text-xs text-[var(--text-sec)]">
              Follow
              <select
                value={focus}
                onChange={ev => setFocus(ev.target.value)}
                className="h-8 rounded-md border border-[var(--border)] bg-[var(--surface)] px-1.5 text-sm font-semibold text-[var(--foreground)]"
              >
                <option value="">No team</option>
                {[...teams].sort((a, b) => a.city.localeCompare(b.city) || a.name.localeCompare(b.name)).map(t => (
                  <option key={t.abbrev} value={t.abbrev}>{t.city} {t.name}</option>
                ))}
              </select>
            </label>
          </div>
          {focusTeam && (
            <p className="px-4 py-2.5 text-sm border-b border-[var(--border)] bg-[var(--accent-glow)]">
              <strong>{focusTeam.name}:</strong> {pct(chances.get(focus)!.playoffs)} to make the first round, {pct(chances.get(focus)!.confTitle)} to win the{' '}
              {focusTeam.conference}, {pct(chances.get(focus)!.champion)} to win the title.{' '}
              <Link href={`/predictions/${focusTeam.slug}`} className="font-semibold text-[var(--accent)] hover:underline whitespace-nowrap">{focusTeam.name} odds →</Link>
            </p>
          )}
          <table className="w-full text-sm">
            <thead className="text-xs uppercase text-[var(--text-sec)]">
              <tr>
                <th className="text-left font-semibold px-4 py-2">Team</th>
                <th className="text-right font-semibold px-2 py-2 whitespace-nowrap">Win conf.</th>
                <th className="text-right font-semibold pl-2 pr-4 py-2 whitespace-nowrap">Win title</th>
              </tr>
            </thead>
            <tbody>
              {shown.map(({ t, now, was }) => (
                <tr key={t.abbrev} className={`border-t border-[var(--border)] ${focus === t.abbrev ? 'bg-[var(--accent-glow)]' : ''}`}>
                  <td className="px-4 py-2" style={{ boxShadow: `inset 4px 0 0 ${t.color}` }}>
                    <Link href={`/predictions/${t.slug}`} prefetch={false} className="font-bold hover:underline">{t.name}</Link>
                    <span className="block h-1 mt-1 rounded-full bg-[var(--muted)]" aria-hidden>
                      <span className="block h-1 rounded-full" style={{ width: `${Math.min(100, (now.champion / topChance) * 100)}%`, background: 'var(--accent)' }} />
                    </span>
                  </td>
                  <td className="px-2 py-2 text-right tabular-nums whitespace-nowrap">{pct(now.confTitle)}</td>
                  <td className="pl-2 pr-4 py-2 text-right tabular-nums font-bold whitespace-nowrap">{pct(now.champion)}{delta(now.champion, was.champion)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="px-4 py-2.5 text-[11px] leading-snug text-[var(--text-sec)] border-t border-[var(--border)]">
            {untouched
              ? 'This is the projected bracket with nothing picked. Change a seed or pick a game and the numbers move.'
              : 'The small number is the change from the projected bracket with nothing picked, in percentage points.'}
          </p>
        </div>
      </div>
    </section>
  );

  // ─── Layout ───────────────────────────────────────────────────────────

  const tabs: Tab[] = ['East', 'West', 'Finals'];
  const tabDone = (t: Tab) => (t === 'Finals' ? !!finals.winner : !!bracket.matchups[slotId(t, 'cf')].winner);

  return (
    <div>
      <div ref={topRef} className="scroll-mt-4" />
      <div className={`${CARD} px-4 py-3 mb-4`}>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <div className="flex-1 min-w-[11rem]">
            <p className="text-sm font-bold" aria-live="polite">
              {champion ? `Champion: ${champion.city} ${champion.name}` : `${bracket.decided} of ${TOTAL} picked`}
            </p>
            <div className="mt-1.5 h-1.5 rounded-full bg-[var(--muted)]" aria-hidden>
              <div className="h-1.5 rounded-full transition-[width]" style={{ width: `${(bracket.decided / TOTAL) * 100}%`, background: 'var(--accent)' }} />
            </div>
          </div>
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2 w-full sm:w-auto">
            <button type="button" onClick={sim} disabled={bracket.decided === TOTAL} className={`${BTN} col-span-2 text-white hover:brightness-95`} style={{ background: 'var(--accent)' }}>
              Sim the rest
            </button>
            <button type="button" onClick={favorites} disabled={bracket.decided === TOTAL} className={BTN_QUIET} title="Give every open game to the team the model favors">
              Pick favorites
            </button>
            <button type="button" onClick={copy} className={BTN_QUIET}>{copied ? 'Link copied ✓' : 'Copy link'}</button>
            <button type="button" onClick={reset} disabled={untouched} className={`${BTN} col-span-2 sm:col-span-1 text-[var(--text-sec)] hover:text-[var(--foreground)]`}>
              Reset
            </button>
          </div>
        </div>
      </div>

      <div ref={tabsRef} className="lg:hidden scroll-mt-3 grid grid-cols-3 rounded-xl bg-[var(--surface-2)] p-1 mb-4" role="tablist" aria-label="Part of the bracket">
        {tabs.map(t => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={`h-10 rounded-lg text-sm font-bold transition-colors ${tab === t ? 'bg-[var(--surface)] shadow-sm' : 'text-[var(--text-sec)]'}`}
          >
            {t}{tabDone(t) ? ' ✓' : ''}
          </button>
        ))}
      </div>

      <div className="space-y-10">
        {CONFS.map(conference)}
        {finalsSection}
      </div>
    </div>
  );
}
