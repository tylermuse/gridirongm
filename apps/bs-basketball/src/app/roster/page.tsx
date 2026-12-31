'use client';

import { useCallback, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useLeagueOrHydrate } from '@/lib/store/useLeagueOrHydrate';
import { useLeagueStore } from '@/lib/store/leagueStore';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/ui/PageHeader';
import { PlayerModal } from '@/components/modals/PlayerModal';
import { ExtendModal } from '@/components/modals/ExtendModal';
import { ReleaseModal } from '@/components/modals/ReleaseModal';
import { DetailsPanel } from '@/components/roster/DetailsPanel';
import { LineupBoard } from '@/components/roster/LineupBoard';
import { PlayerPanel } from '@/components/roster/PlayerPanel';
import { NAME_CLS, OvrChip, PlainTh, ResponsiveName, injuryStatus, type InjuryStatus } from '@/components/roster/RosterCells';
import { RosterList, ROSTER_VIEWS, sortRows, type RosterSort, type RosterView } from '@/components/roster/RosterList';
import { StarterPicker } from '@/components/roster/StarterPicker';
import { fullName, seasonLine, type RosterRow } from '@/components/roster/rosterRow';
import { useMediaQuery } from '@/components/roster/useMediaQuery';
import { resolveLineup, validateBasketballLineup } from '@/lib/lineup';
import {
  SLOTS, bestOrder, moveOnBench, projectedMinutes, sameOrder, spotLabel, startAt, takeBenchSpot, teamOrder, toLineup, type Order,
} from '@/lib/roster/lineupEdit';
import { getHeadCoach, coachScheme, schemeFit } from '@/lib/coaching/coaches';
import { canPlayThrough, getInjuries } from '@/lib/injuries';
import { activeSuspension } from '@/lib/discipline';
import { teamCap, fmtMoney } from '@/lib/dashboard/summary';
import { capRoom } from '@/lib/freeAgency/freeAgency';
import { upcomingSeason } from '@/lib/draft/draft';
import { getMaxRoster } from '@/lib/rules/leagueRules';
import { regularSeasonStatsByPlayer, statsForPlayer } from '@/lib/stats/seasonStats';
import { playerMood, moodFactors } from '@/lib/roster/mood';
import { contractYearsLeft } from '@/lib/roster/playerActions';
import { effectiveStarterIds } from '@/lib/roster/role';
import { tradeRequestBadge } from '@/lib/roster/tradeRequests';
import type { BasketballPlayer, BasketballPosition, BasketballStats, BasketballTeam } from '@bs/sport-basketball';

/**
 * /roster: the roster, the lineup and everything you do to one player.
 *   - Roster: the list grouped by who plays, with four sets of columns. Press a
 *     spot to change who holds it, a name to open him in the side panel.
 *   - Lineup: the five spots with who is behind each starter, and the bench order.
 *   - Injuries: the team's injury report.
 * Lineup changes save as they are made; Undo steps back through this visit's.
 */

const POS_COLORS: Record<BasketballPosition, string> = {
  PG: '#06b6d4', SG: '#10b981', SF: '#f59e0b', PF: '#f97316', C: '#8b5cf6',
};

type Tab = 'roster' | 'lineup' | 'injuries';
type DecisionKey = 'over' | 'expiring' | 'hurt' | 'misfit' | 'mood';
type PanelTarget = { kind: 'player'; id: string } | { kind: 'spot'; slot: BasketballPosition };

const ctl = 'h-11 sm:h-8 px-3 rounded-lg border border-[var(--border)] text-xs font-semibold hover:bg-[var(--surface-2)] disabled:opacity-40 disabled:pointer-events-none';

