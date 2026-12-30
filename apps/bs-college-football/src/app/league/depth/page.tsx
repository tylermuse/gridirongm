'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import type { Position } from '@bs/sport-football/types';
import { STARTERS, TeamHeader, depthLabel, ovrTone } from '@/components/league/parts';
import { autoSortDepthChart, moveInDepthChart, setDepthOrder } from '@/lib/league/depthChart';
import { ratingScale } from '@/lib/league/standing';
import { classLabel, DRESSED_QUOTA, type CollegePlayer } from '@/lib/league/types';
import { useLeague, useLeagueStore } from '@/lib/store/leagueStore';

const GROUPS: { label: string; positions: Position[] }[] = [
  { label: 'Offense', positions: ['QB', 'RB', 'WR', 'TE', 'OL'] },
  { label: 'Defense', positions: ['DL', 'LB', 'CB', 'S'] },
  { label: 'Special Teams', positions: ['K', 'P'] },
];
const cardCls = 'rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5';
const tiny = 'rounded border border-[var(--border)] px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide transition-colors hover:border-blue-500 disabled:opacity-40';
const healthy = (p: CollegePlayer) => !p.injury || p.injury.weeksLeft <= 0;

/**
 * Your depth chart, laid out as BS Football's: the starting lineup, then a row
 * of player tiles for each position. Drag a tile, or use its arrows, to move a
 * player; "Auto-sort" puts the best healthy players first. Every change is
 * saved as it is made.
 */
