'use client';

import { RosterTables } from '@/components/league/parts';
import { useLeague } from '@/lib/store/leagueStore';

export default function RosterPage() {
  const index = useLeague();
  if (!index) return null;
  const real = index.league.players.filter(p => p.teamId === index.user.id && p.real).length;
  return (
    <>
      <h1 className="mb-1 text-2xl font-extrabold tracking-tight">Roster</h1>
      <p className="mb-4 text-sm text-[var(--text-sec)]">
        Best player first at each position. The top of each list dresses for games. {real} of your 85 players are from the real roster.
      </p>
      <RosterTables index={index} program={index.user} />
    </>
  );
}
