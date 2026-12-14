'use client';

import { useEffect, useMemo, useState } from 'react';
import { usePathname } from 'next/navigation';
import { trackEvent } from '@bs/core/analytics/track';
import { useGameStore } from '@/lib/engine/store';
import { useMomentQueue } from '@/lib/engine/momentQueue';
import { boardWords, farewellSummary } from '@/lib/engine/farewell';
import { playSting } from '@/lib/engine/momentSounds';
import { PlayerAvatar } from '@/components/ui/PlayerAvatar';
import { RetiredNumbersRow } from '@/components/game/RetiredNumbers';

const AWARD_SHORT: Record<string, string> = {
  'Offensive POY': 'Offensive Player of the Year',
  'Defensive POY': 'Defensive Player of the Year',
  'Offensive ROY': 'Offensive Rookie of the Year',
  'Defensive ROY': 'Defensive Rookie of the Year',
};

/** "MVP (2028, 2029)" from a list of single awards. */
function groupAwards(awards: { award: string; season: number }[]): string[] {
  const by = new Map<string, number[]>();
  for (const a of awards) by.set(a.award, [...(by.get(a.award) ?? []), a.season]);
  return [...by.entries()].map(([award, seasons]) =>
    `${AWARD_SHORT[award] ?? award} (${seasons.sort((x, y) => x - y).join(', ')})`);
}

/**
 * The farewell for a franchise great who just retired off the user's team:
 * his time with the team, then a choice to retire his number. Choosing to
 * shows the number going up with the team's other retired numbers. One
 * player at a time; it waits for the moment queue to finish first.
 */