export default function RosterPage() {
  const { league, loading, error } = useLeagueOrHydrate();
  const saveLineup = useLeagueStore(s => s.saveLineup);
  const playThroughInjury = useLeagueStore(s => s.playThroughInjury);
  const router = useRouter();
  const [modalPlayerId, setModalPlayerId] = useState<string | null>(null);
  const [extendId, setExtendId] = useState<string | null>(null);
  const [releaseId, setReleaseId] = useState<string | null>(null);
  // FEAT-26: which team's roster we're viewing. Defaults to the user's team;
  // any other selection renders read-only (no lineup editing / front-office).
  const [viewTeamId, setViewTeamId] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('roster');
  const [view, setView] = useState<RosterView>('overview');
  const [filterPos, setFilterPos] = useState<'ALL' | BasketballPosition>('ALL');
  const [decision, setDecision] = useState<DecisionKey | null>(null);
  const [sort, setSort] = useState<RosterSort>(null);
  const [panel, setPanel] = useState<PanelTarget | null>(null);
  const [note, setNote] = useState<string | null>(null);
  // Earlier lineups from this visit. Only good for the players they were made of.
  const [past, setPast] = useState<{ key: string; orders: Order[] }>({ key: '', orders: [] });
  const docked = useMediaQuery('(min-width: 1200px)');
  const closePanel = useCallback(() => setPanel(null), []);

  const activeTeamId = viewTeamId ?? league?.userTeamId ?? null;
  const isReadOnly = !!league && activeTeamId !== league.userTeamId;

  const team = useMemo<BasketballTeam | null>(() => {
    if (!league || !activeTeamId) return null;
    return (league.teams.find(t => t.id === activeTeamId) as BasketballTeam | undefined) ?? null;
  }, [league, activeTeamId]);

  const roster = useMemo<BasketballPlayer[]>(() => {
    if (!league || !team) return [];
    const players = league.players as Record<string, BasketballPlayer>;
    return team.playerIds.map(id => players[id]).filter((p): p is BasketballPlayer => !!p);
  }, [league, team]);

  const statsMap = useMemo(() => (league ? regularSeasonStatsByPlayer(league) : new Map()), [league]);

  if (loading && !league) return <Shell><p className="opacity-60">Loading…</p></Shell>;
  if (!league) return <Shell><p>{error ?? 'No league loaded.'}</p></Shell>;
  if (!team) {
    return (
      <Shell>
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)]">
          <EmptyState icon="👥" title="No team yet" message="Pick a team from the League page to manage its roster." />
        </div>
      </Shell>
    );
  }

  const season = league.currentSeason;
  const cap = teamCap(league, team);
  const maxRoster = getMaxRoster(league);
  const injuries = getInjuries(league);
  const injuryOf = (id: string): InjuryStatus | null => injuryStatus(injuries[id], league.currentTick);
  const canPlay = (id: string) => !injuryOf(id) && !activeSuspension(league, id);
  const injured = roster
    .map(p => ({ p, st: injuryOf(p.id) }))
    .filter((x): x is { p: BasketballPlayer; st: InjuryStatus } => !!x.st)
    .sort((a, b) => (b.st.daysLeft ?? 1e9) - (a.st.daysLeft ?? 1e9));
  const suspendedCount = roster.filter(p => activeSuspension(league, p.id)).length;
  const capClass = cap.capRoom > 10_000_000 ? 'text-green-600' : cap.capRoom > 0 ? 'text-amber-600' : 'text-red-600';
  const overLimit = !isReadOnly && roster.length > maxRoster;
  // Between seasons the bar above quotes next season's cap room, so name the
  // season on both figures instead of showing two that seem to disagree.
  const nextCapSeason = upcomingSeason(league);
  const nextRoom = nextCapSeason !== season ? capRoom(league, team.id) : null;

  // ─── The rows ────────────────────────────────────────────────────────────
  const order = teamOrder(team, roster);
  // Games leave hurt and suspended players out and promote from the bench, so
  // minutes come from the lineup that will really play.
  const available = roster.filter(p => canPlay(p.id));
  const playing: Order = available.length === roster.length ? order : (() => {
    const l = resolveLineup({ ...team, sportData: { ...team.sportData, lineup: toLineup(order, team) } }, available);
    return { starters: [...l.starters] as string[], bench: [...l.bench] as string[] };
  })();
  const minutes = projectedMinutes(playing, available);
  const effectiveStarters = effectiveStarterIds(league, team, roster);
  const talent = [...roster].sort((a, b) => b.ratings.overall - a.ratings.overall).map(p => p.id as string);
  const pendingResign = new Set<string>((league.sportData as { pendingResign?: string[] } | undefined)?.pendingResign ?? []);
  const hc = getHeadCoach(league, team.id);
  const hcScheme = hc ? coachScheme(hc) : null;
  const place = [...order.starters, ...order.bench];
  const allRows: RosterRow[] = [...roster]
    .sort((a, b) => place.indexOf(a.id) - place.indexOf(b.id))
    .map(p => {
      const starter = order.starters.includes(p.id);
      const covers = playing.starters.indexOf(p.id);
      const about = { player: p, team, talentRank: talent.indexOf(p.id), isStarter: starter || effectiveStarters.has(p.id), yearsLeft: contractYearsLeft(p, season) };
      const mood = playerMood(about);
      return {
        p, starter, mood,
        spot: spotLabel(order, p.id),
        min: minutes.get(p.id) ?? 0,
        fillIn: !starter && covers >= 0 ? SLOTS[covers] : null,
        injury: injuryOf(p.id),
        suspendedGames: activeSuspension(league, p.id)?.gamesLeft ?? 0,
        pending: pendingResign.has(p.id),
        tradeRequest: tradeRequestBadge(p, season, mood)?.label ?? null,
        fit: hcScheme ? schemeFit(p, hcScheme) : null,
        factors: moodFactors(about),
        line: seasonLine(p, statsForPlayer(statsMap, p.id) as BasketballStats),
      };
    });
  const rowById = new Map(allRows.map(r => [r.p.id as string, r]));
  // Starters outside their position group: the engine's own warning, so guards at either guard spot are fine.
  const misfits = new Set<string>(validateBasketballLineup(toLineup(order, team), roster).warnings
    .map(w => w.ref?.id as string).filter(id => id && order.starters.includes(id)));

  const tests: Record<DecisionKey, (r: RosterRow) => boolean> = {
    over: r => r.spot === 'Out',
    expiring: r => contractYearsLeft(r.p, season) <= 1,
    hurt: r => r.spot !== 'Out' && (!!r.injury || r.suspendedGames > 0),
    misfit: r => misfits.has(r.p.id),
    mood: r => !!r.tradeRequest || r.mood.label === 'Angry' || r.mood.label === 'Unhappy',
  };
  const count = (k: DecisionKey) => allRows.filter(tests[k]).length;
  const decisions: { key: DecisionKey; n: number; text: string; view: RosterView }[] = isReadOnly ? [] : ([
    { key: 'over', n: overLimit ? roster.length - maxRoster : 0, text: 'over the roster limit', view: 'contracts' },
    { key: 'expiring', n: count('expiring'), text: count('expiring') === 1 ? 'expiring contract' : 'expiring contracts', view: 'contracts' },
    { key: 'hurt', n: count('hurt'), text: 'in your rotation can\'t play', view: 'overview' },
    { key: 'misfit', n: count('misfit'), text: count('misfit') === 1 ? 'starter out of position' : 'starters out of position', view: 'overview' },
    { key: 'mood', n: count('mood'), text: count('mood') === 1 ? 'unhappy player' : 'unhappy players', view: 'overview' },
  ] as const).filter(d => d.n > 0);
  const activeDecision = decisions.some(d => d.key === decision) ? decision : null;
  const rows = sortRows(
    allRows.filter(r => (filterPos === 'ALL' || r.p.sportData.position === filterPos) && (!activeDecision || tests[activeDecision](r))),
    view, season, sort,
  );

  // ─── Changing the lineup ─────────────────────────────────────────────────
  const rosterKey = `${team.id}:${[...roster.map(p => p.id)].sort().join()}`;
  const undoable = past.key === rosterKey ? past.orders : [];
  const commit = async (next: Order, text: string, history: Order[]) => {
    // A sim or a trade is running and would write its own lineup over this one.
    if (loading) { setNote('One moment, the game is busy. Try that again.'); return; }
    setPast({ key: rosterKey, orders: history });
    setNote(text);
    if (!(await saveLineup(team.id, toLineup(next, team)))) setNote('That change could not be saved. Try again.');
  };
  const change = (next: Order, text: string) => { if (next !== order) void commit(next, text, [...undoable, order]); };
  const undo = () => { const last = undoable[undoable.length - 1]; if (last) void commit(last, 'Undone.', undoable.slice(0, -1)); };
  const nameOf = (id: string) => { const r = rowById.get(id); return r ? fullName(r.p) : ''; };
  const start = (id: string, slot: number) => {
    const old = order.starters[slot];
    const next = startAt(order, id, slot);
    const spot = spotLabel(next, old);
    change(next, `${nameOf(id)} starts at ${SLOTS[slot]}.${old ? ` ${nameOf(old)} ${spot === 'Out' ? 'is out of the rotation' : `is now ${spot}`}.` : ''}`);
  };
  const benchTo = (next: Order, id: string) => {
    const spot = spotLabel(next, id);
    change(next, `${nameOf(id)} ${spot === 'Out' ? 'is out of the rotation' : `is now ${spot}`}.`);
  };
  const useBest = () => {
    // Out for a while or suspended: not in the best lineup. Day-to-day players keep their spot, and someone fills in until they are back.
    const next = bestOrder(roster, id => { const st = injuryOf(id); return (!!st && !st.gtd) || !!activeSuspension(league, id); });
    if (sameOrder(next, order)) { setNote('Already your best lineup. Nothing to change.'); return; }
    const n = next.starters.filter((id, i) => id !== order.starters[i]).length;
    change(next, n ? `Best lineup set. ${n} starting ${n === 1 ? 'spot' : 'spots'} changed.` : 'Bench put in its best order.');
  };

  // ─── The side panel ──────────────────────────────────────────────────────
  const openPlayer = (id: string) => { setPanel({ kind: 'player', id }); setNote(null); };
  const openSpot = (slot: BasketballPosition) => { setPanel({ kind: 'spot', slot }); setNote(null); };
  const switchTab = (t: Tab) => { setTab(t); setPanel(null); setNote(null); };
  const switchTeam = (id: string) => { setViewTeamId(id); setPanel(null); setNote(null); setDecision(null); };
  const listed: string[] = tab === 'injuries' ? injured.map(x => x.p.id) : tab === 'lineup' ? place.filter(id => rowById.has(id)) : rows.map(r => r.p.id);
  // Beside the list there is always someone to show; as a sheet it opens only when asked.
  const target: PanelTarget | null = panel && (panel.kind === 'spot' || rowById.has(panel.id)) ? panel
    : !docked ? null
    : tab === 'lineup' ? { kind: 'spot', slot: 'PG' }
    : listed[0] ? { kind: 'player', id: listed[0] } : null;

  const playerPanel = (id: string) => {
    const r = rowById.get(id);
    if (!r) return null;
    const at = listed.indexOf(id);
    const step = (d: 1 | -1) => (listed.length > 1 ? () => openPlayer(listed[(Math.max(at, 0) + d + listed.length) % listed.length]) : undefined);
    const move = (d: -1 | 1) => { const next = moveOnBench(order, id, d); return next === order ? undefined : () => benchTo(next, id); };
    const mine = !isReadOnly;
    return (
      <PlayerPanel
        row={r}
        season={season}
        note={docked ? null : note}
        place={at >= 0 ? `${at + 1} of ${listed.length} in this list` : ''}
        onPrev={step(-1)}
        onNext={step(1)}
        onClose={docked ? undefined : closePanel}
        spots={mine ? SLOTS.map((label, i) => ({ label, on: order.starters[i] === id, onClick: () => { if (order.starters[i] !== id) start(id, i); } })) : []}
        onMore={mine && !r.starter ? move(-1) : undefined}
        onFewer={mine && !r.starter ? move(1) : undefined}
        onExtend={mine ? () => setExtendId(id) : undefined}
        // Opens the Trading Block with him on it, to solicit offers.
        onTrade={mine ? () => router.push(`/trade?block=${id}`) : undefined}
        onRelease={mine ? () => setReleaseId(id) : undefined}
        onTarget={!mine && league.userTeamId ? () => router.push(`/trade?target=${team.id}&getPlayer=${id}`) : undefined}
        onPlayThrough={mine && r.injury && canPlayThrough(injuries[id]) ? () => { void playThroughInjury(id); setNote(`${nameOf(id)} is back and will play.`); } : undefined}
        onProfile={() => setModalPlayerId(id)}
      />
    );
  };
  const spotPanel = (slot: BasketballPosition) => {
    const i = SLOTS.indexOf(slot);
    const natural = (r: RosterRow) => Number(r.p.sportData.position === slot);
    return (
      <StarterPicker
        slot={slot}
        rows={[...allRows].sort((a, b) => natural(b) - natural(a) || b.p.ratings.overall - a.p.ratings.overall)}
        readOnly={isReadOnly}
        note={docked ? null : note}
        onStart={id => start(id, i)}
        onDone={!docked ? closePanel : tab === 'lineup' ? undefined : () => { if (order.starters[i]) openPlayer(order.starters[i]); else closePanel(); }}
      />
    );
  };

  const saveBar = !isReadOnly && (
    <div className="flex flex-wrap items-center gap-2">
      {/* What the last move did. The phone sheet covers this line, so it repeats there. */}
      <p role="status" className="basis-full sm:basis-auto sm:flex-1 text-xs text-[var(--text-sec)]">
        {note ?? (tab === 'roster' ? 'Press a spot, like PG or 6th, to change who plays there. Changes save as you make them.' : 'Press a spot to choose who starts there. Changes save as you make them.')}
      </p>
      <button className={ctl} disabled={undoable.length === 0} onClick={undo}>Undo</button>
      <button className={ctl} onClick={useBest}>Use best lineup</button>
    </div>
  );

  return (
    <Shell>
      <PageHeader
        quickNav="roster"
        className="mb-4"
        title={
          <span className="inline-flex flex-wrap items-center gap-2">
            {/* Phones: the team picker beside this already names the team. */}
            <span className="sr-only sm:not-sr-only">{team.city} {team.name} Roster</span>
            {/* FEAT-26: team switcher — view any team's roster read-only */}
            <select
              aria-label="View team roster"
              value={team.id}
              onChange={e => switchTeam(e.target.value)}
              className="h-10 sm:h-8 px-2 text-sm sm:text-xs font-semibold normal-case tracking-normal rounded border bg-[var(--surface-2)] hover:bg-[var(--surface)] cursor-pointer"
              style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
            >
              {[...league.teams]
                .sort((a, b) => `${a.city} ${a.name}`.localeCompare(`${b.city} ${b.name}`))
                .map(t => (
                  <option key={t.id} value={t.id}>
                    {t.abbreviation} — {t.city} {t.name}{t.id === league.userTeamId ? ' (You)' : ''}
                  </option>
                ))}
            </select>
            {isReadOnly && (
              <span className="text-[10px] font-bold uppercase tracking-wide rounded-full px-2 py-0.5" style={{ background: 'color-mix(in srgb, var(--text-sec) 16%, transparent)', color: 'var(--text-sec)' }}>
                Read-only
              </span>
            )}
          </span>
        }
        subtitle={
          <span className="flex flex-wrap items-center gap-x-4 gap-y-0.5">
            <span className="tabular-nums font-semibold text-[var(--text)]">{team.record.wins}–{team.record.losses}</span>
            <span className={`tabular-nums ${overLimit ? 'text-red-600 font-bold' : ''}`}>{roster.length}/{maxRoster} players</span>
            <span className="tabular-nums">Payroll {fmtMoney(cap.payroll)}</span>
            <span className={`tabular-nums ${capClass}`}>
              {nextRoom !== null && `${season}: `}{cap.capRoom >= 0 ? `${fmtMoney(cap.capRoom)} cap space` : `${fmtMoney(-cap.capRoom)} over cap`}
            </span>
            {nextRoom !== null && (
              <span className={`tabular-nums ${nextRoom >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                {nextCapSeason}: {nextRoom >= 0 ? `${fmtMoney(nextRoom)} cap space` : `${fmtMoney(-nextRoom)} over cap`}
              </span>
            )}
            {injured.length > 0 && <span className="text-red-600">{injured.length} injured</span>}
            {suspendedCount > 0 && <span style={{ color: '#a855f7' }}>{suspendedCount} suspended</span>}
          </span>
        }
        right={overLimit && (
          <span className="text-xs font-bold rounded-full px-3 py-1 text-red-600 bg-red-500/15">Cut to {maxRoster}</span>
        )}
      />

      <div role="group" aria-label="Page" className="flex gap-1 border-b border-[var(--border)] mb-3">
        {([['roster', 'Roster'], ['lineup', 'Lineup'], ['injuries', 'Injuries']] as const).map(([key, label]) => (
          <button
            key={key}
            onClick={() => switchTab(key)}
            aria-pressed={tab === key}
            className={`flex-1 sm:flex-none min-h-11 px-4 -mb-px border-b-[3px] text-base font-bold ${tab === key ? 'border-[var(--accent)] text-[var(--text)]' : 'border-transparent text-[var(--text-sec)] hover:text-[var(--text)]'}`}
          >
            {label}{key === 'injuries' && injured.length > 0 && <span className="font-normal"> {injured.length}</span>}
          </button>
        ))}
      </div>

      {tab === 'roster' && decisions.length > 0 && (
        <section aria-label="Needs a decision" className="flex items-center gap-2 mb-3 overflow-x-auto no-scrollbar sm:flex-wrap">
          <span className="shrink-0 text-xs font-bold">Needs a decision</span>
          {decisions.map(d => (
            <button
              key={d.key}
              aria-pressed={activeDecision === d.key}
              onClick={() => {
                if (activeDecision === d.key) { setDecision(null); return; }
                setDecision(d.key); setView(d.view); setFilterPos('ALL'); setSort(null); setPanel(null); setNote(null);
              }}
              className={`shrink-0 min-h-10 sm:min-h-8 px-3 rounded-full border text-xs ${activeDecision === d.key ? 'bg-amber-500/15 border-amber-500' : 'bg-[var(--surface)] border-[var(--border)] hover:border-amber-500'}`}
            >
              <strong>{d.n}</strong> {d.text}
            </button>
          ))}
        </section>
      )}

      <div className="flex items-start gap-4">
        <div className="flex-1 min-w-0">
          {tab === 'roster' && (
            <section aria-label="Players" className="bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden">
              <div className="flex flex-wrap items-center gap-2 p-2.5">
                <div role="group" aria-label="Columns" className="flex w-full sm:w-auto bg-[var(--surface-2)] rounded-lg p-0.5">
                  {ROSTER_VIEWS.map(v => (
                    <button
                      key={v.key}
                      onClick={() => { setView(v.key); setSort(null); }}
                      aria-pressed={view === v.key}
                      className={`flex-1 sm:flex-none min-h-10 sm:min-h-8 px-1 sm:px-3 rounded-md text-xs font-semibold ${view === v.key ? 'bg-[var(--surface)] text-[var(--text)] shadow-sm' : 'text-[var(--text-sec)] hover:text-[var(--text)]'}`}
                    >
                      {v.label}
                    </button>
                  ))}
                </div>
                <div role="group" aria-label="Position" className="flex gap-1 w-full sm:w-auto sm:ml-auto overflow-x-auto no-scrollbar">
                  {(['ALL', ...SLOTS] as const).map(pos => (
                    <button
                      key={pos}
                      onClick={() => { setFilterPos(pos); setDecision(null); setPanel(null); setNote(null); }}
                      aria-pressed={filterPos === pos}
                      className={`flex-1 sm:flex-none shrink-0 min-h-10 sm:min-h-8 px-2.5 rounded-lg border text-xs font-semibold whitespace-nowrap ${filterPos === pos ? 'bg-[var(--accent)] border-[var(--accent)] text-white' : 'border-[var(--border)] hover:bg-[var(--surface-2)]'}`}
                    >
                      {pos === 'ALL' ? 'All' : pos} <span className="font-normal">{pos === 'ALL' ? roster.length : roster.filter(p => p.sportData.position === pos).length}</span>
                    </button>
                  ))}
                </div>
              </div>
              {saveBar && <div className="px-3 pb-2.5">{saveBar}</div>}
              <div className="border-t border-[var(--border)]">
                <RosterList
                  rows={rows}
                  view={view}
                  season={season}
                  sort={sort}
                  onSort={setSort}
                  selectedId={target?.kind === 'player' && docked ? target.id : null}
                  selectedSpot={target?.kind === 'spot' && docked ? target.slot : null}
                  canEdit={!isReadOnly}
                  onOpen={openPlayer}
                  onSpot={r => { if (r.starter) openSpot(r.spot as BasketballPosition); else openPlayer(r.p.id); }}
                />
                {rows.length === 0 && <p className="text-center py-10 text-sm text-[var(--text-sec)]">No players match.</p>}
              </div>
            </section>
          )}

          {tab === 'lineup' && (
            <section aria-label="Lineup" className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-3 sm:p-4 space-y-4">
              {saveBar}
              <LineupBoard
                spots={SLOTS.map((slot, i) => ({
                  slot,
                  row: rowById.get(order.starters[i]),
                  behind: allRows.filter(r => !r.starter && r.p.sportData.position === slot).sort((a, b) => b.p.ratings.overall - a.p.ratings.overall),
                }))}
                bench={order.bench.map(id => rowById.get(id)).filter((r): r is RosterRow => !!r)}
                misfits={misfits}
                selected={target?.kind === 'spot' && docked ? target.slot : null}
                canEdit={!isReadOnly}
                onPick={openSpot}
                onOpen={openPlayer}
                onMove={(id, dir) => benchTo(moveOnBench(order, id, dir), id)}
                onDropSpot={start}
                onDropBench={(id, targetId) => {
                  const slot = order.starters.indexOf(id);
                  if (slot >= 0) start(targetId, slot); else benchTo(takeBenchSpot(order, id, targetId), id);
                }}
              />
            </section>
          )}

          {tab === 'injuries' && (
        injured.length === 0 ? (
          <div className="rounded-xl border bg-[var(--surface)] text-center py-12 text-[var(--text-sec)]" style={{ borderColor: 'var(--border)' }}>
            <div className="text-4xl mb-3">💪</div>
            <p>No players currently injured. Keep it up!</p>
          </div>
        ) : (
          <div className="rounded-xl border bg-[var(--surface)] overflow-hidden" style={{ borderColor: 'var(--border)' }}>
            <div className="px-4 py-2.5 border-b text-sm font-bold" style={{ borderColor: 'var(--border)' }}>Injury Report ({injured.length})</div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[520px] sticky-col">
                <thead>
                  <tr>
                    <PlainTh className="text-left pl-3">Player</PlainTh>
                    <PlainTh className="text-center">Pos</PlainTh>
                    <PlainTh className="text-center">OVR</PlainTh>
                    <PlainTh className="text-left">Injury</PlainTh>
                    <PlainTh className="text-left">Severity</PlainTh>
                    <PlainTh className="text-right">Days left</PlainTh>
                    <PlainTh className="text-center pr-3">Status</PlainTh>
                  </tr>
                </thead>
                <tbody>
                  {injured.map(({ p, st }) => (
                    <tr key={p.id} className="border-t hover:bg-[var(--surface-2)] transition-colors" style={{ borderColor: 'var(--border)' }}>
                      <td className="py-2.5 px-2 pl-3">
                        <button onClick={() => openPlayer(p.id)} className={`${NAME_CLS} text-left`}>
                          <ResponsiveName firstName={p.firstName} lastName={p.lastName} />
                        </button>
                      </td>
                      <td className="py-2.5 px-2 text-center text-xs font-bold" style={{ color: POS_COLORS[p.sportData.position] }}>{p.sportData.position}</td>
                      <td className="py-2.5 px-2 text-center"><OvrChip value={p.ratings.overall} /></td>
                      <td className="py-2.5 px-2 capitalize">{st.bodyPart}</td>
                      <td className="py-2.5 px-2 text-xs text-[var(--text-sec)] capitalize">{st.severity}</td>
                      <td className="py-2.5 px-2 text-right tabular-nums">{st.daysLeft == null ? 'Season' : `${st.daysLeft}d`}</td>
                      <td className="py-2.5 px-2 pr-3 text-center">
                        <span
                          className={`text-xs font-bold px-2 py-0.5 rounded ${st.gtd ? 'bg-amber-500/15 text-amber-600' : 'bg-red-500/15 text-red-600'}`}
                          title={st.gtd ? 'Game-time decision — can play through (elevated re-injury risk)' : 'Injured — unavailable'}
                        >
                          {st.gtd ? 'GTD' : 'OUT'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
          )}
        </div>
        {target && (
          <DetailsPanel docked={docked} open onClose={closePanel}>
            {target.kind === 'player' ? playerPanel(target.id) : spotPanel(target.slot)}
          </DetailsPanel>
        )}
      </div>

      <PlayerModal playerId={modalPlayerId} onClose={() => setModalPlayerId(null)} />
      <ExtendModal playerId={extendId} onClose={() => setExtendId(null)} />
      <ReleaseModal playerId={releaseId} onClose={() => setReleaseId(null)} />
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <main className="max-w-[1440px] mx-auto p-3 sm:p-5 md:p-6">{children}</main>;
}
