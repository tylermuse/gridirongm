'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { trackEvent } from '@bs/core/analytics/track';
import { AnimatedField } from '@bs/sport-football/components/AnimatedField';
import { BoxScore } from '@bs/sport-football/components/BoxScore';
import { LiveSim3D, useSim3DMode } from '@bs/sport-football/components/LiveSim3D';
import { PlayCallMenu, type PlayCallType } from '@bs/sport-football/components/PlayCallMenu';
import type { PlayEvent } from '@bs/sport-football/sim/playByPlay';
import { useSubscription } from '@/components/providers/SubscriptionProvider';
import { createLiveSession, type LiveSetup } from '@/lib/league/liveGame';
import { rngFor } from '@/lib/league/random';
import { SIM3D_WEEKLY_FREE_GAMES, countGame, countSim3DVisit, readSim3DQuota, sim3dCapArm, type Sim3DQuotaState } from '@/lib/live/sim3dQuota';
import { useLeagueStore } from '@/lib/store/leagueStore';
import { PlayFeed } from './PlayFeed';
import { Scoreboard, spotText } from './Scoreboard';

type Speed = 'slow' | 'normal' | 'fast';
/** How long the 2D field takes over a play, and the pause before the next one. */
const ANIMATION_MS: Record<Speed, number> = { slow: 8000, normal: 3500, fast: 800 };
const GAP_MS: Record<Speed, number> = { slow: 1200, normal: 600, fast: 150 };
const SPEED_LABEL: Record<Speed, string> = { slow: 'Slow', normal: 'Normal', fast: 'Fast' };
// Buttons as on BS Football's live game: 44px tall on phones, compact on wide screens.
const btn = 'inline-flex min-h-[44px] items-center justify-center whitespace-nowrap rounded-md px-3 text-xs font-semibold transition-all disabled:opacity-40 sm:h-8 sm:min-h-0';
const btnOff = `${btn} bg-[var(--surface-2)] text-[var(--text-sec)] hover:text-[var(--text)]`;
const btnPlain = `${btn} bg-[var(--surface-2)] text-[var(--text)] hover:bg-[var(--border)]`;
const clockSecs = (timeStr: string) => { const [m, s] = timeStr.split(':'); return (parseInt(m, 10) || 0) * 60 + (parseInt(s ?? '0', 10) || 0); };

/**
 * One game, played live: watched play by play, or called snap by snap with
 * Live Coach, in 2D or in the 3D sim. When it ends, the result is recorded and
 * the rest of the week is played. `seed` is the league's, so a game that is
 * left and reopened is the same game.
 */