export function FarewellScreen() {
  const pathname = usePathname();
  const pending = useGameStore(s => s.pendingFarewells);
  const season = useGameStore(s => s.season);
  const players = useGameStore(s => s.players);
  const teams = useGameStore(s => s.teams);
  const champions = useGameStore(s => s.champions);
  const userTeamId = useGameStore(s => s.userTeamId);
  const soundOn = useGameStore(s => s.leagueSettings?.celebrationSound !== false);
  const momentsBusy = useMomentQueue(s => s.run !== null || s.pending.length > 0);
  const [ceremony, setCeremony] = useState<{ playerId: string; number: number } | null>(null);
  const [error, setError] = useState('');

  const playerId = pending?.[0] ?? null;
  const team = teams.find(t => t.id === userTeamId);
  const summary = useMemo(
    () => (playerId && userTeamId ? farewellSummary({ season, players, teams, champions }, playerId, userTeamId) : null),
    [playerId, userTeamId, season, players, teams, champions],
  );
  const player = playerId ? players.find(p => p.id === playerId) : null;
  const hidden = momentsBusy || pathname.startsWith('/game/');
  const showing = !!playerId && !hidden;

  // A farewell that no longer makes sense (the user switched teams, the player is gone) is dropped quietly.
  useEffect(() => {
    if (playerId && (!summary || !team)) useGameStore.getState().dismissFarewell(playerId);
  }, [playerId, summary, team]);

  useEffect(() => {
    if (!showing || !summary) return;
    trackEvent('farewell_shown', { seasons: summary.seasons, reasons: summary.reasons.length, rings: summary.rings.length });
    // Once per player; the summary doesn't change under the screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showing, playerId]);

  if (!showing || !summary || !team || !player) return null;

  const close = () => {
    setCeremony(null);
    setError('');
    useGameStore.getState().dismissFarewell(summary.playerId);
  };
  const retire = () => {
    const err = useGameStore.getState().retireJerseyNumber(summary.playerId);
    if (err) { setError(err); return; }
    trackEvent('jersey_retired', { source: 'farewell' });
    if (soundOn) playSting('big');
    setCeremony({ playerId: summary.playerId, number: summary.jerseyNumber! });
  };

  const ink = '#fff';
  const header = { background: team.primaryColor || '#1e3a8a', color: ink, borderBottom: `6px solid ${team.secondaryColor || '#f59e0b'}` };
  const awards = groupAwards(summary.awards);
  const years = summary.firstSeason && summary.lastSeason
    ? (summary.firstSeason === summary.lastSeason ? `${summary.firstSeason}` : `${summary.firstSeason} to ${summary.lastSeason}`)
    : null;

  if (ceremony && ceremony.playerId === summary.playerId) {
    const othersUp = Math.max(0, (team.retiredNumbers?.length ?? 1) - 1);
    return (
      <div role="dialog" aria-modal="true" aria-label={`Number ${ceremony.number} retired`} className="fixed inset-0 z-[9989] overflow-y-auto bg-white">
        <div className="min-h-full flex flex-col">
          <div className="px-6 pt-10 pb-8 text-center" style={header}>
            <div className="text-sm font-black uppercase tracking-[0.3em] opacity-85">{team.city} {team.name}</div>
            <h1 className="font-display mt-1 text-4xl leading-none">No. {ceremony.number} is retired</h1>
            <div className="mt-3 text-base font-bold opacity-90">No {team.name} player will wear it again.</div>
          </div>
          <div className="flex-1 w-full max-w-md mx-auto px-5 py-8 space-y-6">
            <div className="rounded-xl border border-[var(--border)] bg-slate-50 px-3 pt-0 pb-6">
              <div className="mb-4 h-2 rounded-b bg-slate-300" />
              <RetiredNumbersRow team={team} raiseNumber={ceremony.number} />
            </div>
            <p className="text-center text-sm text-[var(--text-sec)]">
              {othersUp === 0
                ? `It is the first number the ${team.name} have retired.`
                : `It hangs beside the ${othersUp === 1 ? 'one other number' : `${othersUp} other numbers`} the ${team.name} have retired.`}
              {' '}You can see {othersUp === 0 ? 'it' : 'them'} on the team page.
            </p>
            <button type="button" onClick={close} className="w-full rounded-lg px-4 py-3 text-sm font-bold active:scale-[0.98] transition-transform" style={{ background: header.background, color: ink }}>
              Done
            </button>
          </div>
        </div>
      </div>
    );
  }

  const canRetire = summary.jerseyNumber != null && !summary.numberRetired;

  return (
    <div role="dialog" aria-modal="true" aria-label={`${summary.name} retires`} className="fixed inset-0 z-[9989] overflow-y-auto bg-white">
      <div className="min-h-full flex flex-col">
        <div className="px-6 pt-8 pb-7 text-center" style={header}>
          <div className="text-sm font-black uppercase tracking-[0.3em] opacity-85">Farewell</div>
          <div className="moment-pop mt-3 flex justify-center">
            <PlayerAvatar player={player} size="lg" teamColor={team.primaryColor ?? '#374151'} />
          </div>
          <h1 className="font-display mt-3 text-4xl leading-none">{summary.name}</h1>
          <div className="mt-2 text-base font-bold opacity-90">
            {summary.position}{summary.jerseyNumber != null ? ` · #${summary.jerseyNumber}` : ''} · retires at {summary.age}
          </div>
          {summary.reasons.length > 0 && (
            <div className="mt-3 flex flex-wrap justify-center gap-1.5">
              {summary.reasons.map(r => (
                <span key={r} className="rounded-full bg-white/20 px-2.5 py-1 text-xs font-bold">{r}</span>
              ))}
            </div>
          )}
        </div>

        <div className="flex-1 w-full max-w-md mx-auto px-5 py-6 space-y-4">
          <section className="rounded-xl border border-[var(--border)] px-4 py-3">
            <h2 className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-sec)]">With the {team.name}{years ? ` · ${years}` : ''}</h2>
            <div className="mt-1 text-lg font-black text-[var(--text)]">{summary.careerLine ?? `${summary.games} games`}</div>
            <div className="text-sm text-[var(--text-sec)]">
              {summary.games} games{summary.lineIsPartial ? '. Seasons from before you took over are not counted.' : ''}
            </div>
          </section>

          {summary.bestSeason && (
            <section className="rounded-xl border border-[var(--border)] px-4 py-3">
              <h2 className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-sec)]">Best season · {summary.bestSeason.season}</h2>
              <div className="mt-1 text-base font-bold text-[var(--text)]">{summary.bestSeason.line}</div>
            </section>
          )}

          {(summary.rings.length > 0 || awards.length > 0 || summary.boards.length > 0) && (
            <section className="rounded-xl border border-[var(--border)] px-4 py-3">
              <h2 className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-sec)]">Honors</h2>
              <ul className="mt-1.5 space-y-1 text-sm text-[var(--text)]">
                {summary.rings.length > 0 && (
                  <li><span aria-hidden>💍</span> Champion ({summary.rings.join(', ')})</li>
                )}
                {awards.map(a => <li key={a}><span aria-hidden>🏅</span> {a}</li>)}
                {summary.boards.map(b => (
                  <li key={b.label}>
                    <span aria-hidden>📈</span> {b.rank === 1 ? 'Franchise leader' : `No. ${b.rank} in franchise history`} in {boardWords(b.label)} ({b.value.toLocaleString('en-US')})
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="space-y-2 pt-1">
            {canRetire ? (
              <button type="button" onClick={retire} className="w-full rounded-lg px-4 py-3 text-sm font-bold active:scale-[0.98] transition-transform" style={{ background: header.background, color: ink }}>
                Retire his number {summary.jerseyNumber}
              </button>
            ) : summary.numberRetired ? (
              <p className="text-center text-sm font-semibold text-[var(--text-sec)]">No. {summary.jerseyNumber} is already retired by the {team.name}.</p>
            ) : null}
            {error && <p className="text-center text-xs text-red-600">{error}</p>}
            <button type="button" onClick={close} className="w-full rounded-lg border border-[var(--border)] bg-white px-4 py-3 text-sm font-bold text-[var(--text)] hover:bg-gray-50">
              {canRetire ? 'Not now' : 'Continue'}
            </button>
            {canRetire && <p className="text-center text-[11px] text-[var(--text-sec)]">You can still retire it later from his player page.</p>}
          </div>
        </div>
      </div>
    </div>
  );
}
