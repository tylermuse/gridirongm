'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useGameStore, computeAllLeagueTeams } from '@/lib/engine/store';
import { PlayerModal } from '@/components/game/PlayerModal';
import { GameShell } from '@/components/game/GameShell';
import { TradeArrivalNote } from '@/components/game/TradeArrivalNote';
import { QueuedDraftClassCard } from '@/components/game/QueuedDraftClassCard';
import { SpectatorBanner } from '@/components/game/SpectatorBanner';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { calculateSchemeFit } from '@/lib/engine/coaching';
import { materializeContractYears, deriveSubPosition } from '@/types';
import { fillSlots, atDepthPositions, depthPositions, lineupSubPosition, type AtDepthPosition } from '@/lib/engine/lineup';
import { depthCandidates, placeAtDepthPosition } from '@/lib/engine/depthChart';
import { backupRow, depthGroup, lineupSpots, orderToMoveBackup, orderToStart, spotLabels } from '@/lib/engine/depthMoves';
import { depthRoles, DEPTH_LABELS } from '@/lib/engine/depthRoles';
import { ChangePositionDialog } from '@/components/game/ChangePositionDialog';
import { Modal } from '@/components/ui/Modal';
import type { Player, Position, SubPosition, ContractYear } from '@/types';
import { POSITIONS, ROSTER_LIMITS, PRACTICE_SQUAD_LIMIT, SUB_POSITION_PIN_OPTIONS, isPracticeSquadEligible } from '@/types';
import { TeamQuickNav } from '@/components/game/TeamQuickNav';
import { PositionLink } from '@/components/ui/PositionLink';
import { LEAGUE_MINIMUM_SALARY, estimateSalary, capInflationFactor, computeExtensionAskingSalary } from '@/lib/engine/store';
import { tradeRequestBadge } from '@/lib/engine/tradeRequests';
import { sitOutBadge } from '@/lib/engine/sitOuts';
import { useArcs } from '@/components/game/ArcPills';
import { settleRosterTiers, describeRosterSettle } from '@/lib/engine/rosterTiers';
import { DetailsPanel } from '@/components/roster/DetailsPanel';
import { LineupBoard } from '@/components/roster/LineupBoard';
import { PlayerPanel, type PanelAction } from '@/components/roster/PlayerPanel';
import { RosterList, ROSTER_VIEWS, sortRows, type RosterRow, type RosterSort, type RosterView } from '@/components/roster/RosterList';
import { StarterPicker, type PickerOption } from '@/components/roster/StarterPicker';
import { useMediaQuery } from '@/components/roster/useMediaQuery';
import { contractSalaryLabel, cutCost, fullName, getGenericStat, getMoodReason, money, ratingColor } from '@/components/roster/format';

type DecisionKey = 'expiring' | 'hurt' | 'fillins' | 'mood';
type PanelTarget = { kind: 'player'; id: string } | { kind: 'spot'; spot: string };

