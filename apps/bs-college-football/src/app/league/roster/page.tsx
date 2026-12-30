'use client';

import { useMemo } from 'react';
import { RosterTables } from '@/components/league/parts';
import { ratingScale } from '@/lib/league/standing';
import { useLeague } from '@/lib/store/leagueStore';

export default function RosterPage() {
  const index = useLeague();
  const scale = useMemo(() => (index ? ratingScale(index.league.players) : null), [index]);
  if (!index || !scale) return null;
  const real = index.league.players.filter(p => p.teamId === index.user.id && p.real).length;
  return (
    <>
      <h1 className="mb-1 text-2xl font-extrabold tracking-tight">Roster</h1>
      <p className="mb-4 text-sm text-[var(--text-sec)]">
        Best player first at each position. The top of each list dresses for games. {real} of your 85 players are from the real roster.
      </p>
      <p className="mb-4 rounded-lg border px-3 py-2 text-sm" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}>
        <b>How to read OVR:</b> college ratings run lower than the pros. Across the country the best 1% of players are {scale.top1} or better,
        the best 10% are {scale.top10} or better, and the middle player is {scale.median}. Open a player to see his national standing.
      </p>
      <RosterTables index={index} program={index.user} />
    </>
  );
}
