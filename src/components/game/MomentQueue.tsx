'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { trackEvent } from '@bs/core/analytics/track';
import { Confetti } from '@/components/ui/Confetti';
import { ChampionScreen } from './ChampionScreen';
import { useGameStore, whenSaveLoadSettles } from '@/lib/engine/store';
import { momentHasConfetti, type Moment, type MomentKind } from '@/lib/engine/moments';
import { installMomentWatcher, useMomentQueue, watchedGameId, type MomentCard } from '@/lib/engine/momentQueue';
import { playSting, type StingId } from '@/lib/engine/momentSounds';

/** How long a sim has to be quiet before its moments play, so a multi-week
 *  sim (one store update per week) becomes one run. */
const QUIET_MS = 350;
const BANNER_MS = 2000;
const ALSO_MS = 3200;
const BIG_MS = 4500;

const KIND_LABEL: Record<MomentKind, string> = {
  champion: 'Champions',
  walkoff: 'Walk-off',
  comeback: 'Comeback',
  clinch: 'Clinched',
  playoffWin: 'Playoff win',
  record: 'Record',
  upset: 'Upset',
  streak: 'Win streak',
  heartbreak: 'Heartbreaker',
  rivalry: 'Rivalry win',
};

function stingFor(card: MomentCard): StingId {
  if (card.type === 'also') return 'small';
  const m = card.moment;
  if (m.tone === 'sombre') return 'heartbreak';
  if (m.size === 'huge') return 'champion';
  return m.size === 'big' ? 'big' : 'small';
}

function cardKey(card: MomentCard): string {
  return card.type === 'also' ? `also:${card.moments.map(m => m.id).join(',')}` : card.moment.id;
}

/** Cards already announced, so a page change mid-run doesn't replay the sound
 *  or count the card twice. */
const announced = new Set<string>();

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);
  return reduced;
}

/** Counts up to `target` over `ms`; jumps straight there when `animate` is off. */
function useCountUp(target: number, ms: number, animate: boolean): number {
  const [value, setValue] = useState(0);
  useEffect(() => {
    if (!animate) return;
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / ms);
      setValue(Math.round(target * (1 - Math.pow(1 - t, 3))));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms, animate]);
  return animate ? value : target;
}

export function MomentQueue() {
  const run = useMomentQueue(s => s.run);
  const pendingCount = useMomentQueue(s => s.pending.length);
  const pathname = usePathname();
  const onGamePage = !!watchedGameId(pathname ?? '');

  useEffect(() => { installMomentWatcher(useGameStore, whenSaveLoadSettles); }, []);

  // Start a run once the sim has gone quiet. A game being watched has its own
  // ending, so anything else that came out of it waits until the player leaves.
  useEffect(() => {
    if (run || !pendingCount || onGamePage) return;
    const t = setTimeout(() => useMomentQueue.getState().startRun(), QUIET_MS);
    return () => clearTimeout(t);
  }, [run, pendingCount, onGamePage]);

  if (!run) return null;
  const card = run.cards[run.index];
  if (!card) return null;
  return <CardView key={cardKey(card)} card={card} position={run.index + 1} total={run.cards.length} />;
}