export function LiveGame({ setup, seed }: { setup: LiveSetup; seed: number }) {
  const { homeProgram: home, awayProgram: away, userSide, game } = setup;
  const [session] = useState(() => createLiveSession(setup, rngFor(seed, setup.season, setup.week, 'live')));
  const playLive = useLeagueStore(s => s.playLive);
  const { tier, isAdmin, isFoundingMember, loading: subLoading } = useSubscription();
  const isPremium = tier === 'premium' || isAdmin || isFoundingMember;

  const [events, setEvents] = useState<PlayEvent[]>([]);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<Speed>('normal');
  /** The field has finished drawing the last play shown. */
  const [animDone, setAnimDone] = useState(true);
  /** Bumped whenever the session moves, so everything read from it is read again. */
  const [, setTick] = useState(0);
  const [saved, setSaved] = useState<'no' | 'saving' | 'yes' | 'failed'>('no');
  const [boxOpen, setBoxOpen] = useState(false);
  /** "Skip to end" was used: nothing more is drawn, in 2D or 3D. */
  const [skipped, setSkipped] = useState(false);

  // ── 3D ──
  const [sim3dOn, setSim3dOn] = useSim3DMode();
  const [sim3dActive, setSim3dActive] = useState(false);
  const [sim3dResultId, setSim3dResultId] = useState<number | null>(null);
  const [quota, setQuota] = useState<Sim3DQuotaState | null>(null);
  const sim3dVisits = useRef(0);
  useEffect(() => {
    if (subLoading || quota) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from browser storage, after the subscription is known
    setQuota(readSim3DQuota({ gameId: game.id, isPremium, isExhibition: false, arm: isPremium ? null : sim3dCapArm() }));
  }, [subLoading, quota, game.id, isPremium]);
  const blocked = !!quota?.blocked;
  const show3d = sim3dOn && !blocked && !skipped;
  useEffect(() => {
    if (!show3d || sim3dVisits.current > 0) return;
    sim3dVisits.current = countSim3DVisit();
    trackEvent('sim3d_game_view', { game_id: game.id, premium: isPremium, cap_arm: isPremium ? null : sim3dCapArm() });
  }, [show3d, game.id, isPremium]);

  const finished = session.finished();
  const needsCall = session.needsCall();
  const current = events[events.length - 1] ?? null;
  const previous = events[events.length - 2] ?? null;
  // In 3D the result is called on the field first: hold the score and the feed line until the sim has shown it.
  const held = show3d && sim3dActive && current && sim3dResultId !== current.id;
  const shown = held ? events.slice(0, -1) : events;
  const at = shown[shown.length - 1] ?? null;
  const settled = skipped || (animDone && !sim3dActive);

  const step = useCallback((call?: PlayCallType) => {
    const ev = session.next(call);
    if (ev) { setEvents(prev => [...prev, ev]); setAnimDone(false); }
    setTick(t => t + 1);
  }, [session]);

  // Play on: one play at a time, each after the last has been shown.
  useEffect(() => {
    if (!playing || finished || needsCall || !settled) return;
    const id = window.setTimeout(() => step(), events.length ? GAP_MS[speed] : 0);
    return () => window.clearTimeout(id);
  }, [playing, finished, needsCall, settled, speed, events.length, step]);

  // A hidden tab stops drawing, so the field would never report the play done.
  useEffect(() => {
    if (animDone) return;
    const id = window.setTimeout(() => setAnimDone(true), ANIMATION_MS[speed] + 1500);
    return () => window.clearTimeout(id);
  }, [animDone, speed, events.length]);

  // The weekly 3D allowance: a game counts once a quarter of it has been watched in 3D (never Premium, never a browser's first 3D game).
  useEffect(() => {
    const brk = at && (at.type === 'halftime' || (at.type === 'quarter_end' && (at.quarter === 1 || at.quarter === 3)));
    if (!brk || !quota || isPremium || !show3d || quota.thisGameCounted || sim3dVisits.current < 2) return;
    const used = countGame(game.id);
    trackEvent('sim3d_quota_used', { game_id: game.id, used, limit: SIM3D_WEEKLY_FREE_GAMES, cap_arm: sim3dCapArm(), capped: quota.capped });
    // eslint-disable-next-line react-hooks/set-state-in-effect -- mirrors what was just written to browser storage
    setQuota({ ...quota, used, left: Math.max(0, SIM3D_WEEKLY_FREE_GAMES - used), thisGameCounted: true });
  }, [at, quota, isPremium, show3d, game.id]);

  // Final whistle: record the game and play the rest of the week.
  const save = useCallback(() => {
    setSaved('saving');
    const outcome = session.outcome();
    playLive(outcome).then(() => {
      setSaved('yes');
      trackEvent('live_game_finished', { game_id: game.id, coached: session.coaching(), sim3d: show3d, home: outcome.homeScore, away: outcome.awayScore });
    }, () => setSaved('failed'));
  }, [session, playLive, game.id, show3d]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the game ending is what starts the save
    if (finished && settled && saved === 'no') save();
  }, [finished, settled, saved, save]);

  const start = () => { setPlaying(true); trackEvent('live_game_started', { game_id: game.id, week: setup.week }); };
  const skipToEnd = () => {
    const rest = session.drain();
    setEvents(prev => [...prev, ...rest]);
    setAnimDone(true); setSkipped(true); setPlaying(false); setTick(t => t + 1);
  };
  const setCalling = (on: boolean) => {
    session.setCalling(on);
    if (on && events.length) setPlaying(true);   // before kickoff, "Kick off" still starts the game
    trackEvent(on ? 'live_coach_on' : 'live_coach_off', { game_id: game.id });
    setTick(t => t + 1);
  };

  const coach = session.coachState();
  const box = useMemo(() => (boxOpen ? session.boxSoFar() : null), [boxOpen, session, events.length]);   // eslint-disable-line react-hooks/exhaustive-deps -- recomputed as plays arrive
  const userProgram = userSide === 'home' ? home : away;
  const won = at && finished && ((userSide === 'home') === (at.homeScore > at.awayScore));

  // The 3D sim lines up the next snap from this between plays.
  const simState = useMemo(() => {
    const src = needsCall && coach ? coach : null;
    const e = current;
    if (!src && !e) return null;
    return {
      possession: src?.possession ?? e!.possession,
      fieldPos: src?.awaitingTwoPointCall ? 97 : src?.fieldPos ?? e!.fieldPos,
      down: src?.down ?? Math.max(1, e!.down), toGo: src?.yardsToGo ?? Math.max(1, e!.yardsToGo),
      quarter: src?.quarter ?? e!.quarter, clock: src ? src.timeSecs : clockSecs(e!.timeStr),
      homeScore: src?.homeScore ?? e!.homeScore, awayScore: src?.awayScore ?? e!.awayScore,
      ...(src?.defLook ? { look: src.defLook } : {}),
    };
  }, [needsCall, coach, current]);

  // While a call is waiting, the scoreboard shows the snap being called, not the play before it.
  const timeStr = coach ? (coach.untimed ? '0:00' : `${Math.floor(coach.timeSecs / 60)}:${String(coach.timeSecs % 60).padStart(2, '0')}`) : '';
  const calling = needsCall && coach && settled && at && !coach.awaitingXpChoice && !coach.awaitingTwoPointCall && !coach.awaitingKickoffChoice;
  const board = calling ? { ...at, possession: coach.possession, down: coach.down, yardsToGo: coach.yardsToGo, fieldPos: coach.fieldPos, quarter: coach.quarter, timeStr } : at;

  const callMenu = needsCall && coach && settled && (
    <PlayCallMenu
      state={{
        quarter: coach.quarter, timeStr,
        homeScore: coach.homeScore, awayScore: coach.awayScore, homeAbbr: home.abbreviation, awayAbbr: away.abbreviation,
        down: coach.down, yardsToGo: coach.yardsToGo, fieldPos: coach.fieldPos,
        fieldDescription: spotText(coach.fieldPos, userProgram, userSide === 'home' ? away : home),
      }}
      isFourthDown={coach.down === 4}
      awaitingXpChoice={coach.awaitingXpChoice}
      awaitingTwoPointCall={coach.awaitingTwoPointCall}
      awaitingKickoffChoice={coach.awaitingKickoffChoice}
      timeoutsRemaining={userSide === 'home' ? coach.homeTimeouts : coach.awayTimeouts}
      pendingRunoff={coach.pendingRunoff}
      defLook={coach.defLook ?? null}
      onPlayCall={call => step(call)}
      onAutoSimRest={skipToEnd}
      onToggleOff={() => setCalling(false)}
    />
  );

  return (
    <div className="mx-auto max-w-6xl space-y-3">
      <p className="text-[10px] font-bold uppercase tracking-widest text-[var(--text-sec)]">
        Week {setup.week} · {game.conference ? 'Conference game' : 'Non-conference game'} · {game.neutral ? 'Neutral site' : `At ${home.school}`}
      </p>
      <Scoreboard home={home} away={away} at={board} final={finished && settled} live={playing}
        lastPlay={[...shown].reverse().find(e => e.description && e.type !== 'quarter_end' && e.type !== 'halftime')?.description ?? null} />

      {finished && settled && (
        <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 text-sm">
          <p className="text-xl font-black font-display tracking-tight">{won ? `${userProgram.school} win` : `${userProgram.school} lose`}, {at?.awayScore}-{at?.homeScore}</p>
          {saved === 'saving' && <p className="mt-1 text-[var(--text-sec)]">Saving the result and playing the rest of the week…</p>}
          {saved === 'yes' && (
            <p className="mt-1 text-[var(--text-sec)]">
              Saved. The rest of week {setup.week} has been played.{' '}
              <Link href={`/league/game/${game.id}`} className="font-semibold text-blue-600 hover:underline">Open the box score</Link>
              {' · '}
              <Link href="/league" className="font-semibold text-blue-600 hover:underline">Back to the dashboard</Link>
            </p>
          )}
          {saved === 'failed' && (
            <p className="mt-1 text-red-600">
              The result could not be saved. <button onClick={save} className="font-semibold underline">Try again</button>
            </p>
          )}
        </section>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-3">
          {/* In 3D the box takes BS Football's shape (the 2D field is much flatter than a camera view); on a phone it is shorter while the play call is up, so the call fits under it. */}
          <div className={`relative ${show3d && events.length > 0 ? `${callMenu ? 'aspect-video' : 'aspect-square'} sm:aspect-[4/3] md:aspect-video` : ''}`}>
            <AnimatedField
              event={current} prevEvent={previous}
              homeColor={home.primaryColor} awayColor={away.primaryColor} homeAbbr={home.abbreviation} awayAbbr={away.abbreviation}
              isPlaying={playing} animationSpeed={ANIMATION_MS[speed]} onAnimationComplete={() => setAnimDone(true)}
              drivePossession={current?.possession} userSide={userSide}
              look={needsCall ? coach?.defLook ?? null : current?.defLook ?? null}
            />
            <LiveSim3D
              enabled={show3d && events.length > 0}
              event={current} state={simState}
              homeTeam={{ abbreviation: home.abbreviation, name: home.school, primaryColor: home.primaryColor, secondaryColor: home.secondaryColor }}
              awayTeam={{ abbreviation: away.abbreviation, name: away.school, primaryColor: away.primaryColor, secondaryColor: away.secondaryColor }}
              homePlayers={setup.home.players} awayPlayers={setup.away.players}
              clock={at ? { secs: clockSecs(at.timeStr), quarter: at.quarter } : null}
              onActiveChange={setSim3dActive} onPlayResult={setSim3dResultId}
            />
          </div>

          <div className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2 py-2 sm:px-4 sm:py-2.5">
            {/* Row 1: play, skip and speed. */}
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              {!finished && events.length === 0 && (
                <button onClick={start} className={`${btn} bg-blue-600 px-4 font-bold text-white hover:bg-blue-700`}>🏈 Kick off</button>
              )}
              {!finished && events.length > 0 && !needsCall && (
                <button onClick={() => setPlaying(p => !p)} className={`${btn} bg-[var(--text)] font-bold text-[var(--surface)] hover:opacity-90 sm:min-w-[5.5rem]`}>
                  <span aria-hidden="true" className="mr-1">{playing ? '⏸' : '▶'}</span>{playing ? 'Pause' : 'Resume'}
                </button>
              )}
              {finished && <span className={`${btn} bg-[var(--text)] font-bold text-[var(--surface)] opacity-40`}>● Complete</span>}
              {!finished && events.length > 0 && (
                <button onClick={skipToEnd} title="Sim the rest of the game and go straight to the final score" className={btnPlain}><span aria-hidden="true" className="mr-1">⏭</span>Skip to end</button>
              )}
              {!finished && (
                <div className="ml-auto flex items-center gap-1.5">
                  <span className="hidden text-[10px] font-semibold uppercase text-[var(--text-sec)] sm:inline">Speed</span>
                  <div className="inline-flex items-center rounded-lg bg-[var(--surface-2)] p-0.5" role="group" aria-label="Speed">
                    {(Object.keys(SPEED_LABEL) as Speed[]).map(s => (
                      <button key={s} onClick={() => setSpeed(s)} aria-pressed={speed === s}
                        className={`h-7 rounded-md px-2 text-xs font-semibold transition-all sm:px-2.5 ${speed === s ? 'bg-blue-600 text-white shadow-sm' : 'text-[var(--text-sec)] hover:text-[var(--text)]'}`}>
                        {SPEED_LABEL[s]}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
            {/* Row 2: the game's switches. */}
            <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-2">
              <button onClick={() => setSim3dOn(!sim3dOn)} disabled={blocked || skipped} aria-pressed={show3d}
                className={`flex-auto sm:flex-none ${show3d ? `${btn} bg-blue-600 text-white hover:bg-blue-700` : btnOff}`}>🎥 3D Sim {show3d ? 'ON' : 'OFF'}</button>
              {!finished && (
                <button onClick={() => setCalling(!session.calling())} disabled={!session.calling() && !session.canCoach()} aria-pressed={session.calling()}
                  title="Call every snap of your offense"
                  className={`flex-auto sm:flex-none ${session.calling() ? `${btn} bg-green-600 text-white hover:bg-green-700` : btnOff}`}>🎯 Live Coach {session.calling() ? 'ON' : 'OFF'}</button>
              )}
              <button onClick={() => setBoxOpen(true)} disabled={!events.length} className={`flex-auto sm:flex-none ${btnPlain}`}>📊 Box score</button>
            </div>
          </div>
          {!finished && !session.calling() && !session.canCoach() && (
            <p className="text-xs text-[var(--text-sec)]">Live Coach can&apos;t be switched on once a watched game reaches overtime.</p>
          )}
          {quota?.capped && !isPremium && (
            <p className="text-xs text-[var(--text-sec)]">
              {blocked
                ? `You have used this week's ${SIM3D_WEEKLY_FREE_GAMES} free 3D games. This game plays in 2D; the allowance resets on Monday. Premium has no limit.`
                : `Free 3D games this week: ${quota.left} of ${SIM3D_WEEKLY_FREE_GAMES} left${quota.thisGameCounted ? ' (this game is counted)' : ''}. Premium has no limit.`}
            </p>
          )}
          <div className="lg:hidden">{callMenu}</div>
          <PlayFeed events={shown} home={home} away={away} />
        </div>
        <aside className="hidden lg:block">
          <div className="sticky top-4 space-y-3">
            {callMenu || (
              <p className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 text-sm text-[var(--text-sec)]">
                {finished ? 'The game is over.' : needsCall ? 'Your call comes up when this play is over.' : session.calling() && !session.coaching() ? 'Live Coach takes over at the next snap.'
                  : session.calling() ? 'The other team has the ball. Your next call comes when you get it back.'
                  : 'Turn on Live Coach to call your offense\u2019s plays. You can switch it on at any point before overtime.'}
              </p>
            )}
          </div>
        </aside>
      </div>

      {box && (
        <BoxScore
          game={{ id: game.id, week: setup.week, season: setup.season, homeTeamId: game.homeId, awayTeamId: game.awayId, played: finished, ...box }}
          players={[...setup.home.players, ...setup.away.players]}
          homeTeamName={home.school} awayTeamName={away.school} homeColor={home.primaryColor} awayColor={away.primaryColor}
          onClose={() => setBoxOpen(false)}
        />
      )}
    </div>
  );
}