export default function RosterPage() {
  const router = useRouter();
  const {
    players, teams, userTeamId, season, champions,
    releasePlayer, placeOnIR, activateFromIR,
    togglePlayingThroughInjury,
    setBaseFormation, setSubPositionOverride,
    reorderDepthChart, resetDepthChart, setDepthPosition, restructureContract, extendPlayer,
    createPlayer,
    autoSettleUserRoster, renameTeam,
    demoteToPracticeSquad, promoteFromPracticeSquad, cutFromPracticeSquad,
    phase, week, leagueSettings, resigningPlayers,
    schedule, playoffBracket,
  } = useGameStore();
  const godMode = leagueSettings?.godMode ?? false;
  const [showCreatePlayer, setShowCreatePlayer] = useState(false);
  const [newPlayer, setNewPlayer] = useState({ firstName: '', lastName: '', position: 'QB' as Position, age: 22, overall: 65, potential: 75 });

  const [filterPos, setFilterPos] = useState<Position | 'ALL'>('ALL');
  const [rosterView, setRosterView] = useState<RosterView>('overview');
  const [rosterSort, setRosterSort] = useState<RosterSort>(null);
  const [search, setSearch] = useState('');
  const [decision, setDecision] = useState<DecisionKey | null>(null);
  // The side panel: one player, or who starts at one spot.
  const [panel, setPanel] = useState<PanelTarget | null>(null);
  const [panelNote, setPanelNote] = useState<{ text: string; bad: boolean; n: number } | null>(null);
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [cutAsked, setCutAsked] = useState(false);
  const [resetAsked, setResetAsked] = useState(false);
  const docked = useMediaQuery('(min-width: 1200px)');
  const [viewMode, setViewMode] = useState<'roster' | 'depth' | 'injuries' | 'practice'>('roster');
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null);
  const [restructurePlayer, setRestructurePlayer] = useState<string | null>(null);
  const [restructureAmount, setRestructureAmount] = useState(1);
  const [restructureVoidYears, setRestructureVoidYears] = useState(0);
  const [extendPlayerId, setExtendPlayer] = useState<string | null>(null);
  const [extendSalary, setExtendSalary] = useState(10);
  const [extendYears, setExtendYears] = useState(3);
  // milkytoad 5/15: surface the reason when extendPlayer rejects so the
  // user doesn't see a no-op button on the 4th extension attempt.
  const [extendError, setExtendError] = useState<string | null>(null);
  const [viewingTeamId, setViewingTeamId] = useState<string | null>(null);

  // Team relocation MVP (kodak6lack / bitter__pill): offseason-gated modal to
  // rename/relocate the user's team — city, name, abbreviation, colors.
  const [showRelocate, setShowRelocate] = useState(false);
  const [relocateForm, setRelocateForm] = useState({ city: '', name: '', abbreviation: '', primaryColor: '#1e3a8a', secondaryColor: '#f59e0b' });
  const [relocateError, setRelocateError] = useState<string | null>(null);

  // Sort state for the Practice Squad view. Separate from the main roster
  // sort so navigating between tabs keeps each view's sort intact.
  type PsSortKey = 'name' | 'pos' | 'ovr' | 'age' | 'yrs' | 'salary';
  const [psSortKey, setPsSortKey] = useState<PsSortKey>('ovr');
  const [psSortDir, setPsSortDir] = useState<'asc' | 'desc'>('desc');
  // Practice-squad cut is a two-tap in-page confirm (Cut, then Confirm). window.confirm() is
  // suppressed in some mobile in-app browsers (it returns false without ever
  // showing), which made Cut a dead button there.
  const [psCutArmedId, setPsCutArmedId] = useState<string | null>(null);
  const [psMessage, setPsMessage] = useState<string | null>(null);
  // A refused Promote / Demote answers under the button that was pressed. `n`
  // counts the tries so pressing again replays the nudge instead of doing nothing.
  const [psRefused, setPsRefused] = useState<{ id: string; text: string; n: number } | null>(null);
  const reportPsMove = (p: Player, err: string, done: string) => {
    setPsCutArmedId(null);
    setPsRefused(prev => (err ? { id: p.id, text: err, n: prev?.id === p.id ? prev.n + 1 : 1 } : null));
    setPsMessage(err ? null : `${p.firstName} ${p.lastName} ${done}`);
  };
  useEffect(() => {
    if (!psCutArmedId) return;
    const t = setTimeout(() => setPsCutArmedId(null), 5000);
    return () => clearTimeout(t);
  }, [psCutArmedId]);
  const handlePsSort = (key: PsSortKey) => {
    if (psSortKey === key) {
      setPsSortDir(d => d === 'asc' ? 'desc' : 'asc');
    } else {
      setPsSortKey(key);
      // Numeric columns default to desc (show best first); text defaults to asc.
      setPsSortDir(key === 'name' || key === 'pos' ? 'asc' : 'desc');
    }
  };

  // Team relocation is only offered during true offseason personnel phases
  // (matches renameTeam's gating in the store). Hidden in regular/playoffs/preseason.
  const canRelocate = (['resigning', 'draft', 'freeAgency', 'offseason'] as string[]).includes(phase);

  // Current season champion team (for ring indicators)
  const currentChamp = champions?.find(c => c.season === season);
  const champTeamId = currentChamp?.teamId ?? null;

  // Whether trades are currently allowed
  const tradeDeadlineWeek = leagueSettings?.tradeDeadlineWeek ?? 12;
  const isTradeOpen = phase !== 'playoffs' && !(phase === 'regular' && week > tradeDeadlineWeek + 1);

  // Drag state for depth chart
  const [dragPosition, setDragPosition] = useState<Position | null>(null);
  const [dragSubPos, setDragSubPos] = useState<SubPosition | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  // Depth chart: the position whose "+ Add Player" picker is open, and the
  // player whose Change Position dialog is open.
  const [addToPos, setAddToPos] = useState<Position | null>(null);
  const [changePositionId, setChangePositionId] = useState<string | null>(null);

  const isSpectator = useGameStore(s => s.isSpectator ?? false);
  const activeTeamId = viewingTeamId ?? userTeamId;
  // In spectator mode there is no "own team" — every team renders read-only,
  // which uses the existing isViewingOwnTeam gates to hide all action UI.
  const isViewingOwnTeam = !isSpectator && activeTeamId === userTeamId;
  const userTeam = teams.find(t => t.id === userTeamId);
  const viewingTeam = teams.find(t => t.id === activeTeamId);
  const { arcsFor } = useArcs();
  // During re-signing phase, hide players pending re-signing (expiring contracts not yet re-signed)
  // so the user can evaluate the roster without them
  const pendingResignIds = phase === 'resigning' && isViewingOwnTeam
    ? new Set((resigningPlayers ?? []).map(r => r.playerId))
    : new Set<string>();
  // `roster` is the active 53 — PS players are explicitly excluded so they
  // don't leak into depth charts, composition counts, or cap calculations.
  const activePsIds = new Set(viewingTeam?.practiceSquad ?? []);
  const roster = players
    .filter(p => p.teamId === activeTeamId && !p.retired && !pendingResignIds.has(p.id) && !activePsIds.has(p.id));
  // Players on injured reserve stay in the list (tagged IR) but hold no
  // active-roster slot, so the 53-man count and position counts skip them.
  const activeCount = roster.filter(p => !p.onIR).length;

  // Where each player lines up. The depth chart may have him at another
  // position than his listed one; `depthRoster` is the roster as it lines up,
  // each such player carrying that position and his rating there.
  // Injured reserve is off the chart, as it is in every game engine.
  const depthPosOf = depthPositions(viewingTeam?.depthChart, roster);
  const depthRoster: AtDepthPosition<Player>[] = atDepthPositions(viewingTeam, roster.filter(p => !p.onIR));
  const playsAt = (player: Player): Position => depthPosOf.get(player.id) ?? player.position;

  // All-Pro stars: show AFTER the regular season ends through the entire offseason.
  // Compute live from current stats (they persist until startNewSeason clears them).
  // Disappear when the new regular season starts (clean slate).
  const allProPlayerIds = new Set<string>();
  const offseasonPhases = ['playoffs', 'resigning', 'draft', 'freeAgency'];
  if (offseasonPhases.includes(phase)) {
    const currentAllLeague = computeAllLeagueTeams(useGameStore.getState() as never);
    for (const entry of currentAllLeague.first) allProPlayerIds.add(entry.playerId);
    for (const entry of currentAllLeague.second) allProPlayerIds.add(entry.playerId);
  }

  // Include both active-injured players AND anyone parked on IR (who lives
  // on team.injuredReserve, outside the active `roster` array now). The
  // injuries view surfaces both so the user can manage activations.
  const irPlayers: Player[] = (viewingTeam?.injuredReserve ?? [])
    .map(id => players.find(p => p.id === id))
    .filter((p): p is Player => !!p);
  const injuredPlayers = [
    ...roster.filter(p => p.injury && p.injury.weeksLeft > 0),
    ...irPlayers.filter(p => !roster.includes(p)),
  ];
  const capSpace = viewingTeam ? Math.round((viewingTeam.salaryCap - viewingTeam.totalPayroll) * 10) / 10 : 0;
  const deadCapTotal = (userTeam?.deadCap ?? []).filter(dc => !dc.isCoaching).reduce((sum, dc) => sum + dc.amount, 0);

  // Depth chart helpers
  function getDepthGroup(position: Position): AtDepthPosition<Player>[] {
    // Everyone lined up here, whatever his listed position; `ratings.overall`
    // on these is the rating at this position. A saved order is the user's
    // explicit choice and is never re-sorted.
    return depthGroup(viewingTeam?.depthChart, depthRoster, position);
  }

  // Starter or backup, and which lineup spot (LDE, WR2, …), for the Role column,
  // the expiring-starter warnings and the depth-chart tiles alike.
  const roleById = depthRoles(getDepthGroup, viewingTeam?.baseFormation);

  // ─── Depth-chart sub-position grouping (§1.2 — bryangrove 5/29) ──────────
  // OL/DL/LB/S carry a meaningful detailed breakdown; the depth chart splits
  // each into sub-position sub-rows (OT/OG/C, EDGE/DT, OLB/MLB, FS/SS) rather
  // than one flat broad-position pool. `subPos === null` means a whole-position
  // row (QB/RB/WR/TE/CB/K/P) that reorders against the full depthChart array;
  // a non-null subPos reorders only within that sub-position's slots.
  const SUB_POSITIONS_BY_POS: Partial<Record<Position, SubPosition[]>> = {
    OL: ['OT', 'OG', 'C'],
    DL: ['EDGE', 'DT'],
    LB: ['OLB', 'MLB'],
    S: ['FS', 'SS'],
  };
  const SUB_POS_LABELS: Record<string, string> = {
    OT: 'Tackles', OG: 'Guards', C: 'Centers',
    EDGE: 'Edge', DT: 'Interior DL',
    OLB: 'Outside LB', MLB: 'Inside LB',
    FS: 'Free Safety', SS: 'Strong Safety',
  };
  const effectiveSubPos = (p: Player): SubPosition => p.subPosition ?? deriveSubPosition(p);

  function handleDragStart(position: Position, index: number, subPos: SubPosition | null = null) {
    setDragPosition(position);
    setDragSubPos(subPos);
    setDragIndex(index);
  }
  function handleDragOver(e: React.DragEvent, index: number) {
    e.preventDefault();
    setDragOverIndex(index);
  }
  function handleDragEnd() {
    if (dragPosition !== null && dragIndex !== null && dragOverIndex !== null && dragIndex !== dragOverIndex) {
      if (dragSubPos) {
        const subIds = getDepthGroup(dragPosition)
          .filter(p => effectiveSubPos(p) === dragSubPos)
          .map(p => p.id);
        applySubReorder(dragPosition, subIds, dragIndex, dragOverIndex);
      } else {
        const ids = getDepthGroup(dragPosition).map(p => p.id);
        const [movedId] = ids.splice(dragIndex, 1);
        ids.splice(dragOverIndex, 0, movedId);
        reorderDepthChart(dragPosition, ids);
      }
    }
    setDragPosition(null);
    setDragSubPos(null);
    setDragIndex(null);
    setDragOverIndex(null);
  }

  function handleMovePlayer(position: Position, fromIdx: number, toIdx: number) {
    const group = getDepthGroup(position);
    if (toIdx < 0 || toIdx >= group.length) return;
    const ids = group.map(p => p.id);
    const [movedId] = ids.splice(fromIdx, 1);
    ids.splice(toIdx, 0, movedId);
    reorderDepthChart(position, ids);
  }

  // Reorder within a sub-position sub-row. Permutes only the depth slots
  // currently occupied by that sub-position's members and leaves everyone else
  // in place, so the flat depthChart[pos] array the sim reads stays valid.
  function applySubReorder(position: Position, subIds: string[], fromSubIdx: number, toSubIdx: number) {
    if (toSubIdx < 0 || toSubIdx >= subIds.length || fromSubIdx === toSubIdx) return;
    const reorderedSub = [...subIds];
    const [moved] = reorderedSub.splice(fromSubIdx, 1);
    reorderedSub.splice(toSubIdx, 0, moved);
    const subSet = new Set(subIds);
    let k = 0;
    const newFlat = getDepthGroup(position).map(p => p.id).map(id => (subSet.has(id) ? reorderedSub[k++] : id));
    reorderDepthChart(position, newFlat);
  }

  const positionGroups: Array<{ label: string; positions: Position[] }> = [
    { label: 'Offense', positions: ['QB', 'RB', 'WR', 'TE', 'OL'] },
    { label: 'Defense', positions: ['DL', 'LB', 'CB', 'S'] },
    { label: 'Special Teams', positions: ['K', 'P'] },
  ];

  // One depth-chart player tile. `subPos === null` → whole-position row (reorders
  // against the full depthChart array); a non-null subPos → sub-position sub-row
  // (reorders only within that sub-position's slots). `rowPlayers`/`idx` are the
  // row-local ordering used for drag + ▲▼.
  const renderDepthTile = (pos: Position, subPos: SubPosition | null, rowPlayers: Player[], player: AtDepthPosition<Player>, idx: number, label?: string) => {
    const rowLen = rowPlayers.length;
    const isAllPro = allProPlayerIds.has(player.id);
    const isDragging = dragPosition === pos && dragSubPos === subPos && dragIndex === idx;
    const isDragOver = dragPosition === pos && dragSubPos === subPos && dragOverIndex === idx;
    const canPlayThrough = isViewingOwnTeam && player.injury && player.injury.weeksLeft > 0 && player.injury.weeksLeft <= 3 && !player.onIR;
    const playingThrough = !!player.playingThroughInjury;
    const ptPenalty = player.injury && playingThrough ? (player.injury.weeksLeft >= 3 ? 20 : player.injury.weeksLeft === 2 ? 12 : 5) : 0;
    const move = (from: number, to: number) => {
      if (subPos) applySubReorder(pos, rowPlayers.map(p => p.id), from, to);
      else handleMovePlayer(pos, from, to);
    };
    const slotLabel = label ?? (pos === 'OL' && player.olSlot ? player.olSlot : (DEPTH_LABELS[idx] ?? `${idx + 1}th`));
    return (
      <div
        key={player.id}
        draggable
        onDragStart={() => handleDragStart(pos, idx, subPos)}
        onDragOver={(e) => handleDragOver(e, idx)}
        onDragEnd={handleDragEnd}
        className={`bg-[var(--surface-2)] rounded-lg p-2 cursor-grab active:cursor-grabbing transition-all ${
          isDragging ? 'opacity-40 scale-95' : ''
        } ${isDragOver ? 'ring-2 ring-blue-500 ring-offset-1 ring-offset-[var(--bg)]' : ''} ${
          playingThrough ? 'ring-2 ring-amber-400 ring-offset-1 ring-offset-[var(--bg)]' : ''
        }`}
      >
        <div className="flex items-center justify-between mb-0.5">
          <div className="flex items-center gap-1">
            <span className="text-[10px] text-[var(--text-sec)]">{slotLabel}</span>
            {isViewingOwnTeam && rowLen > 1 && (
              <div className="flex gap-0.5">
                <button
                  onClick={(e) => { e.stopPropagation(); move(idx, idx - 1); }}
                  disabled={idx === 0}
                  className="w-4 h-4 flex items-center justify-center rounded text-[8px] bg-[var(--surface)] text-[var(--text-sec)] hover:text-[var(--text)] disabled:opacity-20 border border-[var(--border)]"
                  title="Move up"
                >
                  ▲
                </button>
                <button
                  onClick={(e) => { e.stopPropagation(); move(idx, idx + 1); }}
                  disabled={idx >= rowLen - 1}
                  className="w-4 h-4 flex items-center justify-center rounded text-[8px] bg-[var(--surface)] text-[var(--text-sec)] hover:text-[var(--text)] disabled:opacity-20 border border-[var(--border)]"
                  title="Move down"
                >
                  ▼
                </button>
              </div>
            )}
            {canPlayThrough && (() => {
              const w = player.injury!.weeksLeft;
              const penalty = w >= 3 ? 20 : w === 2 ? 12 : 5;
              const reinjPct = w >= 3 ? 25 : w === 2 ? 15 : 8;
              return (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    if (playingThrough) {
                      togglePlayingThroughInjury(player.id);
                      return;
                    }
                    const ok = window.confirm(
                      `Start ${player.firstName} ${player.lastName} at ${w} week${w === 1 ? '' : 's'} remaining?\n\n` +
                      `• Plays at ~${Math.max(30, player.ratings.overall - penalty)} OVR (-${penalty})\n` +
                      `• ${reinjPct}% chance of re-injury per game (worse & longer)`
                    );
                    if (ok) togglePlayingThroughInjury(player.id);
                  }}
                  className={`w-4 h-4 flex items-center justify-center rounded text-[9px] border ${
                    playingThrough
                      ? 'bg-amber-100 text-amber-800 border-amber-400'
                      : 'bg-[var(--surface)] text-[var(--text-sec)] hover:text-amber-700 hover:border-amber-400 border-[var(--border)]'
                  }`}
                  title={playingThrough ? 'Disable play through' : `Play through injury (-${penalty} OVR, ${reinjPct}% re-injury risk)`}
                >
                  ✚
                </button>
              );
            })()}
          </div>
          <span className={`text-xs font-bold ${ratingColor(player.ratings.overall)}`}>
            {playingThrough ? (
              <>
                {Math.max(30, player.ratings.overall - ptPenalty)}
                <span className="ml-0.5 text-[9px] text-red-600">(-{ptPenalty})</span>
              </>
            ) : (
              player.ratings.overall
            )}
          </span>
        </div>
        <button
          onClick={(e) => { e.stopPropagation(); openPlayer(player.id); }}
          className="text-xs font-semibold sm:truncate block hover:text-blue-600 transition-colors text-left"
        >
          {isAllPro && <span className="text-amber-600 mr-0.5">★</span>}
          {player.firstName[0]}. {player.lastName}
        </button>
        <div className="text-[10px] text-[var(--text-sec)] mt-0.5 sm:truncate">
          {getGenericStat(player)}
        </div>
        {player.injury && (
          <div className="text-[10px] text-red-600">
            {player.injury.type} ({player.injury.weeksLeft}w)
            {playingThrough && <span className="ml-1 text-amber-700 font-bold">· ⚠</span>}
          </div>
        )}
        {player.onIR && <div className="text-[10px] text-amber-600">IR</div>}
        {player.listedPosition && (
          <div className="flex items-center justify-between gap-1 mt-0.5">
            <span
              className="text-[10px] font-semibold text-purple-700 dark:text-purple-300"
              title={`Listed at ${player.listedPosition} (${player.listedOverall} OVR). The rating shown is his rating at ${pos}.`}
            >
              Listed {player.listedPosition} {player.listedOverall}
            </span>
            {isViewingOwnTeam && (
              <button
                onClick={(e) => { e.stopPropagation(); setDepthPosition(player.id, player.listedPosition!); }}
                className="text-[9px] font-bold uppercase px-1 py-0.5 rounded border border-[var(--border)] text-[var(--text-sec)] hover:text-[var(--text)] hover:border-blue-500"
                title={`Send him back to ${player.listedPosition}`}
              >
                ↩ {player.listedPosition}
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  // One depth-chart row: its starters (each labelled with the lineup spot he
  // fills), a divider, then the backups in order. Display only: tiles keep
  // their row-local index, so drag and ▲▼ reorder exactly as before.
  const renderDepthRow = (pos: Position, subPos: SubPosition | null, rowPlayers: Player[]) => {
    const indexed = rowPlayers.map((player, idx) => ({ player, idx }));
    const starters = indexed.filter(e => roleById.get(e.player.id)?.starter);
    const backups = indexed.filter(e => !roleById.get(e.player.id)?.starter);
    const grid = 'grid grid-cols-2 sm:grid-cols-4 gap-1.5 sm:gap-2';
    const caption = 'text-[9px] font-bold uppercase tracking-wider text-[var(--text-sec)]';
    return (
      <div className="flex-1 min-w-0 space-y-1">
        {starters.length > 0 && (
          <>
            <div className={caption}>{starters.length === 1 ? 'Starter' : 'Starters'}</div>
            <div className={grid}>
              {starters.map(e => renderDepthTile(pos, subPos, rowPlayers, e.player, e.idx, roleById.get(e.player.id)?.slot ?? undefined))}
            </div>
          </>
        )}
        {backups.length > 0 && (
          <>
            <div className="flex items-center gap-2 pt-0.5">
              <span className={caption}>Backups</span>
              <span className="flex-1 border-t border-dashed border-[var(--border)]" />
            </div>
            <div className={grid}>
              {backups.map((e, b) => renderDepthTile(pos, subPos, rowPlayers, e.player, e.idx, DEPTH_LABELS[b + 1] ?? `${b + 2}th`))}
            </div>
          </>
        )}
      </div>
    );
  };

  // "Reset" button for a depth-chart position group (bryangrove 6/11). Restores
  // the default order — OL by slot, everyone else by OVR — undoing any manual
  // drag-drop reordering. Own-team only; reversible by dragging again, so no
  // confirm dialog. Backed by the resetDepthChart store action.
  const ResetButton = ({ pos }: { pos: Position }) => {
    if (!isViewingOwnTeam) return null;
    return (
      <div className="flex sm:flex-wrap items-center gap-1 shrink-0">
        <button
          onClick={() => setAddToPos(pos)}
          className="text-[9px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded border border-[var(--border)] text-blue-600 hover:border-blue-500 transition-colors shrink-0"
          title={`Line up any player on your roster at ${pos}`}
        >
          + Add Player
        </button>
        <button
          onClick={() => resetDepthChart(pos)}
          className="text-[9px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded border border-[var(--border)] text-[var(--text-sec)] hover:text-[var(--text)] hover:border-blue-500 transition-colors shrink-0"
          title={`Reset ${pos} depth chart to default order (${pos === 'OL' ? 'by line slot' : 'by rating'}), sending anyone borrowed from another position back`}
        >
          ↺ Reset
        </button>
      </div>
    );
  };

  // ─── The list ────────────────────────────────────────────────────────────
  const spots = lineupSpots(viewingTeam?.baseFormation);
  const spotsAt = (pos: Position) => spots.filter(s => s.pos === pos);
  const spotOf = new Map<string, string>();
  const depthRank = new Map<string, number>();
  for (const pos of POSITIONS) {
    const group = getDepthGroup(pos);
    spotLabels(group, spotsAt(pos)).forEach((label, id) => spotOf.set(id, label));
    group.forEach((p, i) => {
      const starts = spots.findIndex(s => s.label === spotOf.get(p.id));
      depthRank.set(p.id, starts >= 0 ? starts : 100 + i);
    });
  }
  const isStarter = (p: Player) => roleById.get(p.id)?.starter ?? false;
  const toRow = (p: Player): RosterRow => {
    const request = tradeRequestBadge(p, season);
    const sit = phase === 'regular' ? sitOutBadge(p, season, week) : null;
    return {
      p,
      spot: p.onIR ? 'IR' : activePsIds.has(p.id) ? 'PS' : spotOf.get(p.id) ?? p.position,
      starter: isStarter(p),
      fit: userTeam ? calculateSchemeFit(p, userTeam) : 'neutral',
      arcs: arcsFor(p),
      allPro: allProPlayerIds.has(p.id),
      tags: [
        ...(sit ? [{ label: sit.label, title: sit.title }] : []),
        ...(request ? [{ label: request.label, title: p.tradeRequest?.reason ?? '' }] : []),
      ],
    };
  };

  const countAt = (pos: Position) => roster.filter(p => p.position === pos && !p.onIR).length;
  const isHurt = (p: Player) => !!p.injury && p.injury.weeksLeft > 0 && !p.playingThroughInjury && !p.onIR;
  // A starter whose sub-position is not the one his spot calls for: a tackle at guard because there is no second guard.
  const isFillIn = (p: Player) => {
    const want = spots.find(s => s.label === spotOf.get(p.id))?.subPos;
    const lined = depthRoster.find(d => d.id === p.id);
    return !!want && !!lined && ['OL', 'DL', 'LB', 'S'].includes(lined.position) && lineupSubPosition(lined) !== want;
  };
  const decisionTest: Record<DecisionKey, (p: Player) => boolean> = {
    expiring: p => isStarter(p) && p.contract.yearsLeft <= 1,
    hurt: p => isStarter(p) && isHurt(p),
    fillins: p => isStarter(p) && isFillIn(p),
    mood: p => (p.mood ?? 70) < 60 || !!tradeRequestBadge(p, season),
  };
  const decisionText: { key: DecisionKey; view: RosterView; one: string; many: string }[] = [
    { key: 'expiring', view: 'contracts', one: 'starter in the last year of his deal', many: 'starters in the last year of their deal' },
    { key: 'hurt', view: 'overview', one: 'starter hurt', many: 'starters hurt' },
    { key: 'fillins', view: 'overview', one: 'starter filling in at another spot', many: 'starters filling in at another spot' },
    { key: 'mood', view: 'overview', one: 'unhappy player', many: 'unhappy players' },
  ];
  const decisions = isViewingOwnTeam
    ? decisionText.map(d => ({ ...d, n: roster.filter(decisionTest[d.key]).length })).filter(d => d.n > 0)
    : [];
  const activeDecision = decisions.some(d => d.key === decision) ? decision : null;

  const needle = search.trim().toLowerCase();
  const rows = sortRows(
    roster
      .filter(p => (filterPos === 'ALL' || p.position === filterPos)
        && (!activeDecision || decisionTest[activeDecision](p))
        && (!needle || fullName(p).toLowerCase().includes(needle)))
      .sort((a, b) => POSITIONS.indexOf(a.position) - POSITIONS.indexOf(b.position)
        || (depthRank.get(a.id) ?? 999) - (depthRank.get(b.id) ?? 999)
        || b.ratings.overall - a.ratings.overall)
      .map(toRow),
    rosterView, filterPos, rosterSort,
  );
  const groupNote = (pos: Position) => {
    const n = countAt(pos), { min, max } = ROSTER_LIMITS[pos];
    return `${n}${n > max ? `, ${n - max} over the usual ${max}` : n < min ? `, ${min - n} short of the usual ${min}` : ''}`;
  };

  // ─── Changing the lineup ─────────────────────────────────────────────────
  const say = (text: string, bad = false) => setPanelNote(prev => ({ text, bad, n: (prev?.n ?? 0) + 1 }));
  /** The position's depth order as the store has it now, for the second half of a two-step move. */
  const freshGroup = (pos: Position) => {
    const s = useGameStore.getState();
    const team = s.teams.find(t => t.id === s.userTeamId);
    const ps = new Set(team?.practiceSquad ?? []);
    const mine = s.players.filter(p => p.teamId === s.userTeamId && !p.retired && !p.onIR && !ps.has(p.id));
    return depthGroup(team?.depthChart, atDepthPositions(team, mine), pos);
  };
  // `group` is passed for the second half of a two-step move, where "who he replaced" would describe the halfway state.
  const startAt = (p: Player, spot: string, group?: AtDepthPosition<Player>[]): boolean => {
    const slot = spots.find(s => s.label === spot)!;
    const from = group ?? getDepthGroup(slot.pos);
    const order = orderToStart(from, spotsAt(slot.pos), p.id, spot);
    if (!order) return false;
    const before = group ? undefined : from.find(x => spotOf.get(x.id) === spot);
    reorderDepthChart(slot.pos, order);
    const after = spotLabels(order.map(id => from.find(x => x.id === id)!), spotsAt(slot.pos));
    say(`${fullName(p)} starts at ${spot}.${before && before.id !== p.id ? ` ${fullName(before)} is now ${after.get(before.id)}.` : ''}`);
    return true;
  };
  const optionDetail = (p: AtDepthPosition<Player>) => [
    `Listed ${p.listedPosition ? `${p.listedPosition} ${p.listedOverall}` : lineupSubPosition(p)}`,
    isStarter(p) ? `starts at ${spotOf.get(p.id)}` : `backup (${spotOf.get(p.id)})`,
    ...(isHurt(p) ? [`hurt, ${p.injury!.weeksLeft}w`] : []),
  ].join(', ');

  const pickerFor = (spot: string) => {
    const slot = spots.find(s => s.label === spot)!;
    const group = getDepthGroup(slot.pos);
    const slots = spotsAt(slot.pos);
    const byRating = [...group].sort((a, b) => b.ratings.overall - a.ratings.overall);
    const fits = byRating.filter(p => orderToStart(group, slots, p.id, spot));
    const options: PickerOption[] = fits.map(p => ({
      player: p, rating: p.ratings.overall, detail: optionDetail(p), current: spotOf.get(p.id) === spot,
      action: isStarter(p) ? 'Swap' : 'Start', onPick: () => { startAt(p, spot); },
    }));
    // The formation fills this spot by sub-position, so anyone listed at another one has to be re-listed first.
    const sub = slot.subPos;
    const switches: PickerOption[] = !sub ? [] : byRating
      .filter(p => !fits.includes(p) && !p.listedPosition && SUB_POSITION_PIN_OPTIONS[p.position]?.includes(sub))
      .map(p => ({
        player: p, rating: p.ratings.overall, detail: optionDetail(p), action: `Switch to ${sub}`,
        onPick: () => {
          setSubPositionOverride(p.id, sub);
          if (!startAt(p, spot, freshGroup(slot.pos))) say(`${fullName(p)} is now listed at ${sub}. Pick him again to start him.`);
        },
      }));
    const borrow = (): PickerOption[] => {
      const mine = roster.filter(p => !p.onIR);
      return depthCandidates(viewingTeam?.depthChart, mine, slot.pos).filter(c => {
        if (!viewingTeam) return false;
        const chart = placeAtDepthPosition(viewingTeam.depthChart, c.player, slot.pos, mine);
        const then = depthGroup(chart, atDepthPositions({ ...viewingTeam, depthChart: chart }, mine), slot.pos);
        return orderToStart(then, slots, c.player.id, spot) !== null;
      }).slice(0, 12).map(c => ({
        player: c.player, rating: c.rating, action: 'Start',
        detail: `Listed ${c.player.position} ${c.player.ratings.overall}${isStarter(c.player) ? `, starts at ${spotOf.get(c.player.id)}` : ''}${isHurt(c.player) ? `, hurt, ${c.player.injury!.weeksLeft}w` : ''}`,
        onPick: () => {
          if (!setDepthPosition(c.player.id, slot.pos) || !startAt(c.player, spot, freshGroup(slot.pos))) say(`${fullName(c.player)} can't start at ${spot}.`, true);
        },
      }));
    };
    return { slot, options, switches, borrow, switchHelp: `The game fills ${spot} with players listed at ${sub}. Switching one re-lists him, and your other ${slot.pos} may be re-sorted around him. To undo it, press "Auto" on his full profile.` };
  };

  // ─── One player ──────────────────────────────────────────────────────────
  const openPlayer = (id: string) => { setPanel({ kind: 'player', id }); setPanelNote(null); };
  const openSpot = (spot: string) => { setPanel({ kind: 'spot', spot }); setPanelNote(null); };
  const closePanel = useCallback(() => { setPanel(null); setPanelNote(null); }, []);
  const switchView = (mode: typeof viewMode) => { setViewMode(mode); closePanel(); setPicking(false); setPicked(new Set()); setCutAsked(false); setResetAsked(false); };
  const switchTeam = (id: string) => { setViewingTeamId(id === userTeamId ? null : id); closePanel(); setPicking(false); setPicked(new Set()); setDecision(null); };

  const openRestructure = (p: Player) => {
    const base = p.contract.contractYears ? p.contract.contractYears[0].baseSalary : p.contract.salary;
    setRestructureAmount(Math.min(Math.floor(base / 2), Math.max(1, Math.floor(base - LEAGUE_MINIMUM_SALARY))));
    setRestructureVoidYears(0);
    setRestructurePlayer(p.id);
  };
  const openExtend = (p: Player) => {
    setExtendError(null);
    setExtendPlayer(p.id);
    setExtendSalary(userTeam
      ? computeExtensionAskingSalary(p, userTeam, capInflationFactor(userTeam.salaryCap), season).salary
      : Math.round(estimateSalary(p.ratings.overall, p.position, p.age, p.potential, 1, p.subPosition) * 10) / 10);
    setExtendYears(Math.min(5, Math.max(2, p.age >= 30 ? 2 : 4)));
  };

  const psRows = (viewingTeam?.practiceSquad ?? []).map(id => players.find(p => p.id === id)).filter((p): p is Player => !!p);
  // Previous / Next walks whatever list is on screen.
  const listed: Player[] = viewMode === 'practice' ? psRows : viewMode === 'injuries' ? injuredPlayers : rows.map(r => r.p);
  // Beside the list there is always someone to show; as a sheet it opens only when asked.
  const target: PanelTarget | null = (() => {
    const exists = panel && (panel.kind === 'spot'
      ? spots.some(s => s.label === panel.spot)
      : [...roster, ...psRows, ...injuredPlayers].some(p => p.id === panel.id));
    if (exists) return panel;
    if (!docked) return null;
    if (viewMode === 'depth') return { kind: 'spot', spot: 'QB' };
    return listed[0] ? { kind: 'player', id: listed[0].id } : null;
  })();

  const playerPanel = (id: string) => {
    const p = players.find(x => x.id === id);
    if (!p) return null;
    const onPs = activePsIds.has(p.id);
    const onChart = !onPs && !p.onIR;
    const pos = playsAt(p);
    const group = onChart ? getDepthGroup(pos) : [];
    const slots = spotsAt(pos);
    const row = backupRow(group, slots, p.id);
    const move = (dir: -1 | 1) => {
      const order = orderToMoveBackup(group, slots, p.id, dir);
      if (!order) return undefined;
      return () => {
        reorderDepthChart(pos, order);
        say(`${fullName(p)} is now ${spotLabels(order.map(x => group.find(g => g.id === x)!), slots).get(p.id)}.`);
      };
    };
    const at = listed.findIndex(x => x.id === p.id);
    const step = (d: 1 | -1) => listed.length > 1 ? () => openPlayer(listed[(Math.max(at, 0) + d + listed.length) % listed.length].id) : undefined;
    const canDeal = isViewingOwnTeam && onChart && p.lastRestructuredSeason !== season;
    const canExtend = canDeal && p.contract.yearsLeft >= 1 && !p.holdout;
    const canRestructure = canDeal && p.contract.yearsLeft >= 2;
    const cost = cutCost(p);

    const actions: PanelAction[] = [];
    let primary: PanelAction | undefined;
    if (isViewingOwnTeam && onPs) {
      primary = { label: 'Promote', hint: 'Move him to the active roster', onClick: () => {
        const err = promoteFromPracticeSquad(p.id);
        say(err || `${fullName(p)} was promoted to the active roster.`, !!err);
      } };
    } else if (isViewingOwnTeam) {
      if (canExtend) primary = { label: 'Extend Contract', hint: 'Lock in a new long-term deal', onClick: () => openExtend(p) };
      if (canRestructure) actions.push({ label: 'Restructure Contract', hint: 'Convert salary to signing bonus', onClick: () => openRestructure(p) });
      if (isTradeOpen) actions.push({ label: 'Add to Trade Block', hint: 'Solicit offers from other teams', onClick: () => router.push(`/trades?block=${p.id}`) });
      actions.push({ label: 'Change Position', hint: 'Re-rated for the new position', onClick: () => setChangePositionId(p.id) });
      if (onChart && psRows.length < PRACTICE_SQUAD_LIMIT && isPracticeSquadEligible(p, psRows).eligible) {
        actions.push({ label: 'Demote to Practice Squad', hint: 'Frees an active-53 slot, league-minimum contract', onClick: () => {
          const err = demoteToPracticeSquad(p.id);
          say(err || `${fullName(p)} was moved to the practice squad.`, !!err);
        } });
      }
      if (onChart && pos !== p.position) actions.push({ label: `Send back to ${p.position}`, hint: `He is lined up at ${pos}`, onClick: () => { setDepthPosition(p.id, p.position); say(`${fullName(p)} is back at ${p.position}.`); } });
      if (!p.onIR && (p.injury?.weeksLeft ?? 0) >= 4) actions.push({ label: 'Place on IR', hint: 'Frees his roster spot', onClick: () => { placeOnIR(p.id); say(`${fullName(p)} is on injured reserve.`); } });
      if (p.onIR && (p.injury?.weeksLeft ?? 0) <= 2) actions.push({ label: 'Activate', hint: 'Bring him back from injured reserve', onClick: () => activateFromIR(p.id) });
    }
    const next = listed[at + 1] ?? listed[at - 1];
    return (
      <PlayerPanel
        key={p.id}
        row={toRow(p)}
        onPracticeSquad={onPs}
        where={onPs ? 'Practice squad' : p.onIR ? 'Injured reserve' : isStarter(p) ? `Starts at ${spotOf.get(p.id)}` : `Backup (${spotOf.get(p.id)})`}
        moodReason={getMoodReason(p, viewingTeam, roleById.get(p.id)?.rank ?? 999)}
        place={at >= 0 ? `${at + 1} of ${listed.length} in this list` : ''}
        spots={isViewingOwnTeam && onChart && !(slots.length === 1 && isStarter(p))
          ? slots.filter(s => orderToStart(group, slots, p.id, s.label)).map(s => ({
            label: s.label, on: spotOf.get(p.id) === s.label,
            onClick: () => { if (spotOf.get(p.id) !== s.label) startAt(p, s.label); },
          }))
          : []}
        backup={isViewingOwnTeam && row.length > 1 ? { up: move(-1), down: move(1) } : null}
        primary={primary}
        actions={actions}
        cut={!isViewingOwnTeam ? undefined : onPs ? {
          label: 'Cut from practice squad', confirm: 'Confirm cut', detail: 'He becomes a free agent, with no dead cap.',
          onConfirm: () => { const err = cutFromPracticeSquad(p.id); if (err) say(err, true); else setPanel(docked && next ? { kind: 'player', id: next.id } : null); },
        } : {
          label: 'Cut Player', confirm: 'Confirm cut',
          detail: p.onIR ? `He goes straight to free agency. His salary is already off your cap${cost.dead > 0 ? `, so this adds ${money(cost.dead)} in dead cap` : ', and there is no dead cap'}. There is no undo.`
            : `He goes straight to free agency. You save ${money(cost.save)}${cost.dead > 0 ? ` and carry ${money(cost.dead)} in dead cap` : ', with no dead cap'}. There is no undo.`,
          onConfirm: () => { releasePlayer(p.id); setPanel(docked && next ? { kind: 'player', id: next.id } : null); },
        }}
        mates={onChart ? {
          title: `Everyone at ${pos}`,
          list: [...group].sort((a, b) => (depthRank.get(a.id) ?? 999) - (depthRank.get(b.id) ?? 999)).map(m => ({ p: m, spot: spotOf.get(m.id) ?? '', onClick: () => openPlayer(m.id) })),
        } : null}
        message={panelNote}
        onPrev={step(-1)}
        onNext={step(1)}
        onProfile={() => setSelectedPlayerId(p.id)}
        onToggleHurt={isViewingOwnTeam ? () => togglePlayingThroughInjury(p.id) : undefined}
        onClose={docked ? undefined : closePanel}
      />
    );
  };

  const spotPanel = (spot: string) => {
    const { slot, options, switches, borrow, switchHelp } = pickerFor(spot);
    const starter = options.find(o => o.current);
    return (
      <StarterPicker
        key={spot}
        spot={spot}
        options={options}
        switches={switches}
        switchHelp={switchHelp}
        borrow={borrow}
        borrowPos={slot.pos}
        readOnly={!isViewingOwnTeam}
        note={panelNote?.text ?? null}
        onReset={() => { resetDepthChart(slot.pos); say(`${slot.pos} is back in its default order.`); }}
        doneLabel="Done"
        onDone={!docked ? closePanel : viewMode === 'depth' ? undefined : () => { if (starter) openPlayer(starter.player.id); else closePanel(); }}
      />
    );
  };

  // ─── Several players at once ─────────────────────────────────────────────
  const overLimit = isViewingOwnTeam && activeCount > 53 && leagueSettings?.rosterLimitEnabled !== false;
  const selecting = isViewingOwnTeam && (picking || overLimit);
  const pickedPlayers = selecting ? roster.filter(p => picked.has(p.id)) : [];
  const pickedCost = pickedPlayers.reduce((t, p) => { const c = cutCost(p); return { save: t.save + c.save, dead: t.dead + c.dead }; }, { save: 0, dead: 0 });
  const clearPicked = () => { setPicked(new Set()); setCutAsked(false); };
  const togglePick = (id: string) => {
    setCutAsked(false);
    setPicked(prev => { const next = new Set(prev); if (!next.delete(id)) next.add(id); return next; });
  };

  return (
    <GameShell>
      <div className="max-w-[1440px] mx-auto">
        <SpectatorBanner />
        <TradeArrivalNote />
        <QueuedDraftClassCard />
        {/* Header bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3 sm:mb-4">
          <div className="w-full sm:w-auto">
            <TeamQuickNav currentPage="roster" />
            <div className="flex items-center gap-3 mt-1 sm:mt-0">
              {/* Phones: the team picker below already names the team. */}
              <h2 className="sr-only sm:not-sr-only text-2xl font-black font-display uppercase tracking-tight leading-tight">{viewingTeam?.city} {viewingTeam?.name} Roster</h2>
              <select
                value={activeTeamId}
                onChange={e => switchTeam(e.target.value)}
                className="w-full sm:w-auto h-10 sm:h-8 px-2 text-sm sm:text-xs font-semibold sm:font-normal rounded border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text)]"
              >
                {[...teams]
                  .sort((a, b) => a.city.localeCompare(b.city))
                  .map(t => (
                    <option key={t.id} value={t.id}>
                      {t.abbreviation} — {t.city} {t.name}{!isSpectator && t.id === userTeamId ? ' (You)' : ''}
                    </option>
                  ))}
              </select>
            </div>
            <div className="flex items-center gap-x-3 gap-y-1 sm:gap-4 text-xs sm:text-sm text-[var(--text-sec)] mt-1.5 sm:mt-1 flex-wrap">
              <span className={activeCount > 53 ? 'text-red-600 font-bold' : ''}>{activeCount} of 53 players</span>
              {activeTeamId === userTeamId && activeCount > 53 && (leagueSettings?.rosterLimitEnabled !== false) && (
                <button
                  onClick={() => {
                    // Preview the same moves the action makes: IR and the
                    // practice squad first, releases only for what is left.
                    const plan = viewingTeam
                      ? describeRosterSettle(settleRosterTiers(viewingTeam, players, { week, release: true }))
                      : '';
                    if (!plan) return;
                    if (window.confirm(`Trim to 53: ${plan}. Continue?`)) {
                      autoSettleUserRoster();
                    }
                  }}
                  className="text-xs font-bold text-red-600 hover:text-red-700 flex items-center gap-1 px-2 py-0.5 rounded border border-red-300 bg-red-50"
                >
                  ✂️ Trim to 53
                </button>
              )}
              {godMode && activeTeamId === userTeamId && (
                <button
                  onClick={() => setShowCreatePlayer(true)}
                  className="text-xs font-bold text-yellow-600 hover:text-yellow-700 flex items-center gap-1"
                >
                  + Create Player
                </button>
              )}
              {!isSpectator && activeTeamId === userTeamId && canRelocate && (
                <button
                  onClick={() => {
                    const t = teams.find(tm => tm.id === userTeamId);
                    if (t) setRelocateForm({ city: t.city, name: t.name, abbreviation: t.abbreviation, primaryColor: t.primaryColor, secondaryColor: t.secondaryColor });
                    setRelocateError(null);
                    setShowRelocate(true);
                  }}
                  className="text-xs font-bold text-blue-600 hover:text-blue-700 flex items-center gap-1 px-2 py-0.5 rounded border border-blue-300 bg-blue-50"
                >
                  🏟️ <span className="hidden sm:inline">Rename / Relocate Team</span><span className="sm:hidden">Rename</span>
                </button>
              )}
              <span className={capSpace > 10 ? 'text-green-600' : capSpace > 0 ? 'text-amber-600' : 'text-red-600'}>
                {capSpace < 0 ? `${money(-capSpace)} over the cap` : `${money(capSpace)} cap space`}
              </span>
              {/* 5/25 (tofftanaut 5/8 msg 1502199098504253492): "watch live"
                  button when the user's team has an active game this week.
                  Only renders during the regular season for the user's own
                  team and only when an unplayed game exists for the current
                  week — hidden during preseason/playoffs/offseason and when
                  viewing another team's roster. */}
              {!isSpectator && (phase === 'regular' || phase === 'playoffs') && activeTeamId === userTeamId && (() => {
                // Regular season: this week's game. Playoffs: the user's next
                // matchup once both teams are set.
                const userGameThisWeek = phase === 'regular'
                  ? schedule.find(g =>
                    g.week === week && !g.played &&
                    (g.homeTeamId === userTeamId || g.awayTeamId === userTeamId))
                  : playoffBracket?.find(m =>
                    !m.winnerId && m.homeTeamId && m.awayTeamId &&
                    (m.homeTeamId === userTeamId || m.awayTeamId === userTeamId));
                if (!userGameThisWeek) return null;
                return (
                  <button
                    type="button"
                    onClick={() => router.push(`/game/${userGameThisWeek.id}`)}
                    className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 text-xs font-bold rounded bg-red-600 text-white hover:bg-red-700 transition-colors"
                    title="Open the live broadcast for this week's game"
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                    Watch Live
                  </button>
                );
              })()}
              {deadCapTotal > 0 && (
                <span className="text-red-600">${Math.round(deadCapTotal * 10) / 10}M dead cap</span>
              )}
              {injuredPlayers.length > 0 && (
                <span className="text-red-600">{injuredPlayers.length} injured</span>
              )}
            </div>
          </div>

        </div>

        <div role="group" aria-label="Page" className="flex gap-1 border-b border-[var(--border)] mb-3">
          {([['roster', 'Roster'], ['depth', 'Depth Chart']] as const).map(([mode, label]) => {
            const on = (viewMode === 'depth') === (mode === 'depth');
            return (
              <button
                key={mode}
                onClick={() => switchView(mode)}
                aria-pressed={on}
                className={`flex-1 sm:flex-none min-h-11 px-4 -mb-px border-b-[3px] text-base font-bold ${on ? 'border-blue-600 text-[var(--text)]' : 'border-transparent text-[var(--text-sec)] hover:text-[var(--text)]'}`}
              >
                {label}
              </button>
            );
          })}
        </div>

        {viewMode === 'roster' && decisions.length > 0 && (
          <section aria-label="Needs a decision" className="flex items-center gap-2 mb-3 overflow-x-auto no-scrollbar sm:flex-wrap">
            <span className="shrink-0 text-xs font-bold">Needs a decision</span>
            {decisions.map(d => (
              <button
                key={d.key}
                aria-pressed={activeDecision === d.key}
                onClick={() => {
                  if (activeDecision === d.key) { setDecision(null); return; }
                  setDecision(d.key); setRosterView(d.view); setFilterPos('ALL'); setSearch(''); setRosterSort(null); setPanel(null); setPanelNote(null);
                }}
                className={`shrink-0 min-h-10 sm:min-h-8 px-3 rounded-full border text-xs ${activeDecision === d.key ? 'bg-amber-50 border-amber-500 text-amber-900 dark:bg-amber-950/40 dark:text-amber-100' : 'bg-[var(--surface)] border-[var(--border)] hover:border-amber-500'}`}
              >
                <strong>{d.n}</strong> {d.n === 1 ? d.one : d.many}
              </button>
            ))}
          </section>
        )}

        <div className="flex items-start gap-4">
          <div className="flex-1 min-w-0">
        {viewMode !== 'depth' && (
          <div role="group" aria-label="Squad" className="flex gap-1 mb-3">
            {([['roster', 'Active', activeCount], ['practice', 'Practice Squad', psRows.length], ['injuries', 'Injuries', injuredPlayers.length]] as const).map(([mode, label, n]) => (
              <button
                key={mode}
                onClick={() => switchView(mode)}
                aria-pressed={viewMode === mode}
                className={`min-h-10 sm:min-h-8 px-3 text-xs font-semibold rounded-lg ${viewMode === mode ? 'bg-[var(--surface)] border border-[var(--border)] text-[var(--text)]' : 'border border-transparent text-[var(--text-sec)] hover:text-[var(--text)]'}`}
              >
                {label} <span className="font-normal">{n}</span>
              </button>
            ))}
          </div>
        )}

        {/* ── THE LIST ── */}
        {viewMode === 'roster' && (
          <section aria-label="Players" className="bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden">
            <div className="flex flex-wrap items-center gap-2 p-2.5">
              <div role="group" aria-label="Columns" className="flex w-full sm:w-auto bg-[var(--surface-2)] rounded-lg p-0.5">
                {ROSTER_VIEWS.map(v => (
                  <button
                    key={v.key}
                    onClick={() => { setRosterView(v.key); setRosterSort(null); }}
                    aria-pressed={rosterView === v.key}
                    className={`flex-1 sm:flex-none min-h-10 sm:min-h-8 px-1 sm:px-3 rounded-md text-xs font-semibold ${rosterView === v.key ? 'bg-[var(--surface)] text-[var(--text)] shadow-sm' : 'text-[var(--text-sec)] hover:text-[var(--text)]'}`}
                  >
                    {v.label}
                  </button>
                ))}
              </div>
              <input
                type="search"
                aria-label="Find a player"
                placeholder="Find a player"
                value={search}
                onChange={e => setSearch(e.target.value)}
                className="flex-1 min-w-0 sm:flex-none sm:w-40 sm:ml-auto h-10 sm:h-8 px-2.5 text-base sm:text-xs rounded-lg border border-[var(--border)] bg-[var(--surface)]"
              />
              {isViewingOwnTeam && !overLimit && (
                <button
                  onClick={() => { setPicking(v => !v); clearPicked(); }}
                  aria-pressed={selecting}
                  className={`shrink-0 h-10 sm:h-8 px-3 rounded-lg border text-xs font-semibold ${selecting ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/40' : 'border-[var(--border)] hover:bg-[var(--surface-2)]'}`}
                >
                  {selecting ? 'Done selecting' : 'Select players'}
                </button>
              )}
            </div>
            <div role="group" aria-label="Position" className="flex gap-1 px-2.5 pb-2.5 overflow-x-auto no-scrollbar sm:flex-wrap">
              {(['ALL', ...POSITIONS] as const).map(pos => {
                const n = pos === 'ALL' ? activeCount : countAt(pos);
                const off = pos !== 'ALL' && (n < ROSTER_LIMITS[pos].min || n > ROSTER_LIMITS[pos].max);
                return (
                  <button
                    key={pos}
                    onClick={() => { setFilterPos(pos); setDecision(null); setRosterSort(null); setPanel(null); setPanelNote(null); }}
                    aria-pressed={filterPos === pos}
                    title={pos === 'ALL' ? 'Everyone' : `Usual range: ${ROSTER_LIMITS[pos].min} to ${ROSTER_LIMITS[pos].max}`}
                    className={`shrink-0 min-h-10 sm:min-h-8 px-2.5 rounded-lg border text-xs font-semibold ${
                      filterPos === pos ? 'bg-blue-600 border-blue-600 text-white'
                      : off ? 'bg-amber-50 border-amber-400 text-amber-900 dark:bg-amber-950/40 dark:text-amber-100'
                      : 'border-[var(--border)] hover:bg-[var(--surface-2)]'}`}
                  >
                    {pos === 'ALL' ? 'All' : pos} <span className="font-normal">{n}</span>
                  </button>
                );
              })}
            </div>
            {isViewingOwnTeam && pickedPlayers.length === 0 && (
              <p className="px-3 pb-2.5 text-xs text-[var(--text-sec)]">
                {selecting
                  ? `${overLimit ? `You are ${activeCount - 53} over the 53-man limit. ` : ''}Tick players to cut them or put them on the trade block together.`
                  : 'Press a spot, like WR1, to change who starts there.'}
              </p>
            )}
            {pickedPlayers.length > 0 && (
              <div role="status" className="fixed inset-x-0 bottom-[var(--action-bar-h,0px)] z-30 sm:static flex flex-wrap items-center gap-2 px-3 py-2.5 border-y sm:border-b-0 border-blue-300 bg-blue-50 text-blue-950 dark:bg-slate-900 dark:text-slate-100">
                <p className="text-xs w-full sm:w-auto sm:flex-1">
                  <strong>{pickedPlayers.length} selected.</strong> Cutting {pickedPlayers.length === 1 ? 'him' : 'them'} saves {money(pickedCost.save)}, leaves {pickedCost.dead > 0 ? money(pickedCost.dead) : 'no'} dead cap and {activeCount - pickedPlayers.filter(p => !p.onIR).length} players.
                </p>
                {cutAsked ? (
                  <>
                    <Button size="sm" variant="danger" onClick={() => { pickedPlayers.forEach(p => releasePlayer(p.id)); clearPicked(); setPicking(false); setPanel(null); }}>
                      Confirm cut
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => setCutAsked(false)}>Keep {pickedPlayers.length === 1 ? 'him' : 'them'}</Button>
                  </>
                ) : (
                  <>
                    <Button size="sm" variant="danger" onClick={() => setCutAsked(true)}>{`Cut ${pickedPlayers.length}`}</Button>
                    {isTradeOpen && <Button size="sm" variant="secondary" onClick={() => router.push(`/trades?block=${pickedPlayers.map(p => p.id).join(',')}`)}>Add to Trade Block</Button>}
                    <Button size="sm" variant="ghost" onClick={clearPicked}>Clear</Button>
                  </>
                )}
              </div>
            )}
            <div className="border-t border-[var(--border)] sm:overflow-auto sm:max-h-[max(480px,calc(100vh-11rem))]">
              <RosterList
                rows={rows}
                view={rosterView}
                pos={filterPos}
                sort={rosterSort}
                onSort={setRosterSort}
                selectedId={target?.kind === 'player' && docked ? target.id : null}
                selectedSpot={target?.kind === 'spot' && docked ? target.spot : null}
                canEdit={isViewingOwnTeam}
                onOpen={openPlayer}
                onSpot={r => { if (r.starter) openSpot(r.spot); else openPlayer(r.p.id); }}
                picking={selecting}
                picked={picked}
                onTogglePick={togglePick}
                groupNote={groupNote}
                showRing={!!champTeamId && champTeamId === activeTeamId}
              />
              {rows.length === 0 && <p className="text-center py-10 text-sm text-[var(--text-sec)]">No players match.</p>}
            </div>
          </section>
        )}

        {/* ── DEPTH CHART VIEW ── */}
        {viewMode === 'depth' && (
          <div className="space-y-4">
            <section aria-label="Starting Lineup" className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-3 sm:p-4">
              <div className="flex flex-wrap items-center gap-2 mb-3">
                <p className="flex-1 min-w-[200px] text-xs text-[var(--text-sec)]">{isViewingOwnTeam ? 'Press a spot to see everyone who can play it, best first.' : 'Press a spot to see who is behind the starter.'}</p>
                {isViewingOwnTeam && (
                  <>
                    <select
                      aria-label="Base defense"
                      value={userTeam?.baseFormation ?? '4-3'}
                      onChange={(e) => { setBaseFormation(e.target.value as '3-4' | '4-3' | 'Nickel'); closePanel(); }}
                      className="h-10 sm:h-8 text-xs font-semibold bg-[var(--surface)] border border-[var(--border)] rounded-lg px-2"
                    >
                      <option value="4-3">Base: 4-3</option>
                      <option value="3-4">Base: 3-4</option>
                      <option value="Nickel">Base: Nickel</option>
                    </select>
                    {resetAsked ? (
                      <>
                        <Button size="sm" variant="danger" onClick={() => { POSITIONS.forEach(pos => resetDepthChart(pos)); setResetAsked(false); say('Every position is back in its default order.'); }}>Confirm reset</Button>
                        <Button size="sm" variant="secondary" onClick={() => setResetAsked(false)}>Keep my order</Button>
                      </>
                    ) : (
                      <Button size="sm" variant="secondary" onClick={() => setResetAsked(true)}>Reset whole depth chart</Button>
                    )}
                  </>
                )}
              </div>
              <LineupBoard
                selected={target?.kind === 'spot' && docked ? target.spot : null}
                onPick={openSpot}
                spots={spots.map(slot => {
                  const group = getDepthGroup(slot.pos);
                  const posSlots = spotsAt(slot.pos);
                  const filled = fillSlots(group, posSlots);
                  const bench = group.filter(p => !filled.includes(p));
                  return {
                    slot,
                    player: filled[posSlots.indexOf(slot)],
                    next: bench.find(p => !slot.subPos || lineupSubPosition(p) === slot.subPos) ?? bench[0],
                  };
                })}
              />
            </section>

            <h3 className="text-sm font-bold pt-1">Full depth order</h3>
            <p className="text-xs text-[var(--text-sec)] hidden sm:block">
              Drag players to reorder the depth chart. Use ▲▼ buttons on mobile. ★ = All-League selection.
              {isViewingOwnTeam && ' “+ Add Player” lines up anyone on your roster at a position; he plays there at his rating for that spot.'}
            </p>
            <p className="text-xs text-[var(--text-sec)] sm:hidden">
              Use ▲▼ to reorder. ★ = All-League selection.
              {isViewingOwnTeam && ' “+ Add Player” lines up anyone at a position, at his rating for that spot.'}
            </p>
            {positionGroups.map(group => (
              <Card key={group.label}>
                <CardHeader><CardTitle>{group.label}</CardTitle></CardHeader>
                <div className="space-y-0">
                  {group.positions.map(pos => {
                    const depthGroup = getDepthGroup(pos);
                    const subs = SUB_POSITIONS_BY_POS[pos];
                    // OL/DL/LB/S: split into sub-position sub-rows (OT/OG/C,
                    // EDGE/DT, OLB/MLB, FS/SS) so the depth chart reads by
                    // detailed position, not just one flat broad-position pool.
                    if (subs) {
                      return (
                        <div key={pos} className="border-t border-[var(--border)] first:border-t-0 py-1">
                          <div className="flex items-center justify-between gap-2 px-2 pt-1 pb-0.5">
                            <span className="text-[11px] font-black uppercase tracking-wide text-[var(--text)]">{pos}</span>
                            <ResetButton pos={pos} />
                          </div>
                          {subs.map(sp => {
                            const rowPlayers = depthGroup.filter(p => effectiveSubPos(p) === sp);
                            return (
                              <div key={sp} className="flex flex-col sm:flex-row sm:items-start gap-1 sm:gap-2 py-1 px-2">
                                <div className="sm:w-24 shrink-0 flex sm:flex-col items-baseline sm:items-start gap-1 sm:gap-0 pt-0.5">
                                  <span className="text-[10px] font-bold text-blue-600 bg-blue-50 dark:bg-blue-950/40 px-1.5 py-0.5 rounded">{sp}</span>
                                  <span className="text-[9px] text-[var(--text-sec)] sm:mt-0.5">{SUB_POS_LABELS[sp]}</span>
                                </div>
                                {rowPlayers.length === 0
                                  ? <div className="flex-1 text-xs text-[var(--text-sec)] italic py-1 px-2">none</div>
                                  : renderDepthRow(pos, sp, rowPlayers)}
                              </div>
                            );
                          })}
                        </div>
                      );
                    }
                    return (
                      <div key={pos} className="border-t border-[var(--border)] first:border-t-0">
                        <div className="flex flex-col sm:flex-row sm:items-start gap-1 sm:gap-2 py-2 px-2">
                          <div className="flex sm:flex-col items-center sm:items-start gap-1 shrink-0 sm:w-24">
                            <span className="text-xs font-bold text-[var(--text)]">{pos}</span>
                            <ResetButton pos={pos} />
                          </div>
                          {depthGroup.length === 0
                            ? <div className="flex-1 text-xs text-[var(--text-sec)] py-1 px-2">—</div>
                            : renderDepthRow(pos, null, depthGroup)}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </Card>
            ))}
          </div>
        )}

        {/* ── INJURIES VIEW ── */}
        {viewMode === 'injuries' && (
          <div className="space-y-4">
            {injuredPlayers.length === 0 ? (
              <Card>
                <div className="text-center py-12 text-[var(--text-sec)]">
                  <div className="text-4xl mb-3">💪</div>
                  <p>No players currently injured. Keep it up!</p>
                </div>
              </Card>
            ) : (
              <Card>
                <CardHeader>
                  <CardTitle>Injury Report ({injuredPlayers.length})</CardTitle>
                </CardHeader>
                <div className="overflow-x-auto">
                <table className="w-full text-sm min-w-[500px] sticky-col">
                  <thead>
                    <tr className="text-[var(--text-sec)] text-xs uppercase tracking-wider">
                      <th className="text-left pb-3 pl-2">Player</th>
                      <th className="text-center pb-3">Pos</th>
                      <th className="text-center pb-3">OVR</th>
                      <th className="text-center pb-3">Injury</th>
                      <th className="text-center pb-3">Status</th>
                      <th className="text-right pb-3 pr-2">{phase === 'regular' ? 'IR Action' : ''}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {injuredPlayers.map(p => (
                      <tr key={p.id} className="border-t border-[var(--border)] hover:bg-[var(--surface-2)] transition-colors duration-150">
                        <td className="py-2.5 pl-2">
                          <button onClick={() => openPlayer(p.id)} className="font-semibold hover:text-blue-600 transition-colors">
                            {allProPlayerIds.has(p.id) && <span className="text-amber-600 mr-1">★</span>}
                            <span className="sm:hidden">{p.firstName[0]}. {p.lastName}</span>
                            <span className="hidden sm:inline">{p.firstName} {p.lastName}</span>
                          </button>
                        </td>
                        <td className="py-2.5 text-center text-xs font-bold text-[var(--text-sec)]">
                          <PositionLink position={p.position} subPosition={p.subPosition} />
                        </td>
                        <td className={`py-2.5 text-center font-bold ${ratingColor(p.ratings.overall)}`}>{p.ratings.overall}</td>
                        <td className="py-2.5 text-center">{p.injury?.type}</td>
                        <td className="py-2.5 text-center">
                          <span className={`text-xs font-bold px-2 py-0.5 rounded ${
                            p.onIR ? 'bg-amber-50 text-amber-600' :
                            p.injury && p.injury.weeksLeft >= 4 ? 'bg-red-50 text-red-600' :
                            p.injury && p.injury.weeksLeft >= 2 ? 'bg-amber-50 text-amber-600' :
                            'bg-green-50 text-green-600'
                          }`}>
                            {p.onIR ? 'IR' : `${p.injury?.weeksLeft}w`}
                          </span>
                        </td>
                        <td className="py-2.5 text-right pr-2">
                          {p.onIR ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => activateFromIR(p.id)}
                              disabled={!!(p.injury && p.injury.weeksLeft > 2)}
                            >
                              Activate
                            </Button>
                          ) : p.injury && p.injury.weeksLeft >= 4 ? (
                            <Button size="sm" variant="secondary" onClick={() => placeOnIR(p.id)}>
                              Place on IR
                            </Button>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              </Card>
            )}
          </div>
        )}

        {/* ── PRACTICE SQUAD VIEW ── */}
        {viewMode === 'practice' && (() => {
          const psPlayersFull = (viewingTeam?.practiceSquad ?? [])
            .map(id => players.find(p => p.id === id))
            .filter((p): p is NonNullable<typeof p> => !!p);
          const PS_CAP = 16;
          const slotsLeft = PS_CAP - psPlayersFull.length;
          // `roster` already excludes PS members, so the eligibility filter
          // only has to gate on rating / experience / IR.
          const eligibleActive = roster.filter(p =>
            p.ratings.overall <= 80 && p.experience <= 2 && !p.onIR,
          );

          // Shared sort — same keys work for both tables, so headers behave
          // consistently between the PS and the eligible-to-demote list.
          const sortPsPlayers = (arr: typeof psPlayersFull) => {
            const dir = psSortDir === 'asc' ? 1 : -1;
            return [...arr].sort((a, b) => {
              switch (psSortKey) {
                case 'name': return dir * `${a.lastName} ${a.firstName}`.localeCompare(`${b.lastName} ${b.firstName}`);
                case 'pos': return dir * a.position.localeCompare(b.position);
                case 'ovr': return dir * (a.ratings.overall - b.ratings.overall);
                case 'age': return dir * (a.age - b.age);
                case 'yrs': return dir * (a.experience - b.experience);
                case 'salary': return dir * (a.contract.salary - b.contract.salary);
                default: return 0;
              }
            });
          };
          const sortedPs = sortPsPlayers(psPlayersFull);
          const sortedEligible = sortPsPlayers(eligibleActive).slice(0, 10);

          const SortHeader = ({ label, colKey, align = 'center', className = '' }: {
            label: string;
            colKey: PsSortKey;
            align?: 'left' | 'center';
            className?: string;
          }) => {
            const active = psSortKey === colKey;
            const arrow = !active ? '' : psSortDir === 'asc' ? ' ▲' : ' ▼';
            return (
              <th
                className={`py-2 ${align === 'left' ? 'pl-2 text-left' : 'text-center'} cursor-pointer select-none hover:text-[var(--text)] transition-colors ${active ? 'text-blue-600' : ''} ${className}`}
                onClick={() => handlePsSort(colKey)}
              >
                {label}{arrow}
              </th>
            );
          };

          return (
            <div className="space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle>Practice Squad — {psPlayersFull.length} / {PS_CAP}</CardTitle>
                </CardHeader>
                <p className="text-xs text-[var(--text-sec)] mb-3">
                  Developmental tier below the active 53. PS contracts are a flat league-minimum
                  (${LEAGUE_MINIMUM_SALARY}M) and do not count against your main cap.
                  Eligible: players ≤80 OVR with 2 or fewer accrued seasons (plus up to 4 veteran slots).
                </p>
                {psCutArmedId && (() => {
                  const armed = psPlayersFull.find(p => p.id === psCutArmedId);
                  return armed ? (
                    <p role="status" className="text-xs font-semibold text-red-600 mb-2">
                      Tap &quot;Confirm&quot; to release {armed.firstName} {armed.lastName}. He becomes a free agent, with no dead cap.
                    </p>
                  ) : null;
                })()}
                {/* A stale entry clears itself, so his row isn't there to answer in. */}
                {psRefused && !psPlayersFull.some(p => p.id === psRefused.id) && !sortedEligible.some(p => p.id === psRefused.id) && (
                  <p role="alert" className="text-xs font-semibold text-red-600 mb-2">{psRefused.text}</p>
                )}
                {psMessage && !psCutArmedId && (
                  <p role="status" className="text-xs font-semibold text-[var(--text)] mb-2">{psMessage}</p>
                )}
                {psPlayersFull.length === 0 ? (
                  <div className="text-sm text-[var(--text-sec)] italic">
                    Your practice squad is empty. Demote a young depth player below or sign one off the street.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="text-xs text-[var(--text-sec)] uppercase">
                          <SortHeader label="Player" colKey="name" align="left" />
                          <SortHeader label="Pos" colKey="pos" />
                          <SortHeader label="OVR" colKey="ovr" />
                          <SortHeader label="Age" colKey="age" />
                          <SortHeader label="Yrs" colKey="yrs" />
                          <th className="py-2 text-center">Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sortedPs.map(p => (
                          <tr key={p.id} className="border-t border-[var(--border)] hover:bg-[var(--surface-2)]">
                            <td className="py-2 pl-2">
                              <button onClick={() => openPlayer(p.id)} className="font-semibold hover:text-blue-600">
                                {p.firstName} {p.lastName}
                              </button>
                            </td>
                            <td className="py-2 text-center text-xs font-bold text-[var(--text)]">{p.position}</td>
                            <td className={`py-2 text-center font-bold ${ratingColor(p.ratings.overall)}`}>{p.ratings.overall}</td>
                            <td className="py-2 text-center">{p.age}</td>
                            <td className="py-2 text-center">{p.experience}</td>
                            <td className="py-2 text-center">
                              {activeTeamId === userTeamId && (
                                <div className="flex items-center justify-center gap-1.5">
                                  <Button size="sm" variant="secondary" onClick={() => reportPsMove(p, promoteFromPracticeSquad(p.id), 'was promoted to the active roster.')}>
                                    Promote
                                  </Button>
                                  <Button size="sm" variant="danger" className="whitespace-nowrap" onClick={() => {
                                    setPsRefused(null);
                                    if (psCutArmedId !== p.id) {
                                      setPsMessage(null);
                                      setPsCutArmedId(p.id);
                                      return;
                                    }
                                    setPsCutArmedId(null);
                                    const err = cutFromPracticeSquad(p.id);
                                    setPsMessage(err || `${p.firstName} ${p.lastName} was cut from the practice squad.`);
                                  }}>
                                    {psCutArmedId === p.id ? 'Confirm' : 'Cut'}
                                  </Button>
                                </div>
                              )}
                              {psRefused?.id === p.id && (
                                <p key={psRefused.n} role="alert" className="mt-1 text-xs font-semibold text-red-600 animate-nudge">{psRefused.text}</p>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>

              {activeTeamId === userTeamId && slotsLeft > 0 && eligibleActive.length > 0 && (
                <Card>
                  <CardHeader>
                    <CardTitle>Eligible to Demote ({eligibleActive.length})</CardTitle>
                  </CardHeader>
                  <p className="text-xs text-[var(--text-sec)] mb-3">
                    Young players on your active roster eligible for the practice squad.
                    Demoting clears a 53 slot and removes their salary from your cap ledger.
                  </p>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="text-xs text-[var(--text-sec)] uppercase">
                          <SortHeader label="Player" colKey="name" align="left" />
                          <SortHeader label="Pos" colKey="pos" />
                          <SortHeader label="OVR" colKey="ovr" />
                          <SortHeader label="Age" colKey="age" />
                          <SortHeader label="Yrs" colKey="yrs" />
                          <SortHeader label="Salary" colKey="salary" />
                          <th className="py-2 text-center">Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sortedEligible.map(p => (
                          <tr key={p.id} className="border-t border-[var(--border)] hover:bg-[var(--surface-2)]">
                            <td className="py-2 pl-2">
                              <button onClick={() => openPlayer(p.id)} className="font-semibold hover:text-blue-600">
                                {p.firstName} {p.lastName}
                              </button>
                            </td>
                            <td className="py-2 text-center text-xs font-bold text-[var(--text)]">{p.position}</td>
                            <td className={`py-2 text-center font-bold ${ratingColor(p.ratings.overall)}`}>{p.ratings.overall}</td>
                            <td className="py-2 text-center">{p.age}</td>
                            <td className="py-2 text-center">{p.experience}</td>
                            <td className="py-2 text-center">{contractSalaryLabel(p.contract)}</td>
                            <td className="py-2 text-center">
                              <Button size="sm" variant="secondary" onClick={() => reportPsMove(p, demoteToPracticeSquad(p.id), 'was moved to the practice squad.')}>
                                Demote to PS
                              </Button>
                              {psRefused?.id === p.id && (
                                <p key={psRefused.n} role="alert" className="mt-1 text-xs font-semibold text-red-600 animate-nudge">{psRefused.text}</p>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Card>
              )}
            </div>
          );
        })()}
          </div>
          {target ? (
            <DetailsPanel docked={docked} open onClose={closePanel}>
              {target.kind === 'player' ? playerPanel(target.id) : spotPanel(target.spot)}
            </DetailsPanel>
          ) : null}
        </div>
      </div>
      <PlayerModal playerId={selectedPlayerId} onClose={() => setSelectedPlayerId(null)} />
      <ChangePositionDialog playerId={changePositionId} onClose={() => setChangePositionId(null)} />

      {/* Depth chart: line up any player at a position. Candidates are everyone
          not already there, best first by their rating AT that position, so
          the out-of-position options (a safety for the CB list) surface on
          their own. */}
      {addToPos && isViewingOwnTeam && (() => {
        const pos = addToPos;
        const candidates = depthCandidates(viewingTeam?.depthChart, roster, pos);
        return (
          <Modal isOpen onClose={() => setAddToPos(null)} title={`Add a player at ${pos}`} maxWidth="sm">
            <div className="p-4">
              <p className="text-xs text-[var(--text-sec)] mb-3">
                Sorted by rating at {pos}. Only the depth chart changes: his listed position, contract and trade value stay the same.
              </p>
              <div className="divide-y divide-[var(--border)]">
                {candidates.map(({ player: p, rating: at }) => (
                  <button
                    key={p.id}
                    onClick={() => { setDepthPosition(p.id, pos); setAddToPos(null); }}
                    className="w-full flex items-center justify-between gap-3 py-2 px-1 text-left hover:bg-[var(--surface-2)] transition-colors"
                  >
                    <span className="min-w-0">
                      <span className="text-sm font-semibold block truncate">{p.firstName} {p.lastName}</span>
                      <span className="text-[11px] text-[var(--text-sec)]">
                        Listed {p.position} {p.ratings.overall}
                        {playsAt(p) !== p.position && ` · now at ${playsAt(p)}`}
                        {p.injury && p.injury.weeksLeft > 0 && ` · ${p.injury.type} (${p.injury.weeksLeft}w)`}
                      </span>
                    </span>
                    <span className={`text-sm font-black shrink-0 ${ratingColor(at)}`}>{pos} {at}</span>
                  </button>
                ))}
                {candidates.length === 0 && <div className="text-sm text-[var(--text-sec)] py-4 text-center">No one else to add.</div>}
              </div>
            </div>
          </Modal>
        );
      })()}

      {/* God Mode: Create Player Dialog */}
      {showCreatePlayer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={() => setShowCreatePlayer(false)}>
          <div className="bg-[var(--surface)] rounded-xl border border-yellow-400/40 shadow-xl p-5 w-full max-w-sm" onClick={e => e.stopPropagation()}>
            <h3 className="text-lg font-bold text-yellow-700 mb-3">Create Player</h3>
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] text-[var(--text-sec)] uppercase">First Name</label>
                  <input className="w-full text-sm border rounded px-2 py-1" value={newPlayer.firstName} onChange={e => setNewPlayer(p => ({ ...p, firstName: e.target.value }))} />
                </div>
                <div>
                  <label className="text-[10px] text-[var(--text-sec)] uppercase">Last Name</label>
                  <input className="w-full text-sm border rounded px-2 py-1" value={newPlayer.lastName} onChange={e => setNewPlayer(p => ({ ...p, lastName: e.target.value }))} />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="text-[10px] text-[var(--text-sec)] uppercase">Position</label>
                  <select className="w-full text-sm border rounded px-2 py-1" value={newPlayer.position} onChange={e => setNewPlayer(p => ({ ...p, position: e.target.value as Position }))}>
                    {POSITIONS.map(pos => <option key={pos} value={pos}>{pos}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-[10px] text-[var(--text-sec)] uppercase">Age</label>
                  <input type="number" className="w-full text-sm border rounded px-2 py-1" value={newPlayer.age} min={18} max={45} onChange={e => setNewPlayer(p => ({ ...p, age: parseInt(e.target.value) || 22 }))} />
                </div>
                <div>
                  <label className="text-[10px] text-[var(--text-sec)] uppercase">OVR</label>
                  <input type="number" className="w-full text-sm border rounded px-2 py-1" value={newPlayer.overall} min={30} max={99} onChange={e => setNewPlayer(p => ({ ...p, overall: parseInt(e.target.value) || 65 }))} />
                </div>
              </div>
              <div>
                <label className="text-[10px] text-[var(--text-sec)] uppercase">Potential</label>
                <input type="number" className="w-full text-sm border rounded px-2 py-1 w-20" value={newPlayer.potential} min={30} max={99} onChange={e => setNewPlayer(p => ({ ...p, potential: parseInt(e.target.value) || 75 }))} />
              </div>
            </div>
            <div className="flex gap-2 mt-4">
              <button
                className="px-4 py-2 text-sm font-bold bg-yellow-500 hover:bg-yellow-600 text-white rounded-lg disabled:opacity-50"
                disabled={!newPlayer.firstName || !newPlayer.lastName}
                onClick={() => {
                  createPlayer(newPlayer);
                  setShowCreatePlayer(false);
                  setNewPlayer({ firstName: '', lastName: '', position: 'QB', age: 22, overall: 65, potential: 75 });
                }}
              >
                Create
              </button>
              <button className="px-4 py-2 text-sm text-[var(--text-sec)] hover:text-[var(--text)]" onClick={() => setShowCreatePlayer(false)}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Restructure Contract Modal */}
      {restructurePlayer && (() => {
        const p = roster.find(pl => pl.id === restructurePlayer);
        if (!p) return null;

        const currentYears: ContractYear[] = p.contract.contractYears
          ? p.contract.contractYears.map(y => ({ ...y }))
          : materializeContractYears(p.contract);

        const currentBase = currentYears[0].baseSalary;
        const leagueMin = leagueSettings?.leagueMinSalary ?? LEAGUE_MINIMUM_SALARY;
        const maxConversion = Math.max(0, Math.floor((currentBase - leagueMin) * 10) / 10);
        const existingVoidYears = p.contract.voidYears ?? 0;
        const maxVoidYearsAllowed = 3 - existingVoidYears;

        // Preview calculation
        const previewYears = currentYears.map(y => ({ ...y }));
        // Add void years
        for (let i = 0; i < restructureVoidYears; i++) {
          previewYears.push({ baseSalary: 0, proratedBonus: 0, isVoidYear: true });
        }
        const totalYearsForProration = previewYears.length;
        const clampedAmount = Math.min(restructureAmount, maxConversion);
        const proratedPerYear = totalYearsForProration > 0 ? Math.round((clampedAmount / totalYearsForProration) * 100) / 100 : 0;

        // Apply preview
        const afterYears = previewYears.map((y, i) => {
          const newBase = i === 0 ? y.baseSalary - clampedAmount : y.baseSalary;
          return {
            ...y,
            baseSalary: newBase,
            proratedBonus: y.proratedBonus + proratedPerYear,
          };
        });

        const beforeCapHit = Math.round((currentYears[0].baseSalary + currentYears[0].proratedBonus) * 100) / 100;
        const afterCapHit = Math.round((afterYears[0].baseSalary + afterYears[0].proratedBonus) * 100) / 100;
        const capSaved = Math.round((beforeCapHit - afterCapHit) * 100) / 100;
        const totalUnamortized = afterYears.reduce((sum, y) => sum + y.proratedBonus, 0);

        return (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={() => setRestructurePlayer(null)}>
            <div className="bg-[var(--surface)] rounded-xl shadow-xl max-w-lg w-full mx-4 max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
              <div className="p-5 border-b border-[var(--border)]">
                <h2 className="text-lg font-bold">Restructure Contract</h2>
                <p className="text-sm text-[var(--text-sec)] mt-0.5">{p.firstName} {p.lastName} · {p.position} · {p.ratings.overall} OVR</p>
              </div>

              <div className="p-5 space-y-4">
                {/* Current info */}
                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div className="bg-[var(--surface-2)] rounded-lg p-3">
                    <div className="text-[var(--text-sec)] text-xs">Current Year Base</div>
                    <div className="font-bold text-lg">${currentBase.toFixed(1)}M</div>
                  </div>
                  <div className="bg-[var(--surface-2)] rounded-lg p-3">
                    <div className="text-[var(--text-sec)] text-xs">Years Remaining</div>
                    <div className="font-bold text-lg">{p.contract.yearsLeft}</div>
                  </div>
                </div>

                {/* Conversion amount */}
                <div>
                  <label className="block text-sm font-medium mb-1.5">Amount to Convert to Signing Bonus</label>
                  <div className="flex items-center gap-3">
                    <input
                      type="range"
                      min={1}
                      max={Math.max(1, maxConversion)}
                      step={0.5}
                      value={clampedAmount}
                      onChange={e => setRestructureAmount(Number(e.target.value))}
                      className="flex-1"
                    />
                    <span className="text-sm font-bold w-16 text-right">${clampedAmount.toFixed(1)}M</span>
                  </div>
                  <div className="text-xs text-[var(--text-sec)] mt-0.5">Max: ${maxConversion.toFixed(1)}M (base - league minimum)</div>
                </div>

                {/* Void years */}
                <div>
                  <label className="block text-sm font-medium mb-1.5">Add Void Years</label>
                  <select
                    value={restructureVoidYears}
                    onChange={e => setRestructureVoidYears(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm"
                  >
                    <option value={0}>0 — No void years</option>
                    {maxVoidYearsAllowed >= 1 && <option value={1}>1 void year</option>}
                    {maxVoidYearsAllowed >= 2 && <option value={2}>2 void years</option>}
                    {maxVoidYearsAllowed >= 3 && <option value={3}>3 void years</option>}
                  </select>
                  <div className="text-xs text-[var(--text-sec)] mt-0.5">Spreads bonus across more years but creates future dead money</div>
                </div>

                {/* Preview table */}
                <div>
                  <div className="text-sm font-medium mb-1.5">Preview</div>
                  <div className="border border-[var(--border)] rounded-lg overflow-hidden">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="bg-[var(--surface-2)] text-[var(--text-sec)] text-xs">
                          <th className="text-left px-3 py-1.5">Year</th>
                          <th className="text-right px-3 py-1.5">Before</th>
                          <th className="text-right px-3 py-1.5">After</th>
                          <th className="text-right px-3 py-1.5">Change</th>
                        </tr>
                      </thead>
                      <tbody>
                        {afterYears.map((yr, i) => {
                          const beforeHit = i < currentYears.length
                            ? Math.round((currentYears[i].baseSalary + currentYears[i].proratedBonus) * 10) / 10
                            : 0;
                          const afterHitVal = Math.round((yr.baseSalary + yr.proratedBonus) * 10) / 10;
                          const delta = Math.round((afterHitVal - beforeHit) * 10) / 10;
                          const isCurrentYear = i === 0;
                          return (
                            <tr
                              key={i}
                              className={`border-t border-[var(--border)] ${
                                yr.isVoidYear ? 'bg-[var(--surface-2)] text-[var(--text-sec)]' :
                                isCurrentYear ? 'bg-green-50' : delta > 0 ? 'bg-amber-50/50' : ''
                              }`}
                            >
                              <td className="px-3 py-1.5 font-medium">
                                {yr.isVoidYear ? `Void ${i + 1}` : `Year ${i + 1}`}
                              </td>
                              <td className="px-3 py-1.5 text-right">{beforeHit > 0 ? `$${beforeHit}M` : '—'}</td>
                              <td className="px-3 py-1.5 text-right font-medium">${afterHitVal.toFixed(1)}M</td>
                              <td className={`px-3 py-1.5 text-right font-medium ${
                                delta < 0 ? 'text-green-600' : delta > 0 ? 'text-red-500' : ''
                              }`}>
                                {delta !== 0 ? `${delta > 0 ? '+' : ''}$${delta.toFixed(1)}M` : '—'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Summary */}
                <div className="bg-green-50 border border-green-200 rounded-lg p-3 text-sm">
                  <div className="font-medium text-green-800">Saves ${capSaved.toFixed(1)}M this year</div>
                </div>

                {totalUnamortized > 0 && (
                  <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-sm">
                    <div className="font-medium text-amber-800">
                      Dead money if cut after restructure: ${Math.round(totalUnamortized * 10) / 10}M
                    </div>
                  </div>
                )}
              </div>

              {/* Actions */}
              <div className="p-5 border-t border-[var(--border)] flex justify-end gap-2">
                <Button size="sm" variant="secondary" onClick={() => setRestructurePlayer(null)}>
                  Cancel
                </Button>
                <Button
                  size="sm"
                  disabled={clampedAmount < 1 || maxConversion < 1}
                  onClick={() => {
                    restructureContract(p.id, clampedAmount, restructureVoidYears);
                    setRestructurePlayer(null);
                  }}
                >
                  Confirm Restructure
                </Button>
              </div>
            </div>
          </div>
        );
      })()}
      {/* Rename / Relocate Team Modal */}
      {showRelocate && (() => {
        const t = teams.find(tm => tm.id === userTeamId);
        if (!t) return null;
        return (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={() => setShowRelocate(false)}>
            <div className="bg-[var(--surface)] rounded-xl shadow-xl max-w-lg w-full mx-4 max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
              <div className="p-5 border-b border-[var(--border)]">
                <h2 className="text-lg font-bold">Rename / Relocate Team</h2>
                <p className="text-sm text-[var(--text-sec)] mt-0.5">Currently: {t.abbreviation} — {t.city} {t.name}</p>
              </div>

              <div className="p-5 space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-sm font-medium mb-1.5">City</label>
                    <input
                      type="text"
                      value={relocateForm.city}
                      maxLength={24}
                      onChange={e => setRelocateForm(f => ({ ...f, city: e.target.value }))}
                      className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1.5">Team Name</label>
                    <input
                      type="text"
                      value={relocateForm.name}
                      maxLength={24}
                      onChange={e => setRelocateForm(f => ({ ...f, name: e.target.value }))}
                      className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium mb-1.5">Abbreviation</label>
                  <input
                    type="text"
                    value={relocateForm.abbreviation}
                    maxLength={4}
                    onChange={e => setRelocateForm(f => ({ ...f, abbreviation: e.target.value.toUpperCase() }))}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm uppercase"
                  />
                  <div className="text-xs text-[var(--text-sec)] mt-0.5">2–4 letters, e.g. LV, KC, SF</div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-sm font-medium mb-1.5">Primary Color</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={/^#[0-9a-fA-F]{6}$/.test(relocateForm.primaryColor) ? relocateForm.primaryColor : '#1e3a8a'}
                        onChange={e => setRelocateForm(f => ({ ...f, primaryColor: e.target.value }))}
                        className="h-9 w-12 rounded border border-[var(--border)] bg-transparent cursor-pointer"
                      />
                      <input
                        type="text"
                        value={relocateForm.primaryColor}
                        maxLength={7}
                        onChange={e => setRelocateForm(f => ({ ...f, primaryColor: e.target.value }))}
                        className="flex-1 px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm font-mono"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1.5">Secondary Color</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={/^#[0-9a-fA-F]{6}$/.test(relocateForm.secondaryColor) ? relocateForm.secondaryColor : '#f59e0b'}
                        onChange={e => setRelocateForm(f => ({ ...f, secondaryColor: e.target.value }))}
                        className="h-9 w-12 rounded border border-[var(--border)] bg-transparent cursor-pointer"
                      />
                      <input
                        type="text"
                        value={relocateForm.secondaryColor}
                        maxLength={7}
                        onChange={e => setRelocateForm(f => ({ ...f, secondaryColor: e.target.value }))}
                        className="flex-1 px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm font-mono"
                      />
                    </div>
                  </div>
                </div>

                {/* Live preview */}
                <div
                  className="rounded-lg p-3 flex items-center gap-3"
                  style={{ background: relocateForm.primaryColor, color: relocateForm.secondaryColor }}
                >
                  <span className="font-black text-lg">{relocateForm.abbreviation || '—'}</span>
                  <span className="font-bold">{relocateForm.city || 'City'} {relocateForm.name || 'Name'}</span>
                </div>

                {relocateError && (
                  <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-700">{relocateError}</div>
                )}
              </div>

              {/* Actions */}
              <div className="p-5 border-t border-[var(--border)] flex justify-end gap-2">
                <Button size="sm" variant="secondary" onClick={() => setShowRelocate(false)}>
                  Cancel
                </Button>
                <Button
                  size="sm"
                  onClick={() => {
                    const err = renameTeam(userTeamId, relocateForm);
                    if (err) { setRelocateError(err); return; }
                    setShowRelocate(false);
                  }}
                >
                  Confirm
                </Button>
              </div>
            </div>
          </div>
        );
      })()}
      {/* Extend Contract Modal */}
      {extendPlayerId && (() => {
        const p = roster.find(pl => pl.id === extendPlayerId);
        if (!p) return null;
        const userTeam = teams.find(t => t.id === userTeamId);
        const capSpace = userTeam ? userTeam.salaryCap - userTeam.totalPayroll : 0;
        // He won't take less than his extension ask (store.extendPlayer enforces it), so the slider starts there.
        const askingSalary = userTeam
          ? computeExtensionAskingSalary(p, userTeam, capInflationFactor(userTeam.salaryCap), season).salary
          : Math.round(estimateSalary(p.ratings.overall, p.position, p.age, p.potential, 1, p.subPosition) * 10) / 10;
        const totalCost = Math.round(extendSalary * extendYears * 10) / 10;
        const canAfford = extendSalary <= capSpace + p.contract.salary;

        return (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={() => setExtendPlayer(null)}>
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl shadow-2xl max-w-md w-full mx-4" onClick={e => e.stopPropagation()}>
              <div className="px-5 py-4 border-b border-[var(--border)]">
                <h2 className="text-lg font-bold">Extend Contract</h2>
                <p className="text-xs text-[var(--text-sec)] mt-0.5">
                  {p.firstName} {p.lastName} · {p.position} · {p.ratings.overall} OVR
                </p>
              </div>
              <div className="px-5 py-5 space-y-4">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-[var(--text-sec)]">Current deal</span>
                  <span className="font-bold">{contractSalaryLabel(p.contract)}/yr · {p.contract.yearsLeft}yr left</span>
                </div>
                <div className="flex items-center justify-between text-sm">
                  <span className="text-[var(--text-sec)]">Asking</span>
                  <span className="font-bold">${askingSalary}M/yr</span>
                </div>
                <div>
                  <label className="text-xs font-bold uppercase tracking-wider text-[var(--text-sec)] block mb-1">
                    Annual Salary
                  </label>
                  <div className="flex items-center gap-3">
                    <input
                      type="range"
                      min={askingSalary}
                      max={Math.round(askingSalary * 1.5 * 2) / 2}
                      step={0.5}
                      value={extendSalary}
                      onChange={e => setExtendSalary(parseFloat(e.target.value))}
                      className="flex-1 accent-green-600"
                    />
                    <span className="text-sm font-bold tabular-nums w-16 text-right">${extendSalary}M</span>
                  </div>
                </div>
                <div>
                  <label className="text-xs font-bold uppercase tracking-wider text-[var(--text-sec)] block mb-1">
                    Years
                  </label>
                  <div className="flex gap-2">
                    {[2, 3, 4, 5].map(yr => (
                      <button
                        key={yr}
                        onClick={() => setExtendYears(yr)}
                        className={`flex-1 py-2 rounded-lg text-sm font-bold transition-colors ${
                          extendYears === yr ? 'bg-green-600 text-white' : 'bg-[var(--surface-2)] text-[var(--text-sec)] hover:text-[var(--text)]'
                        }`}
                      >
                        {yr}yr
                      </button>
                    ))}
                  </div>
                </div>
                <div className="bg-[var(--surface-2)] rounded-lg px-3 py-2 text-xs space-y-1">
                  <div className="flex justify-between">
                    <span className="text-[var(--text-sec)]">Total value</span>
                    <span className="font-bold">${totalCost}M</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--text-sec)]">Cap space</span>
                    <span className={canAfford ? 'text-green-600' : 'text-red-600'}>${Math.round(capSpace * 10) / 10}M</span>
                  </div>
                </div>
              </div>
              {extendError && (
                <div className="px-5 pb-2">
                  <div className="text-xs text-red-600 bg-red-50 border border-red-200 rounded px-2 py-1.5">
                    {extendError}
                  </div>
                </div>
              )}
              <div className="px-5 py-3 border-t border-[var(--border)] flex items-center justify-end gap-2">
                <Button size="sm" variant="secondary" onClick={() => { setExtendError(null); setExtendPlayer(null); }}>
                  Cancel
                </Button>
                <Button
                  size="sm"
                  disabled={!canAfford}
                  onClick={() => {
                    const result = extendPlayer(extendPlayerId, extendSalary, extendYears);
                    if (result.success) {
                      setExtendError(null);
                      setExtendPlayer(null);
                    } else {
                      setExtendError(result.reason ?? 'Extension was rejected.');
                    }
                  }}
                  className="bg-green-600 hover:bg-green-700 text-white"
                >
                  Confirm Extension
                </Button>
              </div>
            </div>
          </div>
        );
      })()}
    </GameShell>
  );
}
