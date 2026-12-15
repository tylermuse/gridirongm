'use client';

import { useEffect, useMemo } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { trackEvent } from '@bs/core/analytics/track';
import { useGameStore } from '@/lib/engine/store';
import { useMomentQueue } from '@/lib/engine/momentQueue';
import { isYourGuy } from '@/lib/engine/hallOfFame';
import { PlayerAvatar } from '@/components/ui/PlayerAvatar';

/**
 * The offseason's Hall of Fame class, shown once when the new season opens.
 * Players who played for the user's team, or were drafted by it, are picked
 * out. It waits for moments and farewells to finish first.
 */
export function HofClassScreen() {
  const pathname = usePathname();
  const pending = useGameStore(s => s.pendingHofClass);
  const hall = useGameStore(s => s.hallOfFame);
  const players = useGameStore(s => s.players);
  const teams = useGameStore(s => s.teams);
  const userTeamId = useGameStore(s => s.userTeamId);
  const farewellsWaiting = useGameStore(s => (s.pendingFarewells?.length ?? 0) > 0);
  const momentsBusy = useMomentQueue(s => s.run !== null || s.pending.length > 0);

  const cls = useMemo(
    () => (pending == null ? [] : (hall ?? []).filter(e => e.inductedSeason === pending)),
    [pending, hall],
  );
  const hidden = momentsBusy || farewellsWaiting || pathname.startsWith('/game/') || pathname === '/hall-of-fame';
  const showing = pending != null && cls.length > 0 && !hidden;
  const userTeam = teams.find(t => t.id === userTeamId);

  // A class with nobody in it (an old flag, a different league) is cleared quietly.
  useEffect(() => {
    if (pending != null && cls.length === 0) useGameStore.getState().dismissHofClass();
  }, [pending, cls.length]);

  const yours = useMemo(
    () => new Set(cls.filter(e => isYourGuy(e, players.find(p => p.id === e.playerId), userTeamId)).map(e => e.playerId)),
    [cls, players, userTeamId],
  );

  useEffect(() => {
    if (!showing) return;
    trackEvent('hof_class_viewed', { season: pending, size: cls.length, yours: yours.size });
    // Once per class.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showing, pending]);

  if (!showing) return null;

  const close = () => useGameStore.getState().dismissHofClass();
  const abbr = (id: string) => teams.find(t => t.id === id)?.abbreviation ?? '';
  // Your guys first, then by score.
  const ordered = [...cls].sort((a, b) => Number(yours.has(b.playerId)) - Number(yours.has(a.playerId)) || b.score - a.score);

  return (
    <div role="dialog" aria-modal="true" aria-label={`Hall of Fame Class of ${pending}`} className="fixed inset-0 z-[9988] overflow-y-auto bg-white">
      <div className="min-h-full flex flex-col">
        <div className="px-6 pt-9 pb-7 text-center bg-amber-50 border-b-4 border-amber-400 text-amber-950">
          <div className="moment-pop text-5xl leading-none" aria-hidden>🏛️</div>
          <div className="mt-3 text-sm font-black uppercase tracking-[0.3em] text-amber-700">Hall of Fame</div>
          <h1 className="font-display mt-1 text-4xl leading-none">Class of {pending}</h1>
          <div className="mt-2 text-base font-bold text-amber-800">
            {cls.length === 1 ? 'One player goes in this year.' : `${cls.length} players go in this year.`}
            {yours.size > 0 && userTeam ? ` ${yours.size === 1 ? 'One of them is' : `${yours.size} of them are`} yours.` : ''}
          </div>
        </div>

        <div className="flex-1 w-full max-w-md mx-auto px-5 py-6 space-y-3">
          {ordered.map(e => {
            const player = players.find(p => p.id === e.playerId);
            const mine = yours.has(e.playerId);
            const teamLine = e.teams.map(abbr).filter(Boolean).join(' · ');
            return (
              <section
                key={e.playerId}
                className={`rounded-xl border px-4 py-3 ${mine ? 'border-2 bg-amber-50/60' : 'border-[var(--border)]'}`}
                style={mine ? { borderColor: userTeam?.primaryColor ?? '#b45309' } : undefined}
              >
                {mine && (
                  <div className="mb-2 inline-block rounded-full px-2.5 py-0.5 text-[11px] font-black uppercase tracking-wider text-white" style={{ background: userTeam?.primaryColor ?? '#b45309' }}>
                    Your guy
                  </div>
                )}
                <div className="flex items-center gap-3">
                  {player && <PlayerAvatar player={player} size="md" teamColor={teams.find(t => t.id === e.teams[0])?.primaryColor ?? '#374151'} />}
                  <div className="min-w-0">
                    <div className="text-lg font-black leading-tight text-[var(--text)]">{e.name}</div>
                    <div className="text-sm text-[var(--text-sec)]">{e.position}{teamLine ? ` · ${teamLine}` : ''}</div>
                  </div>
                </div>
                <ul className="mt-2 flex flex-wrap gap-1.5">
                  {e.highlights.map(h => (
                    <li key={h} className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">{h}</li>
                  ))}
                </ul>
              </section>
            );
          })}

          <div className="space-y-2 pt-2">
            <button type="button" onClick={close} className="w-full rounded-lg bg-amber-500 px-4 py-3 text-sm font-bold text-amber-950 hover:bg-amber-400 active:scale-[0.98] transition-transform">
              Continue
            </button>
            <Link href="/hall-of-fame" onClick={close} className="block w-full rounded-lg border border-[var(--border)] bg-white px-4 py-3 text-center text-sm font-bold text-[var(--text)] hover:bg-gray-50">
              See the whole Hall of Fame
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
