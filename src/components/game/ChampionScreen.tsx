'use client';

import { useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { trackEvent } from '@bs/core/analytics/track';
import { Confetti } from '@/components/ui/Confetti';
import { useGameStore } from '@/lib/engine/store';
import { buildChampionSummary, pathLine } from '@/lib/engine/championSummary';
import { championPalette, shareChampionCard, trophyDataUrl } from '@/lib/championShareImage';

/**
 * The full-screen title celebration. Plays once when the user's team wins the
 * championship, whether the final was watched or simmed, and again on request
 * from the playoffs page.
 */
export function ChampionScreen({ source, reducedMotion, onClose }: {
  source: 'watched' | 'simmed' | 'replay';
  reducedMotion: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const season = useGameStore(s => s.season);
  const userTeamId = useGameStore(s => s.userTeamId);
  const teams = useGameStore(s => s.teams);
  const players = useGameStore(s => s.players);
  const schedule = useGameStore(s => s.schedule);
  const playoffBracket = useGameStore(s => s.playoffBracket);
  const champions = useGameStore(s => s.champions);
  const finalsMvpPlayerId = useGameStore(s => s.finalsMvpPlayerId);
  const summary = useMemo(
    () => buildChampionSummary({ season, userTeamId, teams, players, schedule, playoffBracket, champions, finalsMvpPlayerId }),
    [season, userTeamId, teams, players, schedule, playoffBracket, champions, finalsMvpPlayerId],
  );
  const [shareState, setShareState] = useState<'idle' | 'working' | 'saved' | 'failed'>('idle');

  const titleCount = summary?.titleCount ?? 0;
  useEffect(() => {
    if (!summary) { onClose(); return; }
    trackEvent('champion_screen_shown', { source, titleCount });
    // Once per showing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!summary) return null;
  const { bg, ink, accent } = championPalette(summary);

  const share = async () => {
    setShareState('working');
    const result = await shareChampionCard(summary);
    if (result !== 'cancelled') trackEvent('champion_shared', { method: result, source });
    setShareState(result === 'failed' ? 'failed' : result === 'download' ? 'saved' : 'idle');
  };
  const done = () => {
    onClose();
    // The owner's message is on the playoffs page.
    if (pathname !== '/playoffs') router.push('/playoffs');
  };

  return (
    <>
      {!reducedMotion && <Confetti duration={6000} />}
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${summary.season} champions`}
        className="fixed inset-0 z-[9990] overflow-y-auto bg-white"
      >
        <div className="min-h-full flex flex-col">
          <div className="px-6 pt-10 pb-8 text-center" style={{ background: bg, color: ink, borderBottom: `6px solid ${accent}` }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={trophyDataUrl()} alt="" width={96} height={112} className="moment-pop mx-auto h-28 w-24" />
            <div className="mt-4 text-sm font-black uppercase tracking-[0.3em] opacity-85">{summary.season} Champions</div>
            <h1 className="font-display mt-1 text-4xl sm:text-5xl leading-none">{summary.city} {summary.name}</h1>
            <div className="mt-3 text-base font-bold opacity-90">{summary.record} · {summary.titleLine}</div>
          </div>

          <div className="flex-1 w-full max-w-md mx-auto px-5 py-6 space-y-5">
            {summary.path.length > 0 && (
              <section>
                <h2 className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-sec)] mb-2">The road</h2>
                <ul className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)]">
                  {summary.path.map(step => (
                    <li key={step.round} className="flex items-center justify-between px-4 py-2.5 text-sm">
                      <span className="font-semibold text-[var(--text-sec)]">{step.label}</span>
                      <span className={`font-bold tabular-nums ${step.bye ? 'text-[var(--text-sec)]' : 'text-[var(--text)]'}`}>{pathLine(step)}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {summary.mvp && (
              <section className="rounded-xl border border-[var(--border)] px-4 py-3">
                <h2 className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-sec)]">Championship MVP</h2>
                <div className="mt-1 text-lg font-black text-[var(--text)]">
                  <span className="text-[var(--text-sec)] font-bold text-sm mr-1.5">{summary.mvp.position}</span>
                  {summary.mvp.name}
                </div>
                {summary.mvp.line && <div className="text-sm text-[var(--text-sec)]">{summary.mvp.line}</div>}
              </section>
            )}

            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={share}
                disabled={shareState === 'working'}
                className="w-full rounded-lg px-4 py-3 text-sm font-bold active:scale-[0.98] transition-transform disabled:opacity-60"
                style={{ background: bg, color: ink }}
              >
                {shareState === 'working' ? 'Making your image…' : 'Share the title'}
              </button>
              {shareState === 'saved' && <p className="text-center text-xs text-[var(--text-sec)]">Image saved to your downloads.</p>}
              {shareState === 'failed' && <p className="text-center text-xs text-red-600">Couldn&apos;t make the image on this browser.</p>}
              <button
                type="button"
                onClick={done}
                className="w-full rounded-lg border border-[var(--border)] bg-white px-4 py-3 text-sm font-bold text-[var(--text)] hover:bg-gray-50"
              >
                Continue
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