function CardView({ card, position, total }: { card: MomentCard; position: number; total: number }) {
  const reduced = useReducedMotion();
  const soundOn = useGameStore(s => s.leagueSettings?.celebrationSound !== false);
  const key = cardKey(card);
  const moment = card.type === 'moment' ? card.moment : null;
  const isBig = !!moment && (moment.size === 'big' || moment.size === 'huge');

  useEffect(() => {
    if (announced.has(key)) return;
    announced.add(key);
    if (soundOn) playSting(stingFor(card));
    for (const m of card.type === 'also' ? card.moments : [card.moment]) {
      trackEvent('moment_shown', { kind: m.kind, size: m.size, source: m.replay ? 'replay' : m.watched ? 'watched' : 'simmed', folded: card.type === 'also' });
      if (m.kind === 'record') trackEvent('record_broken_moment_shown', { size: m.size, folded: card.type === 'also' });
    }
    // Announce once per card; the card and the sound setting don't change under it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const isChampion = moment?.kind === 'champion';
  useEffect(() => {
    // The champion screen stays until the player closes it.
    if (isChampion) return;
    const ms = isBig ? BIG_MS : card.type === 'also' ? ALSO_MS : BANNER_MS;
    const t = setTimeout(() => useMomentQueue.getState().advance(), ms);
    return () => clearTimeout(t);
  }, [key, isBig, isChampion, card.type]);

  const next = () => {
    trackEvent('moment_skipped', { kind: moment?.kind ?? 'also', scope: 'one' });
    useMomentQueue.getState().advance();
  };
  const skipAll = () => {
    trackEvent('moment_skipped', { kind: moment?.kind ?? 'also', scope: 'all', remaining: total - position });
    useMomentQueue.getState().skipAll();
  };

  const skipAllButton = (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); skipAll(); }}
      className="text-xs font-semibold text-[var(--text-sec)] underline underline-offset-2 hover:text-[var(--text)] px-2 py-1"
    >
      Skip all
    </button>
  );
  const counter = total > 1 ? <span className="text-[11px] tabular-nums text-[var(--text-sec)]">{position} of {total}</span> : null;

  if (moment && isChampion) {
    return (
      <ChampionScreen
        source={moment.replay ? 'replay' : moment.watched ? 'watched' : 'simmed'}
        reducedMotion={reduced}
        onClose={() => useMomentQueue.getState().advance()}
      />
    );
  }

  if (moment && isBig) {
    return (
      <>
        {momentHasConfetti(moment) && !reduced && <Confetti duration={moment.size === 'huge' ? 6000 : 3500} />}
        <div
          role="dialog"
          aria-modal="true"
          aria-label={moment.headline}
          className="fixed inset-0 z-[9990] flex items-center justify-center p-4 bg-[var(--bg)]/75 backdrop-blur-sm"
          onClick={next}
        >
          <BigCard moment={moment} reduced={reduced} onContinue={next} footer={<>{counter}{skipAllButton}</>} />
        </div>
      </>
    );
  }

  return (
    <div className="fixed inset-x-0 top-28 z-[9990] flex justify-center px-3 pointer-events-none" role="status" aria-live="polite">
      <div
        onClick={next}
        className={`moment-banner pointer-events-auto w-full max-w-md cursor-pointer rounded-xl border bg-[var(--surface)] shadow-lg overflow-hidden ${
          moment?.tone === 'sombre' ? 'border-slate-300' : 'border-[var(--border)]'
        }`}
      >
        <div className="flex">
          <div className="w-1.5 shrink-0" style={{ background: moment?.tone === 'sombre' ? '#94a3b8' : 'var(--team-primary, #2563eb)' }} />
          <div className="flex-1 min-w-0 px-3 py-2.5">
            {moment ? <BannerBody moment={moment} /> : <AlsoBody moments={card.type === 'also' ? card.moments : []} />}
            <div className="mt-1.5 flex items-center justify-between">
              <span className="text-[11px] text-[var(--text-sec)]">Tap to dismiss</span>
              <span className="flex items-center gap-1">{counter}{skipAllButton}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function AlsoChips({ kinds }: { kinds: MomentKind[] }) {
  if (!kinds.length) return null;
  return (
    <div className="mt-1.5 flex flex-wrap gap-1">
      {kinds.map(k => (
        <span key={k} className="rounded-full bg-[var(--team-primary-light,#eff6ff)] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[var(--text)]">
          {KIND_LABEL[k]}
        </span>
      ))}
    </div>
  );
}

function BannerBody({ moment }: { moment: Moment }) {
  const sombre = moment.tone === 'sombre';
  return (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className={`font-display text-base leading-tight ${sombre ? 'text-[var(--text-sec)]' : 'text-[var(--text)]'}`}>{moment.headline}</div>
        {moment.userScore != null && moment.oppScore != null && (
          <div className={`shrink-0 text-base font-black tabular-nums ${sombre ? 'text-[var(--text-sec)]' : 'text-[var(--text)]'}`}>
            {moment.userScore}-{moment.oppScore}
          </div>
        )}
      </div>
      <div className="mt-0.5 text-xs text-[var(--text-sec)]">{moment.detail}</div>
      <AlsoChips kinds={moment.also} />
    </>
  );
}

function AlsoBody({ moments }: { moments: Moment[] }) {
  const oneWeek = new Set(moments.map(m => Math.floor(m.week))).size <= 1;
  return (
    <>
      <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-sec)]">{oneWeek ? 'Also this week' : 'Also in this stretch'}</div>
      <ul className="mt-1 space-y-0.5">
        {moments.map(m => (
          <li key={m.id} className={`text-sm font-semibold leading-snug ${m.tone === 'sombre' ? 'text-[var(--text-sec)]' : 'text-[var(--text)]'}`}>
            {m.headline}
          </li>
        ))}
      </ul>
    </>
  );
}

