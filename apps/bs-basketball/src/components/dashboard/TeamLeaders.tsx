'use client';

import { useMemo, useState } from 'react';
import { Card } from '@/components/ui/Card';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { PlayerModal } from '@/components/modals/PlayerModal';
import { teamLeaders } from '@/lib/dashboard/leaders';
import { ordinal } from '@/lib/stats/leagueRank';
import { STATS_START_COPY, sinceDayNote, teamStatBasis } from '@/lib/stats/statBasis';
import type { BasketballTeam } from '@bs/sport-basketball';
import type { BaseLeagueState } from '@bs/core/adapter';
import type { BasketballRatings, BasketballStats } from '@bs/sport-basketball';

type LeagueState = BaseLeagueState<BasketballRatings, BasketballStats>;

/**
 * Team Leaders dashboard card (spec 2.3) — the user team's leader in each
 * headline category with an Age·OVR·POT meta line. Renders nothing before any
 * games are played.
 */
export function TeamLeaders({ league, team }: { league: LeagueState; team: BasketballTeam }) {
  const leaders = useMemo(() => teamLeaders(league, team), [league, team]);
  // Player lines only exist for games that have box scores. In a real-season
  // league that is the games since you took over, so label the basis.
  const since = useMemo(() => sinceDayNote(teamStatBasis(league, team.id)), [league, team.id]);
  const [modalPlayerId, setModalPlayerId] = useState<string | null>(null);
  return (
    <Card className="mb-6">
      <SectionHeader title="Team Leaders" icon="⭐" action={{ label: 'Stats →', href: '/stats' }} />
      {/* Keep the card before tip-off (football does) so the dashboard
          doesn't reflow after the first sim. */}
      {since && leaders.length > 0 && (
        <p className="text-[11px] text-[var(--text-sec)] -mt-2 mb-3">{since}</p>
      )}
      {leaders.length === 0 && (
        <div className="text-sm text-[var(--text-sec)] text-center py-4">{STATS_START_COPY}</div>
      )}
      <div className="grid sm:grid-cols-2 gap-2">
        {leaders.map(l => (
          <button
            key={l.category}
            onClick={() => setModalPlayerId(l.player.id)}
            className="flex items-center gap-3 rounded-lg p-2.5 text-left bg-[var(--surface-2)] hover:bg-[var(--border)] transition-colors"
          >
            <div className="min-w-0 flex-1">
              <div className="text-[10px] uppercase tracking-widest text-[var(--text-sec)]">{l.category}</div>
              <div className="font-bold truncate">{l.player.firstName} {l.player.lastName}</div>
              <div className="text-[11px] text-[var(--text-sec)] truncate">{l.meta}</div>
            </div>
            <div className="text-right shrink-0">
              <div className="text-xl font-black tabular-nums" style={{ color: 'var(--accent)' }}>{l.value.toFixed(1)}</div>
              <div className="text-[10px] uppercase tracking-wide text-[var(--text-sec)]">
                {l.unit}{l.rank ? <span className="normal-case"> · {ordinal(l.rank)}</span> : null}
              </div>
            </div>
          </button>
        ))}
      </div>
      <PlayerModal playerId={modalPlayerId} onClose={() => setModalPlayerId(null)} />
    </Card>
  );
}
