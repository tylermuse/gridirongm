'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useGameStore } from '@/lib/engine/store';
import { useBoothStore, boothEpisodeKey, boothMomentKey } from '@/lib/engine/boothStore';
import { detectNarrativeMoment, type FetchOptions, type NarrativeMoment } from '@/lib/engine/aiSpotlight';
import { generateTeamSpotlight } from '@/lib/engine/debate';
import { shouldShowSpotlightPopup } from '@/lib/engine/spotlightAccess';
import { useSubscription } from '@/components/providers/SubscriptionProvider';
import { Avatar, BoothPanel, type OnAirInfo } from './SpotlightCallIn';

/**
 * The Booth on every in-game screen: the docked panel plus the floating
 * launcher in the bottom-right corner (which replaces the feedback bubble
 * on game screens).
 *
 * The launcher is also where new Team Spotlight episodes are announced (it
 * replaced the old SpotlightPopup): at narrative moments a callout slides
 * out above it once with Watch / Call in, and a dot stays on the launcher
 * until the Booth is opened. Inside, the episode is pinned as the On Air card.
 *
 * Builds the hosts' grounding straight from the game store so it works on
 * any page, not just the dashboard that renders the Team Spotlight.
 */

const MOMENT_LABEL: Record<NarrativeMoment, string | null> = {
  preseason: 'Season preview',
  tradeDeadline: 'Trade deadline',
  playoffsStart: 'Playoffs',
  seasonOver: 'Season review',
  weekly: null,
};

