'use client';

import Link from 'next/link';
import { useState } from 'react';
import { LiveGame } from '@/components/live/LiveGame';
import { liveGameSetup } from '@/lib/league/liveGame';
import { useLeague, type LeagueView } from '@/lib/store/leagueStore';

/** The game is fixed when the page opens: recording it moves the league on a week, and the page must not follow. */
function Live({ index }: { index: LeagueView }) {
  const [opening] = useState(() => ({ league: index.league, setup: liveGameSetup(index.league) }));
  const { league, setup } = opening;
  if (!setup) {
    return (
      <div className="space-y-2 text-sm">
        <h1 className="text-2xl font-black font-display tracking-tight leading-tight">No game to play live</h1>
        <p className="text-[var(--text-sec)]">
          Your next regular-season game can be played live. This week is open, or the regular season is over: postseason games are simulated.
        </p>
        <Link href="/league" className="font-semibold text-blue-600 hover:underline">Back to the dashboard</Link>
      </div>
    );
  }
  return <LiveGame setup={setup} seed={league.meta.seed} league={league} />;
}

export default function LivePage() {
  const index = useLeague();
  if (!index) return null;
  return <Live index={index} />;
}
