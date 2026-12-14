'use client';

import { useMemo } from 'react';
import { useGameStore } from '@/lib/engine/store';
import { arcContext, playerArcs, type Arc, type ArcContext, type ArcState } from '@/lib/engine/playerArcs';
import type { Player } from '@/types';

/**
 * The league-wide half of the arc maths (position ranks, rookie races,
 * starters), worked out once per render of a page and shared by its rows.
 */
export function useArcs(): { state: ArcState; context: ArcContext; arcsFor: (p: Player) => Arc[] } {
  const season = useGameStore(s => s.season);
  const phase = useGameStore(s => s.phase);
  const players = useGameStore(s => s.players);
  const teams = useGameStore(s => s.teams);
  return useMemo(() => {
    const state: ArcState = { season, phase, players, teams };
    const context = arcContext(state);
    return { state, context, arcsFor: (p: Player) => playerArcs(p, state, context) };
  }, [season, phase, players, teams]);
}

/**
 * Arc tags for one player. `compact` is for table rows: small pills, the
 * label hidden on phones (the emoji stays), the reason in the tooltip.
 * Otherwise each tag is a pill with its reason written out beside it.
 */
export function ArcPills({ arcs, compact = false, max }: { arcs: Arc[]; compact?: boolean; max?: number }) {
  if (!arcs.length) return null;
  const shown = max ? arcs.slice(0, max) : arcs;

  if (compact) {
    return (
      <span className="inline-flex shrink-0 items-center gap-1">
        {shown.map(a => (
          <span
            key={a.kind}
            title={`${a.label}: ${a.detail}`}
            aria-label={`${a.label}: ${a.detail}`}
            className={`inline-flex items-center gap-0.5 whitespace-nowrap rounded px-1 py-0.5 text-[9px] font-bold ${a.className}`}
          >
            <span aria-hidden>{a.emoji}</span>
            <span className="hidden sm:inline">{a.label}</span>
          </span>
        ))}
      </span>
    );
  }

  return (
    <ul className="space-y-1">
      {shown.map(a => (
        <li key={a.kind} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
          <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 font-bold ${a.className}`}>
            <span aria-hidden>{a.emoji}</span>{a.label}
          </span>
          <span className="text-[var(--text-sec)]">{a.detail}</span>
        </li>
      ))}
    </ul>
  );
}