export function GlobalBooth() {
  const router = useRouter();
  const pathname = usePathname();
  const open = useBoothStore(s => s.open);
  const setOpen = useBoothStore(s => s.setOpen);
  const setMounted = useBoothStore(s => s.setMounted);
  const publishedEpisode = useBoothStore(s => s.episode);
  const publishedFor = useBoothStore(s => s.episodeFor);
  const seen = useBoothStore(s => s.seen);
  const markSeen = useBoothStore(s => s.markSeen);
  const { hasFeature, loading: subLoading } = useSubscription();
  const isPremium = subLoading || hasFeature('ai_commentary');

  const {
    teams, players, userTeamId, season, week, phase, newsItems, draftResults,
    playoffBracket, playoffSeeds, champions, finalsMvpPlayerId, freeAgents, faDay, leagueSettings, seasonHistory,
  } = useGameStore();
  const team = teams.find(t => t.id === userTeamId);

  useEffect(() => {
    setMounted(true);
    return () => setMounted(false);
  }, [setMounted]);

  const tradeDeadlineWeek = leagueSettings?.tradeDeadlineWeek ?? 12;
  const narrative = team
    ? detectNarrativeMoment(phase, week, tradeDeadlineWeek, playoffBracket, team.id, playoffSeeds)
    : 'weekly';
  const episodeKey = boothEpisodeKey(season, week, phase, playoffBracket, userTeamId);
  // The corner callout + launcher dot announce each narrative MOMENT once a
  // season — season preview, trade deadline, playoffs, season review — not
  // every episode. Episode keys change every week/phase/playoff game, and the
  // moments span several of those (deadline + 1 week, each playoff round,
  // re-signing → draft → free agency), so keying on the episode replayed the
  // popup far too often. The On Air card still uses the episode itself.
  const momentKey = shouldShowSpotlightPopup(narrative) ? boothMomentKey(season, narrative) : null;

  // The episode: whatever the dashboard last rendered for this exact state
  // (AI topics when it wrote them), else the template spotlight, which is
  // what the dashboard would show — so the On Air card works on any page.
  const roster = useMemo(() => (team ? players.filter(p => p.teamId === team.id) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [team?.id, players.length, episodeKey]);
  const templateTopics = useMemo(() => {
    if (!team) return [];
    const reInjury = newsItems.filter(n =>
      n.type === 'injury' && n.season === season && n.teamId === team.id &&
      n.headline.includes('re-injured playing through')).slice(-5);
    return generateTeamSpotlight(team, roster, teams, players, season, week, {
      phase, playoffBracket, playoffSeeds, champions, finalsMvpPlayerId, draftResults, freeAgents, faDay, newsItems: reInjury,
      seasonHistory, gmNews: newsItems,
    });
  // Same inputs the dashboard keys its spotlight on.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [team?.id, roster, season, week, phase, faDay, draftResults?.length, playoffBracket?.filter(m => m.winnerId).length]);
  const episode = (publishedFor === episodeKey && publishedEpisode) || templateTopics;

  // Same bracket gating as the dashboard spotlight: only name a playoff
  // opponent once their matchup is fully populated.
  const nextOpponentId = useMemo(() => {
    if (phase !== 'playoffs' || !playoffBracket || !team) return undefined;
    const next = playoffBracket.find(m =>
      !m.winnerId && m.homeTeamId && m.awayTeamId &&
      (m.homeTeamId === team.id || m.awayTeamId === team.id));
    if (!next) return null;
    return next.homeTeamId === team.id ? next.awayTeamId! : next.homeTeamId!;
  }, [phase, playoffBracket, team]);

  const fetchOpts = useMemo<FetchOptions | null>(() => {
    if (!team) return null;
    return {
      team,
      roster,
      allTeams: teams,
      allPlayers: players,
      season, week, phase, narrative,
      newsItems, draftResults, playoffBracket, playoffSeeds, champions, seasonHistory,
      tradeDeadlineWeek, nextOpponentId,
    };
  // Rebuilt when the facts the hosts talk about change, not on every store write.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [team?.id, team?.record.wins, team?.record.losses, season, week, phase, narrative, nextOpponentId, players.length]);

  // Opening the Booth clears the launcher dot for this episode.
  useEffect(() => {
    if (open && momentKey) markSeen('opened', momentKey);
  }, [open, momentKey, markSeen]);

  const fresh = !!momentKey && seen.engaged !== momentKey;
  const showDot = fresh && seen.opened !== momentKey;
  const onLiveGame = pathname.startsWith('/game/');
  const calloutDue = showDot && seen.dismissed !== momentKey && !open && !onLiveGame && episode.length > 0;

  // The callout announces each episode once: a beat after it's due it slides
  // in and the episode is marked dismissed right away, so later pages and
  // refreshes never replay it (the launcher dot still flags the episode).
  const [callout, setCallout] = useState<{ key: string; stage: 'enter' | 'in' | 'leave' } | null>(null);
  const calloutRef = useRef<HTMLDivElement>(null);
  const hideCallout = useCallback(() => setCallout(c => c && { ...c, stage: 'leave' }), []);
  useEffect(() => {
    if (!calloutDue || !momentKey) return;
    const t = setTimeout(() => {
      markSeen('dismissed', momentKey);
      setCallout({ key: momentKey, stage: 'enter' });
    }, 800);
    return () => clearTimeout(t);
  }, [calloutDue, momentKey, markSeen]);

  // Changing page or opening the Booth ends it on the spot.
  useEffect(() => setCallout(null), [pathname, open]);

  // Once in, it leaves after 5s, or on the first click or keypress outside it.
  useEffect(() => {
    if (!callout) return;
    if (callout.stage !== 'in') {
      const t = callout.stage === 'enter'
        ? setTimeout(() => setCallout(c => c && { ...c, stage: 'in' }), 20)
        : setTimeout(() => setCallout(null), 500);
      return () => clearTimeout(t);
    }
    const t = setTimeout(hideCallout, 5000);
    const onAction = (e: Event) => {
      if (!calloutRef.current?.contains(e.target as Node)) hideCallout();
    };
    document.addEventListener('pointerdown', onAction, true);
    document.addEventListener('keydown', onAction, true);
    return () => {
      clearTimeout(t);
      document.removeEventListener('pointerdown', onAction, true);
      document.removeEventListener('keydown', onAction, true);
    };
  }, [callout, hideCallout]);

  // Phones: the launcher floats over the right-hand side of every table, so
  // tuck it away while scrolling down and bring it back on the way up.
  const [tucked, setTucked] = useState(false);
  useEffect(() => {
    let last = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      if (window.innerWidth >= 640 || y < 80) setTucked(false);
      else if (y > last + 6) setTucked(true);
      else if (y < last - 6) setTucked(false);
      if (Math.abs(y - last) > 6) last = y;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const showCallout = callout?.key === momentKey && showDot && !open && !onLiveGame;
  const calloutIn = callout?.stage === 'in';

  if (!team || !fetchOpts) return null;
  const weekKey = `${team.id}-s${season}-w${week}-${phase}-${narrative}`;

  function watch() {
    if (momentKey) markSeen('engaged', momentKey);
    setOpen(false);
    if (pathname === '/') window.dispatchEvent(new CustomEvent('scroll-to-spotlight'));
    else router.push('/?spotlight=1');
  }

  const onAir: OnAirInfo | null = episode.length > 0
    ? { moment: MOMENT_LABEL[narrative], topics: episode, fresh, onWatch: watch }
    : null;

  // Phones: sit just above the bottom action bar (it publishes its height as
  // --action-bar-h; unset when no bar is showing).

  return (
    <>
      {!open && !onLiveGame && (
        <div className={`fixed right-4 bottom-[calc(var(--action-bar-h,0px)+1rem)] sm:bottom-5 sm:right-5 z-50 flex flex-col items-end gap-2 transition-all duration-200 ${tucked && !showCallout ? 'translate-y-28 opacity-0 pointer-events-none sm:translate-y-0 sm:opacity-100 sm:pointer-events-auto' : ''}`}>
          {showCallout && (
            <div
              ref={calloutRef}
              role="status"
              className={`relative w-60 sm:w-72 rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-xl overflow-hidden transition-all duration-500 ${calloutIn ? 'translate-y-0 opacity-100' : 'translate-y-4 opacity-0 pointer-events-none'}`}
            >
              {/* Phones get a compact card: one-line headline, no moment label, slim buttons. */}
              <div className="bg-[#121A2B] text-white px-3 py-2 pr-9 sm:px-3.5 sm:py-2.5 sm:pr-10">
                <span className="inline-flex items-center gap-1.5 bg-red-600 text-[9px] sm:text-[10px] font-extrabold tracking-widest px-1.5 py-0.5 rounded">
                  <span className="w-1.5 h-1.5 rounded-full bg-white" />NEW EPISODE
                </span>
                <p className="text-[13px] sm:text-sm font-bold leading-snug mt-1 sm:mt-1.5 truncate sm:whitespace-normal">
                  <span className="sm:hidden">Marcus &amp; Tony on the {team.name}</span>
                  <span className="hidden sm:inline">Marcus &amp; Tony break down the {team.name}</span>
                </p>
                {MOMENT_LABEL[narrative] && <p className="hidden sm:block text-xs text-slate-300 mt-0.5">{MOMENT_LABEL[narrative]}</p>}
              </div>
              <button
                onClick={hideCallout}
                aria-label="Dismiss"
                className="absolute top-0.5 right-0.5 sm:top-1 sm:right-1 w-8 h-8 sm:w-9 sm:h-9 flex items-center justify-center rounded-lg text-slate-300 hover:text-white"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true"><path strokeLinecap="round" d="M6 6l12 12M18 6L6 18" /></svg>
              </button>
              <div className="flex gap-1.5 sm:gap-2 p-2 sm:p-2.5">
                <button onClick={watch} className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-8 sm:min-h-10 rounded-lg bg-blue-600 text-white text-xs sm:text-[13px] font-bold hover:bg-blue-700">
                  <svg className="w-3 h-3" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l13-7.5z" /></svg>Watch
                </button>
                <button onClick={() => setOpen(true)} className="flex-1 min-h-8 sm:min-h-10 rounded-lg border border-[var(--border)] text-xs sm:text-[13px] font-semibold hover:bg-[var(--bg-hover)]">
                  Call in
                </button>
              </div>
              {!isPremium && (
                <p className="hidden sm:block px-3 pb-2.5 -mt-1 text-[11px] text-purple-700">Premium adds an AI-written breakdown of this moment.</p>
              )}
            </div>
          )}
          <button
            onClick={() => setOpen(true)}
            aria-label={showDot ? 'Open the Booth: new episode from Marcus & Tony' : 'Open the Booth: ask Marcus & Tony'}
            className={`relative ${showCallout ? 'hidden sm:flex' : 'flex'} items-center gap-2 pl-1.5 pr-1.5 sm:pr-4 py-1.5 rounded-full bg-[var(--surface)] border border-[var(--border)] shadow-lg hover:shadow-xl hover:-translate-y-0.5 active:translate-y-0 transition-all`}
          >
            <span className="flex">
              <Avatar host="marcus" />
              <span className="-ml-1"><Avatar host="tony" /></span>
            </span>
            <span className="hidden sm:flex flex-col items-start leading-tight">
              <span className="text-sm font-extrabold uppercase tracking-wide">The Booth</span>
              <span className="text-[11px] text-[var(--text-sec)]">{showDot ? 'New episode' : 'Ask Marcus & Tony'}</span>
            </span>
            {showDot && (
              <span aria-hidden="true" className="absolute -top-0.5 left-0.5 w-3 h-3 rounded-full bg-red-600 ring-2 ring-[var(--surface)]" />
            )}
          </button>
        </div>
      )}
      <BoothPanel
        fetchOpts={fetchOpts}
        episode={episode}
        weekKey={weekKey}
        open={open}
        onClose={() => setOpen(false)}
        onAir={onAir}
        onAsk={() => { if (momentKey) markSeen('engaged', momentKey); }}
      />
    </>
  );
}
