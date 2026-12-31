'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { trackEvent } from '@bs/core/analytics/track';
import { setupFor, type MockTeam, type SimulatorData } from '@/lib/mockDraft/build';
import {
  decodeShare,
  encodeShare,
  gradeDraft,
  gradePick,
  replayDraft,
  teamPick,
  type MockShare,
  type PickGrade,
  type Prospect,
  type Selection,
} from '@/lib/mockDraft/engine';
import { listText, posText, prospectLine, textOn } from '@/lib/mockDraft/format';
import { NEED_LABEL, POSITIONS, POS_LABEL, type NeedLevel, type Pos } from '@/lib/mockDraft/needs';
import { OBLIGATIONS } from '@/lib/mockDraft/picks2027';
import { DISPLAY, NeedPill, PickBadge } from './MockDraftBits';

/**
 * The 2027 mock draft simulator. The visitor picks a team; a lottery drawing
 * sets the order; the other 29 teams pick for themselves and the draft stops at
 * each of the visitor's picks.
 *
 * Nothing is stored: a mock is (team, seed, the visitor's picks), which is also
 * what the address bar carries, so a copied link reopens the same draft.
 */

const CARD = 'rounded-2xl border border-[var(--border)] bg-[var(--surface)]';
const BTN = 'rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm font-semibold hover:border-[var(--accent)] transition-colors';
const BTN_PRIMARY = 'rounded-lg px-4 py-2.5 text-sm font-bold text-white hover:brightness-110 disabled:opacity-40 disabled:hover:brightness-100';

const newSeed = () => Math.floor(Math.random() * 0xffffffff) >>> 0;

interface GradedPick {
  selection: Selection;
  prospect: Prospect;
  need: NeedLevel;
  grade: PickGrade;
}

function valueText(pick: number, rank: number): string {
  const gap = pick - rank;
  if (gap === 0) return `Taken right at his board rank, No. ${rank}.`;
  const spots = `${Math.abs(gap)} ${Math.abs(gap) === 1 ? 'spot' : 'spots'}`;
  return gap > 0 ? `No. ${rank} on the board, so ${spots} of value.` : `No. ${rank} on the board, taken ${spots} early.`;
}

