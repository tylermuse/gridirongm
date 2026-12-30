'use client';

import { useMemo } from 'react';
import { RosterComposition, RosterTables, TeamHeader } from '@/components/league/parts';
import { ratingScale } from '@/lib/league/standing';
import { useLeague } from '@/lib/store/leagueStore';

export default function RosterPage() {
  const index = useLeague();
  const scale = useMemo(() => (index ? ratingScale(index.league.players) : null), [index]);
  if (!index || !scale) return null;
  const mine = index.league.players.filter(p => p.teamId === index.user.id);
  const real = mine.filter(p => p.real).length;
  return (
    <>
      <TeamHeader program={index.user} tab="roster" meta={<><span>{mine.length} players</span><span>{real} from the real roster</span></>} />
      <RosterComposition program={index.user} />
      <p className="mb-3 text-xs text-[var(--text-sec)]">
        <b className="text-[var(--text)]">How to read OVR:</b> college ratings run lower than the pros. Across the country the best 1% of players are{' '}
        <b className="text-green-600">{scale.top1} or better</b>, the best 10% are <b className="text-blue-600">{scale.top10} or better</b>, and the middle player is{' '}
        <b className="text-amber-600">{scale.median}</b>. Open a player to see his national standing.
      </p>
      <RosterTables index={index} program={index.user} />
    </>
  );
}