export default function DepthChartPage() {
  const index = useLeague();
  const commit = useLeagueStore(s => s.commit);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState<{ pos: Position; from: number; over: number } | null>(null);
  const scale = useMemo(() => (index ? ratingScale(index.league.players) : null), [index]);
  if (!index || !scale) return null;
  const { league, user } = index;

  const run = async (patch: ReturnType<typeof autoSortDepthChart>) => {
    if (busy || !patch.programs?.length) return;
    setBusy(true);
    try { await commit(patch); } catch { /* the shell shows the save error */ } finally { setBusy(false); }
  };
  const at = (pos: Position) => user.depthChart[pos].map(id => index.players.get(id)).filter((p): p is CollegePlayer => !!p);
  const drop = () => {
    if (drag && drag.from !== drag.over) {
      const order = [...user.depthChart[drag.pos]];
      const [moved] = order.splice(drag.from, 1);
      order.splice(drag.over, 0, moved);
      void run(setDepthOrder(league, user.id, drag.pos, order));
    }
    setDrag(null);
  };

  /** Who lines up: the first healthy players at each position, as the games pick them. */
  const lineup = (positions: Position[]) => positions.flatMap(pos => {
    const players = at(pos);
    const ready = [...players.filter(healthy), ...players.filter(p => !healthy(p))];
    return Array.from({ length: STARTERS[pos] }, (_, i) => ({ label: STARTERS[pos] > 1 ? `${pos}${i + 1}` : pos, player: ready[i] }));
  });
  const slot = ({ label, player }: { label: string; player?: CollegePlayer }) => (
    <div key={label} className="min-h-[2.5rem] rounded-md bg-[var(--surface-2)] px-2 py-1.5">
      <div className="text-[9px] font-bold uppercase tracking-wider text-[var(--text-sec)]">{label}</div>
      {player ? (
        <div className="mt-0.5 flex items-center justify-between gap-1">
          <Link href={`/league/player/${player.id}`} className="truncate text-xs font-semibold hover:text-blue-600">{player.firstName[0]}. {player.lastName}</Link>
          <span className={`shrink-0 text-[10px] font-bold ${ovrTone(scale, player.ratings.overall).text}`}>{player.ratings.overall}</span>
        </div>
      ) : <div className="mt-0.5 text-[10px] italic text-red-600">empty</div>}
    </div>
  );

  return (
    <>
      <TeamHeader program={user} tab="depth" />
      <div className="space-y-4">
        <div className={cardCls}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]">Starting Lineup</div>
              <div className="mt-0.5 text-[11px] text-[var(--text-sec)]">The first healthy players at each position below. An injured player is skipped until he is back.</div>
            </div>
            <button onClick={() => void run(autoSortDepthChart(league, user.id))} disabled={busy}
              className="rounded-lg bg-[var(--surface-2)] px-3 py-1.5 text-xs font-semibold transition-colors hover:bg-[var(--border)] disabled:opacity-40">
              Auto-sort every position
            </button>
          </div>
          <div className="space-y-3">
            <div>
              <div className="mb-1.5 text-[10px] font-bold uppercase text-[var(--text-sec)]">Offense</div>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 lg:grid-cols-6">{lineup(['QB', 'RB', 'WR', 'TE', 'OL']).map(slot)}</div>
            </div>
            <div>
              <div className="mb-1.5 text-[10px] font-bold uppercase text-[var(--text-sec)]">Defense</div>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 lg:grid-cols-6">{lineup(['DL', 'LB', 'CB', 'S']).map(slot)}</div>
            </div>
          </div>
        </div>

        <p className="text-xs text-[var(--text-sec)]">
          <span className="hidden sm:inline">Drag players to reorder the depth chart, or use the ▲▼ buttons. </span>
          <span className="sm:hidden">Use ▲▼ to reorder. </span>
          The first names at a position start and the top of each list dresses for games; players on a dashed tile do not dress.
        </p>

        {GROUPS.map(group => (
          <div key={group.label} className={cardCls}>
            <h2 className="mb-4 text-lg font-bold">{group.label}</h2>
            {group.positions.map(pos => {
              const players = at(pos), dresses = DRESSED_QUOTA[pos];
              return (
                <div key={pos} className="flex flex-col gap-1 border-t border-[var(--border)] px-2 py-2 first:border-t-0 sm:flex-row sm:items-start sm:gap-2">
                  <div className="flex shrink-0 items-center gap-1 sm:w-24 sm:flex-col sm:items-start">
                    <span className="text-xs font-bold">{pos}</span>
                    <span className="text-[9px] text-[var(--text-sec)]">{dresses} of {players.length} dress</span>
                    <button onClick={() => void run(autoSortDepthChart(league, user.id, pos))} disabled={busy} aria-label={`Auto-sort ${pos}`} className={`${tiny} text-blue-600`}>Auto-sort</button>
                  </div>
                  <div className="grid flex-1 grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6">
                    {players.map((p, i) => {
                      const dragging = drag?.pos === pos && drag.from === i, over = drag?.pos === pos && drag.over === i && drag.from !== i;
                      const move = 'flex h-7 w-7 items-center justify-center rounded border border-[var(--border)] bg-[var(--surface)] text-[9px] text-[var(--text-sec)] hover:text-[var(--text)] disabled:opacity-20 sm:h-4 sm:w-4 sm:text-[8px]';
                      return (
                        <div key={p.id} draggable={!busy}
                          onDragStart={() => setDrag({ pos, from: i, over: i })}
                          onDragOver={e => { if (drag?.pos === pos) { e.preventDefault(); if (drag.over !== i) setDrag({ ...drag, over: i }); } }}
                          onDragEnd={drop}
                          className={`cursor-grab rounded-lg p-2 transition-all active:cursor-grabbing ${i < dresses ? 'bg-[var(--surface-2)]' : 'border border-dashed border-[var(--border)] opacity-70'} ${dragging ? 'scale-95 opacity-40' : ''} ${over ? 'ring-2 ring-blue-500 ring-offset-1 ring-offset-[var(--bg)]' : ''}`}>
                          <div className="mb-0.5 flex items-center justify-between">
                            <div className="flex items-center gap-1">
                              <span className={`text-[10px] ${i < STARTERS[pos] ? 'font-bold text-green-600' : 'text-[var(--text-sec)]'}`}>{depthLabel(i)}</span>
                              <div className="flex gap-0.5">
                                <button onClick={() => void run(moveInDepthChart(league, user.id, pos, p.id, -1))} disabled={busy || i === 0}
                                  aria-label={`Move ${p.firstName} ${p.lastName} up`} title="Move up" className={move}>▲</button>
                                <button onClick={() => void run(moveInDepthChart(league, user.id, pos, p.id, 1))} disabled={busy || i === players.length - 1}
                                  aria-label={`Move ${p.firstName} ${p.lastName} down`} title="Move down" className={move}>▼</button>
                              </div>
                            </div>
                            <span className={`text-xs font-bold ${ovrTone(scale, p.ratings.overall).text}`}>{p.ratings.overall}</span>
                          </div>
                          <Link href={`/league/player/${p.id}`} draggable={false} className="block text-xs font-semibold transition-colors hover:text-blue-600 sm:truncate">{p.firstName[0]}. {p.lastName}</Link>
                          <div className="mt-0.5 text-[10px] text-[var(--text-sec)] sm:truncate">
                            {p.subPosition ?? p.position} · {classLabel(p.classYear)}{i < dresses ? '' : ' · does not dress'}
                          </div>
                          {!healthy(p) && <div className="text-[10px] text-red-600">{p.injury!.type} ({p.injury!.weeksLeft}w)</div>}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </>
  );
}
