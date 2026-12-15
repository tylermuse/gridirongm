'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { trackEvent } from '@bs/core/analytics/track';
import { useGameStore } from '@/lib/engine/store';
import { hofWait, isYourGuy, HOF_CLASS_MAX } from '@/lib/engine/hallOfFame';
import { GameShell } from '@/components/game/GameShell';
import { PlayerModal } from '@/components/game/PlayerModal';
import { EmptyState } from '@/components/ui/EmptyState';
import { PlayerAvatar } from '@/components/ui/PlayerAvatar';

export default function HallOfFamePage() {
  const hall = useGameStore(s => s.hallOfFame);
  const players = useGameStore(s => s.players);
  const teams = useGameStore(s => s.teams);
  const userTeamId = useGameStore(s => s.userTeamId);
  const seasonsPlayed = useGameStore(s => s.seasonHistory.length);
  const [teamFilter, setTeamFilter] = useState<string>('all');
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null);

  const entries = useMemo(() => hall ?? [], [hall]);
  useEffect(() => {
    trackEvent('hof_page_viewed', { members: entries.length });
    // Once per visit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const playerById = useMemo(() => new Map(players.map(p => [p.id, p])), [players]);
  const teamsInHall = useMemo(() => {
    const ids = new Set(entries.flatMap(e => e.teams));
    return teams.filter(t => ids.has(t.id)).sort((a, b) => `${a.city} ${a.name}`.localeCompare(`${b.city} ${b.name}`));
  }, [entries, teams]);
  const shown = teamFilter === 'all' ? entries : entries.filter(e => e.teams.includes(teamFilter));
  const classes = useMemo(() => {
    const by = new Map<number, typeof shown>();
    for (const e of shown) by.set(e.inductedSeason, [...(by.get(e.inductedSeason) ?? []), e]);
    return [...by.entries()].sort((a, b) => b[0] - a[0]);
  }, [shown]);
  const abbr = (id: string) => teams.find(t => t.id === id)?.abbreviation ?? '';
  const userTeam = teams.find(t => t.id === userTeamId);
  const wait = hofWait(seasonsPlayed);

  return (
    <GameShell>
      <div className="max-w-4xl mx-auto">
        <div className="mb-1 text-sm"><Link href="/history" className="text-blue-600 hover:underline">← History</Link></div>
        <h2 className="text-2xl font-black mb-1"><span aria-hidden>🏛️</span> Hall of Fame</h2>
        <p className="text-[var(--text-sec)] text-sm mb-5">
          {entries.length} member{entries.length === 1 ? '' : 's'}. A class of up to {HOF_CLASS_MAX} goes in each offseason, from players who have been retired for at least {wait === 1 ? 'a season' : `${wait} seasons`}.
        </p>

        {entries.length === 0 ? (
          <EmptyState
            icon="🏛️"
            title="Nobody is in yet"
            description="The first class goes in the offseason after a great player has been retired for a full season. Careers are judged on stats, awards and titles."
          />
        ) : (
          <>
            {teamsInHall.length > 1 && (
              <label className="mb-5 flex items-center gap-2 text-sm text-[var(--text-sec)]">
                Team
                <select
                  value={teamFilter}
                  onChange={e => setTeamFilter(e.target.value)}
                  className="rounded-lg border border-[var(--border)] bg-white px-2.5 py-1.5 text-sm text-[var(--text)]"
                >
                  <option value="all">All teams</option>
                  {teamsInHall.map(t => <option key={t.id} value={t.id}>{t.city} {t.name}</option>)}
                </select>
              </label>
            )}

            <div className="space-y-6">
              {classes.map(([season, list]) => (
                <section key={season}>
                  <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]">Class of {season}</h3>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {[...list].sort((a, b) => b.score - a.score).map(e => {
                      const player = playerById.get(e.playerId);
                      const mine = isYourGuy(e, player, userTeamId);
                      const teamLine = e.teams.map(abbr).filter(Boolean).join(' · ');
                      return (
                        <div key={e.playerId} className={`rounded-xl bg-[var(--surface)] p-4 ${mine ? 'border-2' : 'border border-[var(--border)]'}`} style={mine ? { borderColor: userTeam?.primaryColor ?? '#b45309' } : undefined}>
                          <button type="button" onClick={() => setSelectedPlayerId(e.playerId)} className="flex w-full items-center gap-3 text-left">
                            {player && <PlayerAvatar player={player} size="md" teamColor={teams.find(t => t.id === e.teams[0])?.primaryColor ?? '#374151'} />}
                            <span className="min-w-0">
                              <span className="block text-base font-black leading-tight text-[var(--text)] hover:underline">{e.name}</span>
                              <span className="block text-sm text-[var(--text-sec)]">{e.position}{teamLine ? ` · ${teamLine}` : ''}</span>
                            </span>
                            {mine && (
                              <span className="ml-auto shrink-0 rounded-full px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-white" style={{ background: userTeam?.primaryColor ?? '#b45309' }}>
                                Your guy
                              </span>
                            )}
                          </button>
                          <ul className="mt-2.5 flex flex-wrap gap-1.5">
                            {e.highlights.map(h => (
                              <li key={h} className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">{h}</li>
                            ))}
                          </ul>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}
              {classes.length === 0 && <p className="text-sm text-[var(--text-sec)]">No Hall of Famers played for this team.</p>}
            </div>
          </>
        )}
      </div>
      {selectedPlayerId && <PlayerModal playerId={selectedPlayerId} onClose={() => setSelectedPlayerId(null)} />}
    </GameShell>
  );
}