export function MockDraftSimulator({ data }: { data: SimulatorData }) {
  const teamBy = useMemo(() => new Map(data.teams.map(t => [t.abbrev, t])), [data.teams]);
  const prospectBy = useMemo(() => new Map(data.prospects.map(p => [p.id, p])), [data.prospects]);

  const [choice, setChoice] = useState<string | null>(null);
  const [mock, setMock] = useState<MockShare | null>(null);
  const [tab, setTab] = useState<'board' | 'log'>('board');
  const [filter, setFilter] = useState<Pos | 'ALL'>('ALL');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);
  const top = useRef<HTMLDivElement>(null);
  const linkRead = useRef(false);
  const wantTop = useRef(false);

  // A shared link (?team=lal&seed=..&p=..) reopens its draft; ?team=lal alone preselects the team.
  useEffect(() => {
    if (linkRead.current) return;
    linkRead.current = true;
    const abbrevs = data.teams.map(t => t.abbrev);
    const share = decodeShare(window.location.search, abbrevs);
    if (share) {
      // Keep only the picks that replay cleanly, so a hand-edited link cannot leave stale ids behind.
      const made = replayDraft(setupFor(data, share.seed), share.seed, share.team, share.picks).selections.filter(s => s.byUser).length;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time read of the link on mount
      setMock({ ...share, picks: share.picks.slice(0, made) });
      return;
    }
    const wanted = (new URLSearchParams(window.location.search).get('team') ?? '').toUpperCase();
    if (abbrevs.includes(wanted)) setChoice(wanted);
  }, [data]);

  const seed = mock?.seed ?? null;
  const setup = useMemo(() => (seed == null ? null : setupFor(data, seed)), [data, seed]);
  const run = useMemo(() => (setup && mock ? replayDraft(setup, mock.seed, mock.team, mock.picks) : null), [setup, mock]);

  function update(next: MockShare | null) {
    setMock(next);
    setOpen(null);
    setQuery('');
    setFilter('ALL');
    setTab('board');
    setCopied(false);
    window.history.replaceState(null, '', next ? `${window.location.pathname}?${encodeShare(next)}` : window.location.pathname);
    wantTop.current = true;
  }

  // After a pick the page is still scrolled to wherever the Draft button was. Bring the
  // top of the simulator back, once the new screen has rendered, so the next thing the
  // visitor sees is the pick they are on (or their grades).
  useEffect(() => {
    if (!wantTop.current) return;
    wantTop.current = false;
    const el = top.current;
    if (!el) return;
    const y = el.getBoundingClientRect().top;
    if (y >= 0 && y <= window.innerHeight * 0.4) return;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ block: 'start', behavior: calm ? 'auto' : 'smooth' });
  }, [mock]);

  function gradesFor(share: MockShare, selections: readonly Selection[]): GradedPick[] {
    return selections
      .filter(s => s.byUser)
      .map(selection => {
        const prospect = prospectBy.get(selection.prospectId)!;
        const need = data.needs[share.team]?.[prospect.pos] ?? 0;
        return { selection, prospect, need, grade: gradePick(selection.pick, prospect.rank, need) };
      });
  }

  function start() {
    if (!choice) return;
    trackEvent('mock_draft_started', { team: choice });
    update({ team: choice, seed: newSeed(), picks: [] });
  }

  function draft(id: number, auto: boolean) {
    if (!mock || !setup) return;
    const next = { ...mock, picks: [...mock.picks, id] };
    const after = replayDraft(setup, next.seed, next.team, next.picks);
    if (after.complete) {
      const overall = gradeDraft(gradesFor(next, after.selections).map(g => g.grade));
      trackEvent('mock_draft_completed', { team: next.team, picks: next.picks.length, grade: overall?.letter ?? null, auto_last: auto });
    }
    update(next);
  }

  function redraw() {
    if (!mock) return;
    trackEvent('mock_draft_redrawn', { team: mock.team });
    update({ team: mock.team, seed: newSeed(), picks: [] });
  }

  function changeTeam() {
    setChoice(mock?.team ?? null);
    update(null);
  }

  async function copyLink() {
    if (!mock) return;
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${window.location.pathname}?${encodeShare(mock)}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
      trackEvent('mock_draft_link_copied', { team: mock.team });
    } catch { /* clipboard blocked */ }
  }

  // ── Step 1: pick a team ────────────────────────────────────────────────────
  if (!mock || !setup || !run) {
    const chosen = choice ? teamBy.get(choice) : undefined;
    return (
      <div ref={top} className={`${CARD} scroll-mt-4 p-4 sm:p-6`}>
        <h2 className="text-xl font-black mb-1" style={DISPLAY}>Pick your team</h2>
        <p className="mb-4 text-sm text-[var(--text-sec)]">
          Each start runs a new lottery drawing for the 16 lottery teams, so the order changes every time. Pick numbers below are
          the projected ones.
        </p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {data.teams.map(t => {
            const picks = data.projectedPicks[t.abbrev] ?? [];
            const on = choice === t.abbrev;
            return (
              <button
                key={t.abbrev}
                type="button"
                aria-pressed={on}
                onClick={() => setChoice(t.abbrev)}
                className="rounded-xl border px-3 py-2 text-left transition-colors hover:border-[var(--accent)]"
                style={on ? { borderColor: t.color, background: t.color, color: textOn(t.color) } : { borderColor: 'var(--border)', background: 'var(--bg)' }}
              >
                <span className="block text-xs opacity-80">{t.city}</span>
                <span className="block font-bold leading-tight">{t.name}</span>
                <span className="block text-xs opacity-80">
                  {picks.length ? `${picks.length === 1 ? 'Pick' : 'Picks'} ${picks.join(', ')}` : 'No picks as projected'}
                </span>
              </button>
            );
          })}
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button type="button" onClick={start} disabled={!chosen} className={BTN_PRIMARY} style={{ background: 'var(--accent)' }}>
            {chosen ? `Start the draft as the ${chosen.name} →` : 'Pick a team to start'}
          </button>
          <span className="text-sm text-[var(--text-sec)]">Two rounds, 60 picks. Free, nothing to sign up for.</span>
        </div>
      </div>
    );
  }

  const team = teamBy.get(mock.team)!;
  const needs = data.needs[team.abbrev];
  const myPicks = setup.order.filter(p => p.owner === team.abbrev);
  const graded = gradesFor(mock, run.selections);
  const log = <DraftLog selections={run.selections} teamBy={teamBy} prospectBy={prospectBy} />;

  // ── Step 3: results ────────────────────────────────────────────────────────
  if (run.complete) {
    const overall = gradeDraft(graded.map(g => g.grade));
    const owed = OBLIGATIONS.filter(o => o.teams.includes(team.abbrev));
    return (
      <div ref={top} className="scroll-mt-4 space-y-6">
        <div className={`${CARD} p-4 sm:p-6`} style={{ borderColor: team.color }}>
          <div className="flex flex-wrap items-center gap-4">
            {overall && (
              <div className="flex h-16 w-16 shrink-0 flex-col items-center justify-center rounded-2xl" style={{ background: team.color, color: textOn(team.color) }}>
                <span className="text-2xl font-black leading-none" style={DISPLAY}>{overall.letter}</span>
                <span className="text-[10px] font-bold uppercase tracking-wider opacity-80">Grade</span>
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]">Draft complete</p>
              <h2 className="text-2xl font-black" style={DISPLAY}>{team.fullName} 2027 mock draft</h2>
              <p className="text-sm text-[var(--text-sec)]">
                {graded.length
                  ? `${graded.length} ${graded.length === 1 ? 'pick' : 'picks'}, graded against the consensus board and the roster's needs.`
                  : `The ${team.name} do not hold a pick in this drawing.`}
              </p>
            </div>
          </div>

          {graded.length > 0 ? (
            <ul className="mt-4 divide-y divide-[var(--border)] border-y border-[var(--border)]">
              {graded.map(({ selection, prospect, need, grade }) => (
                <li key={selection.pick} className="flex items-start gap-3 py-3">
                  <PickBadge pick={selection.pick} color={team.color} textColor={textOn(team.color)} />
                  <div className="min-w-0 flex-1">
                    <p className="font-bold">{prospect.name}</p>
                    <p className="text-sm text-[var(--text-sec)]">{prospectLine(prospect)}</p>
                    <p className="mt-1 text-sm">
                      {valueText(selection.pick, prospect.rank)}
                      {need >= 2 ? ` ${POS_LABEL[prospect.pos]} is a ${NEED_LABEL[need].toLowerCase()} for the ${team.name}.` : ''}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-lg border border-[var(--border)] px-2.5 py-1 text-lg font-black tabular-nums" style={DISPLAY}>{grade.letter}</span>
                </li>
              ))}
            </ul>
          ) : (
            owed.length > 0 && (
              <ul className="mt-4 list-disc space-y-1 pl-5 text-sm leading-relaxed text-[var(--text-sec)]">
                {owed.map(o => <li key={o.text}>{o.text}</li>)}
              </ul>
            )
          )}

          <div className="mt-5 grid gap-2 sm:grid-cols-2">
            <Link
              href={`/trade-machine/play?team=${team.slug}`}
              prefetch={false}
              onClick={() => trackEvent('mock_draft_play_clicked', { team: team.abbrev })}
              className="flex items-center justify-center rounded-xl px-4 py-3 text-center font-bold shadow-sm hover:brightness-110"
              style={{ background: 'var(--accent)', color: '#fff' }}
            >
              Run the {team.name} for real →
            </Link>
            <button type="button" onClick={redraw} className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-4 py-3 font-bold hover:border-[var(--accent)]">
              Draft again with a new lottery
            </button>
          </div>
          <p className="mt-2 text-xs text-[var(--text-sec)]">
            &ldquo;Run the {team.name} for real&rdquo; starts the real 2026-27 season in BS Hoops as their general manager. Free in your browser.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" onClick={copyLink} className={BTN}>{copied ? 'Link copied' : 'Copy a link to this draft'}</button>
            <button type="button" onClick={changeTeam} className={BTN}>Pick another team</button>
            <Link href={`/mock-draft/2027/${team.slug}`} prefetch={false} className={BTN}>{team.name} draft picks and needs</Link>
          </div>
        </div>

        <div className={`${CARD} overflow-hidden`}>
          <h3 className="border-b border-[var(--border)] bg-[var(--muted)] px-4 py-2.5 font-bold">All 60 picks of this draft</h3>
          {log}
        </div>
      </div>
    );
  }

  // ── Step 2: on the clock ───────────────────────────────────────────────────
  const onClock = run.onClock!;
  const from = onClock.original !== team.abbrev ? teamBy.get(onClock.original) : undefined;
  const lastMine = run.selections.map(s => s.byUser).lastIndexOf(true);
  const since = run.selections.slice(lastMine + 1);
  const drafted = graded.map(g => g.prospect.pos);
  const wanted = query.trim().toLowerCase();
  const board = run.available.filter(p =>
    (filter === 'ALL' || p.pos === filter || p.pos2 === filter) &&
    (!wanted || p.name.toLowerCase().includes(wanted) || p.team.toLowerCase().includes(wanted)));
  const needOrder = [...POSITIONS].sort((a, b) => (needs?.[b] ?? 0) - (needs?.[a] ?? 0));

  function autoPick() {
    const pick = teamPick({ pick: onClock.pick, available: run!.available, needs, drafted, seed: mock!.seed });
    draft(pick.id, true);
  }

  return (
    <div ref={top} className="scroll-mt-4 space-y-4">
      <div className={`${CARD} p-4 sm:p-5`} style={{ borderColor: team.color }}>
        <div className="flex items-center gap-3">
          <PickBadge pick={onClock.pick} color={team.color} textColor={textOn(team.color)} />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]">You are on the clock</p>
            <h2 className="text-xl font-black leading-tight" style={DISPLAY}>{team.fullName}, pick No. {onClock.pick}</h2>
            <p className="text-sm text-[var(--text-sec)]">
              Round {onClock.round}{from ? `, from the ${from.name}` : ''}. Your picks in this draft: {listText(myPicks.map(p => `No. ${p.pick}`))}.
            </p>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-1.5 text-sm">
          <span className="mr-1 text-[var(--text-sec)]">Roster needs:</span>
          {needOrder.map(pos => <NeedPill key={pos} level={needs?.[pos] ?? 0} label={`${pos} · ${NEED_LABEL[needs?.[pos] ?? 0]}`} />)}
        </div>
        {since.length > 0 && (
          <p className="mt-3 text-sm leading-relaxed text-[var(--text-sec)]">
            <strong className="text-[var(--foreground)]">{lastMine < 0 ? 'Already off the board' : 'Since your last pick'}:</strong>{' '}
            {since.slice(-6).map(s => `${s.pick}. ${prospectBy.get(s.prospectId)!.name} (${s.owner})`).join(' · ')}
            {since.length > 6 ? ` · and ${since.length - 6} earlier` : ''}
          </p>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" onClick={autoPick} className={BTN}>Let the front office pick</button>
          {mock.picks.length > 0 && (
            <button type="button" onClick={() => update({ ...mock, picks: mock.picks.slice(0, -1) })} className={BTN}>Undo my last pick</button>
          )}
          <button type="button" onClick={redraw} className={BTN}>New lottery drawing</button>
          <button type="button" onClick={changeTeam} className={BTN}>Change team</button>
        </div>
      </div>

      <div className="flex gap-2 lg:hidden" role="tablist" aria-label="Draft views">
        {([['board', `Board (${run.available.length})`], ['log', `Picks so far (${run.selections.length})`]] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className="flex-1 rounded-lg border px-3 py-2 text-sm font-bold"
            style={tab === key ? { borderColor: 'var(--accent)', background: 'var(--accent)', color: '#fff' } : { borderColor: 'var(--border)', background: 'var(--surface)' }}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_340px]">
        <section className={`${CARD} overflow-hidden ${tab === 'board' ? '' : 'hidden lg:block'}`} aria-label="Available prospects">
          <div className="border-b border-[var(--border)] bg-[var(--muted)] px-3 py-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="mr-auto font-bold">Best available</h3>
              <input
                type="search"
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="Search name or school"
                aria-label="Search prospects by name or school"
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-sm sm:w-56"
              />
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {(['ALL', ...POSITIONS] as const).map(key => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={filter === key}
                  onClick={() => setFilter(key)}
                  className="rounded-full border px-3 py-1 text-xs font-bold"
                  style={filter === key ? { borderColor: 'var(--accent)', background: 'var(--accent)', color: '#fff' } : { borderColor: 'var(--border)', background: 'var(--bg)' }}
                >
                  {key === 'ALL' ? 'All' : key}
                </button>
              ))}
            </div>
          </div>
          {board.length === 0 ? (
            <p className="px-4 py-6 text-sm text-[var(--text-sec)]">No prospect left on the board matches that.</p>
          ) : (
            <ul>
              {board.map(p => {
                const need = Math.max(needs?.[p.pos] ?? 0, 0) as NeedLevel;
                const isOpen = open === p.id;
                return (
                  <li key={p.id} className="border-b border-[var(--border)] last:border-b-0">
                    <div className="flex items-start gap-3 px-3 py-2.5">
                      <span className="w-6 shrink-0 pt-0.5 text-right text-sm font-bold tabular-nums text-[var(--text-sec)]">{p.rank}</span>
                      <button type="button" onClick={() => setOpen(isOpen ? null : p.id)} aria-expanded={isOpen} className="min-w-0 flex-1 text-left">
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="font-bold">{p.name}</span>
                          {need >= 2 && <NeedPill level={need} label={NEED_LABEL[need]} />}
                        </span>
                        <span className="block text-sm text-[var(--text-sec)]">{prospectLine(p)}</span>
                        {!isOpen && <span className="block text-xs font-semibold text-[var(--accent)]">Scouting note</span>}
                      </button>
                      <button
                        type="button"
                        onClick={() => draft(p.id, false)}
                        aria-label={`Draft ${p.name}`}
                        className="shrink-0 rounded-lg px-3.5 py-2 text-sm font-bold text-white hover:brightness-110"
                        style={{ background: 'var(--accent)' }}
                      >
                        Draft
                      </button>
                    </div>
                    {isOpen && (
                      <div className="space-y-1.5 px-3 pb-3 pl-12 text-sm leading-relaxed">
                        <p>{p.note}</p>
                        {p.stats && <p className="text-[var(--text-sec)]"><strong className="text-[var(--foreground)]">This season:</strong> {p.stats}</p>}
                        {p.status && <p className="text-[var(--text-sec)]"><strong className="text-[var(--foreground)]">Note:</strong> {p.status}</p>}
                        {p.from && <p className="text-[var(--text-sec)]"><strong className="text-[var(--foreground)]">From:</strong> {p.from}</p>}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className={`${CARD} self-start overflow-hidden ${tab === 'log' ? '' : 'hidden lg:block'}`} aria-label="Picks so far">
          <h3 className="border-b border-[var(--border)] bg-[var(--muted)] px-3 py-2.5 font-bold">Picks so far</h3>
          {run.selections.length === 0 ? (
            <p className="px-4 py-6 text-sm text-[var(--text-sec)]">You have the first pick. Nobody is off the board yet.</p>
          ) : (
            <div className="lg:max-h-[640px] lg:overflow-y-auto">{log}</div>
          )}
        </section>
      </div>
    </div>
  );
}

function DraftLog({ selections, teamBy, prospectBy }: {
  selections: readonly Selection[];
  teamBy: ReadonlyMap<string, MockTeam>;
  prospectBy: ReadonlyMap<number, Prospect>;
}) {
  return (
    <ol>
      {selections.map(s => {
        const p = prospectBy.get(s.prospectId)!;
        const t = teamBy.get(s.owner)!;
        return (
          <li key={s.pick}>
            {(s.pick === 1 || s.pick === 31) && (
              <p className="border-b border-[var(--border)] px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]">
                Round {s.round}
              </p>
            )}
            <div
              className="flex items-start gap-2 border-b border-[var(--border)] px-3 py-1.5 text-sm"
              style={s.byUser ? { background: 'color-mix(in srgb, var(--accent) 14%, transparent)' } : undefined}
            >
              <span className="w-6 shrink-0 text-right font-bold tabular-nums">{s.pick}</span>
              <span className="mt-[5px] inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: t.color }} aria-hidden="true" />
              <span className="w-9 shrink-0 font-semibold" title={t.fullName}>{s.owner}</span>
              <span className="min-w-0 flex-1">
                <span className="font-semibold">{p.name}</span>{' '}
                <span className="text-[var(--text-sec)]">{posText(p)}, {p.team}</span>
                {s.byUser && <span className="ml-1 text-xs font-bold text-[var(--accent)]">Your pick</span>}
              </span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