function BigCard({ moment, reduced, onContinue, footer }: { moment: Moment; reduced: boolean; onContinue: () => void; footer: React.ReactNode }) {
  const teams = useGameStore(s => s.teams);
  const userTeamId = useGameStore(s => s.userTeamId);
  const user = teams.find(t => t.id === userTeamId);
  const opp = teams.find(t => t.id === moment.opponentId);
  const hasScore = moment.userScore != null && moment.oppScore != null;
  const userScore = useCountUp(moment.userScore ?? 0, 700, !reduced);
  const oppScore = useCountUp(moment.oppScore ?? 0, 700, !reduced);

  return (
    <div
      className="moment-pop w-full max-w-sm overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-2xl"
      onClick={(e) => e.stopPropagation()}
    >
      <div
        className="px-5 py-2 text-center text-xs font-black uppercase tracking-[0.2em]"
        style={{ background: 'var(--team-primary, #2563eb)', color: 'var(--team-text-on-primary, #fff)' }}
      >
        {KIND_LABEL[moment.kind]}
      </div>
      <div className="px-5 pt-5 pb-4 text-center">
        <h2 className="font-display text-2xl leading-tight text-[var(--text)]">{moment.headline}</h2>
        {hasScore && (
          <div className="mt-4 flex items-end justify-center gap-5">
            <div>
              <div className="team-color-text text-5xl font-black tabular-nums leading-none" style={{ color: 'var(--team-primary, #111827)' }}>{userScore}</div>
              <div className="mt-1 text-xs font-bold text-[var(--text-sec)]">{user?.abbreviation ?? 'YOU'}</div>
            </div>
            <div className="pb-5 text-xl text-[var(--text-sec)]">-</div>
            <div>
              <div className="text-5xl font-black tabular-nums leading-none text-slate-400">{oppScore}</div>
              <div className="mt-1 text-xs font-bold text-[var(--text-sec)]">{opp?.abbreviation ?? 'OPP'}</div>
            </div>
          </div>
        )}
        <p className="mt-4 text-sm text-[var(--text-sec)]">{moment.detail}</p>
        <div className="flex justify-center"><AlsoChips kinds={moment.also} /></div>
        <div className="mt-5 flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={onContinue}
            className="w-full rounded-lg px-4 py-2.5 text-sm font-bold active:scale-[0.98] transition-transform"
            style={{ background: 'var(--team-primary, #2563eb)', color: 'var(--team-text-on-primary, #fff)' }}
          >
            Continue
          </button>
          {moment.gameId && moment.hasScoringPlays && (
            <Link
              href={`/game/${encodeURIComponent(moment.gameId)}`}
              onClick={() => {
                trackEvent('moment_watch_drive_clicked', { kind: moment.kind });
                useMomentQueue.getState().skipAll();
              }}
              className="text-sm font-semibold underline underline-offset-2"
              style={{ color: 'var(--accent, #2563eb)' }}
            >
              See how it happened
            </Link>
          )}
        </div>
        <div className="mt-2 flex items-center justify-center gap-1">{footer}</div>
      </div>
    </div>
  );
}
