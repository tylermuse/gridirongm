'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { trackEvent } from '@bs/core/analytics/track';
import { AnimatedField } from '@bs/sport-football/components/AnimatedField';
import { DefenseCallMenu } from '@bs/sport-football/components/DefenseCallMenu';
import { FullscreenOverlay } from '@bs/sport-football/components/FullscreenOverlay';
import {
  AllPlaysCard, AroundTheLeague, DriveRibbon, GameTabBar, LiveFeed, MatchupRanksCard, OnTheFieldCard, PlayByPlayCard,
  PregameShowModal, StatLeadersCard, TurnoverAlert, liveScoreQuarter, type LeagueScoreRow,
} from '@bs/sport-football/components/GameDayPanels';
import {
  DriveChart, OutcomeChip, QuarterScoreTable, SPEED_MS, SimQuarterHint, WinProbabilityChart, computeFatigueLineup, isSeparator,
  isTurnover, outcomeChipFor, parseDrives, withPlayIcon, type Speed, type TabId,
} from '@bs/sport-football/components/GameDayParts';
import { LiveSim3D, useSim3DMode } from '@bs/sport-football/components/LiveSim3D';
import { PlayCallMenu, type PlayCallType } from '@bs/sport-football/components/PlayCallMenu';
import { ScoreBug } from '@bs/sport-football/components/ScoreBug';
import { teamColorStyle } from '@bs/sport-football/components/teamColorStyle';
import { EMPTY_BOOTH_RECORD, judgeFollow, type BoothFollow, type BoothHost, type BoothRecord, type BoothTake } from '@bs/sport-football/sim/boothAdvice';
import type { DefensiveLook } from '@bs/sport-football/sim/defensiveLooks';
import type { LiveEngineState } from '@bs/sport-football/sim/liveCoachEngine';
import type { PlayEvent } from '@bs/sport-football/sim/playByPlay';
import { generateTemplatedPregame } from '@bs/sport-football/sim/pregameShow';
import { nextSnapSituation } from '@bs/sport-football/sim/scorebugSituation';
import { clockSeconds, formationForSet, scoreBeforeTry } from '@bs/sport-football/sim3d/liveSim3d';
import { useSubscription } from '@/components/providers/SubscriptionProvider';
import { createLiveSession, type LiveSetup } from '@/lib/league/liveGame';
import { collegePregameFacts, matchupRanks, teamColor, weekScores, type WeekScore } from '@/lib/league/liveWeek';
import { rngFor } from '@/lib/league/random';
import type { LeagueState } from '@/lib/league/types';
import { SIM3D_WEEKLY_FREE_GAMES, countGame, countSim3DVisit, readSim3DQuota, sim3dCapArm, type Sim3DQuotaState } from '@/lib/live/sim3dQuota';
import { useLeagueStore } from '@/lib/store/leagueStore';
import { GameControls, GameToggle } from './GameControls';

/** Reading time once a play has been drawn, before the next one comes on its own. */
const PAUSE_MS: Record<Speed, number> = { '0.5x': 6000, '1x': 3500, '2x': 1200, '5x': 150, max: 0 };
/** More of it after a turnover, a score or a kick, in 2D (the 3D sim holds on those itself). */
const BIG_EXTRA_MS: Record<Speed, number> = { '0.5x': 7000, '1x': 4500, '2x': 3000, '5x': 2000, max: 0 };
/** How fast the scorebug clock runs down between plays. */
const TICK_MS: Record<Speed, number> = { '0.5x': 1500, '1x': 1000, '2x': 550, '5x': 250, max: 0 };
const CALL_DEFENSE_KEY = 'bs-live-coach-call-defense';
const PREGAME_AUTO_OFF_KEY = 'bscfb-pregame-auto-off';
const SIM_HINT_KEY = 'bscfb.simQtrHint';
/** Plays that make a booth verdict or a look read old news once another has run. */
const BOOTH_PLAY_TYPES = ['run', 'pass_complete', 'pass_incomplete', 'sack', 'interception', 'fumble', 'punt', 'field_goal_good', 'field_goal_miss'];
const READ_STALE_TYPES = ['run', 'pass_complete', 'pass_incomplete', 'sack', 'interception', 'punt', 'kickoff'];

const clockText = (secs: number) => `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
const isBigMoment = (e: PlayEvent | null) => !!e && (
  e.type === 'interception' || e.type === 'fumble' || e.type === 'touchdown' || e.type === 'field_goal_miss'
  || e.type === 'field_goal_good' || e.type === 'punt' || e.isScoring === true);

/**
 * One game, played live, on the same page as BS Football's live game: the
 * pregame show, the score bug, the field (2D or the 3D sim), the controls, the
 * four tabs, and beside them the play call, the live feed and the week's other
 * scores. It is watched play by play or called snap by snap with Live Coach.
 * When it ends, the result is recorded and the rest of the week is played.
 *
 * `league` is the league as it stood when the page opened and `seed` is its
 * seed, so a game that is left and reopened is the same game.
 */
export function LiveGame({ setup, seed, league }: { setup: LiveSetup; seed: number; league: LeagueState }) {
  const { homeProgram: home, awayProgram: away, userSide, game } = setup;
  const [session] = useState(() => {
    const s = createLiveSession(setup, rngFor(seed, setup.season, setup.week, 'live'));
    s.setCalling(true);   // Live Coach starts on, as in BS Football
    return s;
  });
  const playLive = useLeagueStore(s => s.playLive);
  const { tier, isAdmin, isFoundingMember, loading: subLoading } = useSubscription();
  const isPremium = tier === 'premium' || isAdmin || isFoundingMember;
  const homeAbbr = home.abbreviation, awayAbbr = away.abbreviation;
  const homeColor = teamColor(home), awayColor = teamColor(away);
  const userIsHome = userSide === 'home';

  // ── Around the game: read once from the league as it stood at kickoff (recording the result moves it on a week) ──
  const [pregameShow] = useState(() => generateTemplatedPregame(collegePregameFacts(league, setup)));
  const [ranks] = useState(() => matchupRanks(league, setup));
  const [week, setWeek] = useState<WeekScore[] | null>(null);
  useEffect(() => {
    // The week's other games are simulated here, after the first paint: it is the one slow thing on the page.
    const id = window.setTimeout(() => setWeek(weekScores(league, setup)), 50);
    return () => window.clearTimeout(id);
  }, [league, setup]);

  const [events, setEvents] = useState<PlayEvent[]>([]);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState<Speed>('1x');
  /** The field has finished drawing the last play shown. */
  const [animDone, setAnimDone] = useState(true);
  /** Bumped whenever the session moves, so everything read from it is read again. */
  const [, setTick] = useState(0);
  const bump = useCallback(() => setTick(t => t + 1), []);
  const [saved, setSaved] = useState<'no' | 'saving' | 'yes' | 'failed'>('no');
  /** "Sim to End" was used: nothing more is drawn, in 2D or 3D. */
  const [skipped, setSkipped] = useState(false);
  const [activeTab, setActiveTab] = useState<TabId>('gamecast');
  const [autoSubsOn, setAutoSubsOn] = useState(true);

  // ── Pregame show: up before kickoff, once a game, unless switched off ──
  const pregameSeenKey = `bscfb-pregame-seen-${game.id}`;
  const [pregameOpen, setPregameOpen] = useState(true);
  const [pregameAutoOff, setPregameAutoOff] = useState(false);
  useEffect(() => {
    try {
      const autoOff = window.localStorage.getItem(PREGAME_AUTO_OFF_KEY) === '1';
      /* eslint-disable react-hooks/set-state-in-effect -- read once from browser storage, after the first render */
      setPregameAutoOff(autoOff);
      if (autoOff || window.sessionStorage.getItem(pregameSeenKey)) setPregameOpen(false);
      /* eslint-enable react-hooks/set-state-in-effect */
    } catch { /* storage blocked: the show opens */ }
  }, [pregameSeenKey]);
  const closePregame = () => {
    setPregameOpen(false);
    try { window.sessionStorage.setItem(pregameSeenKey, '1'); } catch { /* storage blocked */ }
  };
  const togglePregameAutoOff = () => {
    const next = !pregameAutoOff;
    setPregameAutoOff(next);
    try {
      if (next) window.localStorage.setItem(PREGAME_AUTO_OFF_KEY, '1');
      else window.localStorage.removeItem(PREGAME_AUTO_OFF_KEY);
    } catch { /* storage blocked */ }
  };

  // ── Call Defense: off unless this browser left it on ──
  useEffect(() => {
    let on = false;
    try { on = window.localStorage.getItem(CALL_DEFENSE_KEY) === '1'; } catch { /* storage blocked */ }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from browser storage, after the first render
    if (on) { session.setCallingDefense(true); bump(); }
  }, [session, bump]);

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
  const instant = speed === 'max';
  const show3d = sim3dOn && !blocked && !skipped;
  /** The 3D sim has the field box (nothing plays behind the pregame show). */
  const sim3d = show3d && !pregameOpen;
  useEffect(() => {
    if (!sim3d || sim3dVisits.current > 0) return;
    sim3dVisits.current = countSim3DVisit();
    trackEvent('sim3d_game_view', { game_id: game.id, premium: isPremium, cap_arm: isPremium ? null : sim3dCapArm() });
  }, [sim3d, game.id, isPremium]);

  // ── Where the game is ──
  const finished = session.finished();
  const current = events[events.length - 1] ?? null;
  const previous = events[events.length - 2] ?? null;
  // In 3D the result is called on the field first: hold the score and the feed line until the sim has shown it.
  const held = sim3d && sim3dActive && !!current && sim3dResultId !== current.id;
  const shown = useMemo(() => (held ? events.slice(0, -1) : events), [held, events]);
  const at = shown[shown.length - 1] ?? null;
  const settled = skipped || instant || (animDone && !sim3dActive);
  const needsInput = !finished && (session.needsCall() || session.needsDefenseCall());

  // The call menu comes up once the play before it has been seen: at once, or after a beat when that play was a
  // turnover, a score or a kick (the 3D sim holds on those itself).
  const [menuAt, setMenuAt] = useState(-1);
  useEffect(() => {
    if (!needsInput || !settled || pregameOpen || menuAt === events.length) return;
    const hold = isBigMoment(current) && !show3d && !instant ? BIG_EXTRA_MS[speed] : 0;
    const id = window.setTimeout(() => setMenuAt(events.length), hold);
    return () => window.clearTimeout(id);
  }, [needsInput, settled, pregameOpen, menuAt, events.length, current, show3d, instant, speed]);
  /** The game is waiting for the player's call. */
  const paused = needsInput && settled && !pregameOpen && menuAt === events.length;
  const coach = session.coachState();
  /** The snap being called, while the menu is up. */
  const snap: LiveEngineState | null = paused ? coach : null;

  const step = useCallback((call?: PlayCallType, look?: DefensiveLook) => {
    const ev = session.next(call, look);
    if (ev) { setEvents(prev => [...prev, ev]); setAnimDone(false); }
    bump();
  }, [session, bump]);
  /** Max speed: every play up to the player's next call, or to the end, at once. */
  const fastForward = useCallback(() => {
    const made: PlayEvent[] = [];
    for (let guard = 0; guard < 4000 && !session.finished() && !session.needsCall() && !session.needsDefenseCall(); guard++) {
      const ev = session.next();
      if (!ev) break;
      made.push(ev);
    }
    if (made.length) setEvents(prev => [...prev, ...made]);
    setAnimDone(true);
    bump();
  }, [session, bump]);

  // Play on: one play at a time, each after the last has been shown and read.
  const started = useRef(false);
  useEffect(() => {
    if (!playing || finished || needsInput || !settled || pregameOpen) return;
    const wait = events.length === 0 || instant ? 0 : PAUSE_MS[speed] + (isBigMoment(current) && !show3d ? BIG_EXTRA_MS[speed] : 0);
    const id = window.setTimeout(() => {
      if (!started.current) { started.current = true; trackEvent('live_game_started', { game_id: game.id, week: setup.week }); }
      if (instant) fastForward(); else step();
    }, wait);
    return () => window.clearTimeout(id);
  }, [playing, finished, needsInput, settled, pregameOpen, speed, instant, events.length, current, show3d, step, fastForward, game.id, setup.week]);

  // A hidden tab stops drawing, so the field would never report the play done.
  useEffect(() => {
    if (animDone) return;
    const id = window.setTimeout(() => setAnimDone(true), SPEED_MS[speed] + 1500);
    return () => window.clearTimeout(id);
  }, [animDone, speed, events.length]);

  // The result chip over the 2D field.
  const [chip, setChip] = useState<{ text: string; color: string } | null>(null);
  const chipTimer = useRef<number | null>(null);
  useEffect(() => {
    const next = outcomeChipFor(current);
    if (!next) return;
    if (chipTimer.current) window.clearTimeout(chipTimer.current);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the chip follows the play just revealed
    setChip({ text: next.text, color: next.color });
    chipTimer.current = window.setTimeout(() => setChip(null), next.ms);
  }, [events.length]);   // eslint-disable-line react-hooks/exhaustive-deps -- once per play revealed
  useEffect(() => () => { if (chipTimer.current) window.clearTimeout(chipTimer.current); }, []);

  // The scorebug clock runs down between plays, toward the next snap, and never past it.
  const [clock, setClock] = useState<number | null>(null);
  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect -- the clock restarts from each play's own time */
    if (!current || paused) { setClock(null); return; }
    const start = clockSeconds(current.timeStr);
    setClock(start);
    /* eslint-enable react-hooks/set-state-in-effect */
    if (!playing || finished || instant || skipped) return;
    const next = session.peek();
    let floor = next && next.quarter === current.quarter ? clockSeconds(next.timeStr) : 0;
    const es = session.coachState();
    if (!next && es && !es.isGameOver) {
      // Live Coach makes its plays as they come: the next snap is at the engine's clock less the runoff still to come.
      // When the game is about to stop for the player's call the runoff comes off at the snap (a timeout cancels it).
      const waits = session.calling() && (es.possession === userSide || (session.callingDefense() && !!es.offSet)
        || es.awaitingXpChoice || es.awaitingKickoffChoice || !!es.awaitingTwoPointCall);
      if (es.quarter === current.quarter) floor = Math.max(0, es.timeSecs - (waits ? 0 : (es.pendingRunoff ?? 0)));
    }
    if (start <= floor) return;
    const id = window.setInterval(() => setClock(prev => (prev == null || prev <= floor ? prev : prev - 1)), TICK_MS[speed] || 1000);
    return () => window.clearInterval(id);
  }, [events.length, playing, finished, speed, instant, skipped, paused, current, session, userSide]);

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

  // ── What the score bug, the drive ribbon and the 3D sim show ──
  // Once the play on screen is over they move on to the next snap: the engine's own state while the menu is up,
  // otherwise the next play's situation.
  const upNext = snap ? null : session.peek();
  const afterPlay = snap || finished || !current || !settled ? null : nextSnapSituation(upNext, coach);
  const liveHomeScore = snap?.homeScore ?? at?.homeScore ?? 0;
  const liveAwayScore = snap?.awayScore ?? at?.awayScore ?? 0;
  const rawQuarter = snap?.quarter ?? current?.quarter ?? 1;
  const liveQuarter = snap?.overtime && rawQuarter < 5 ? 5 : rawQuarter;
  const liveTime = snap ? (snap.untimed ? '0:00' : clockText(snap.timeSecs)) : current?.timeStr ?? '15:00';
  const tickingTime = !snap && clock != null && !finished ? clockText(clock) : liveTime;
  const livePoss = snap?.possession ?? afterPlay?.possession ?? current?.possession ?? 'home';
  const liveFieldPos = snap?.fieldPos ?? afterPlay?.fieldPos ?? current?.fieldPos ?? 25;
  const liveDown = snap?.down ?? afterPlay?.down ?? current?.down ?? 1;
  const liveYtg = snap?.yardsToGo ?? afterPlay?.yardsToGo ?? current?.yardsToGo ?? 10;
  const liveHomeTimeouts = snap?.homeTimeouts ?? (finished ? undefined : coach?.homeTimeouts) ?? current?.homeTimeouts ?? 3;
  const liveAwayTimeouts = snap?.awayTimeouts ?? (finished ? undefined : coach?.awayTimeouts) ?? current?.awayTimeouts ?? 3;
  // Between a touchdown and its try, and before a kickoff or a fourth-down kick, the 3D sim lines up that unit.
  const xpPending = !!snap?.awaitingXpChoice || (!!upNext && upNext.type === 'extra_point' && !/^2-PT|two-point/i.test(upNext.description));
  const kickoffPending = !xpPending && (!!snap?.awaitingKickoffChoice || (!!upNext && upNext.type === 'kickoff'));
  const kickNext = !xpPending && !kickoffPending && !!afterPlay && !!upNext
    ? (upNext.type === 'punt' ? 'punt' as const : upNext.type === 'field_goal_good' || upNext.type === 'field_goal_miss' ? 'fg' as const : null) : null;
  const lineupScore = !snap && upNext?.type === 'extra_point' && !sim3dActive ? scoreBeforeTry(upNext) : { homeScore: liveHomeScore, awayScore: liveAwayScore };
  const kickTeam = snap?.awaitingKickoffChoice ? snap.possession : (upNext?.possession ?? livePoss);
  const simState = {
    possession: kickoffPending ? kickTeam : livePoss,
    fieldPos: snap?.awaitingTwoPointCall ? 97 : xpPending ? 85 : kickoffPending ? 35 : liveFieldPos,
    down: xpPending || kickoffPending ? 1 : Math.max(1, liveDown),
    toGo: xpPending ? 15 : kickoffPending ? 10 : Math.max(1, liveYtg),
    quarter: liveQuarter,
    clock: snap ? snap.timeSecs : clockSeconds(current?.timeStr ?? ''),
    ...lineupScore,
    ...(xpPending ? { form: 'xp' as const } : kickoffPending ? { form: 'kickoff' as const } : kickNext ? { form: kickNext } : {}),
    // the look the other defense shows while the player picks a play, and the set its offense shows while he calls the defense
    ...(snap?.defLook && !xpPending && !kickoffPending ? { look: snap.defLook } : {}),
    ...(snap?.offSet && !xpPending && !kickoffPending && !kickNext ? { formation: formationForSet(snap.offSet) } : {}),
  };

  const feed = useMemo(() => [...shown].reverse(), [shown]);
  const drives = useMemo(() => parseDrives(shown), [shown]);
  const lastDrive = drives[drives.length - 1];
  const currentDrive = lastDrive && lastDrive.result === 'end' ? { plays: lastDrive.plays, yards: lastDrive.yards } : { plays: 0, yards: 0 };
  // The skill players of the team with the ball now (after a change of possession, not the team that ran the last play).
  const lineup = computeFatigueLineup(current ? { ...current, possession: livePoss } : null, setup.home.players, setup.away.players, autoSubsOn);
  const stats = useMemo(() => (activeTab === 'stats' && events.length ? session.boxSoFar().playerStats : null), [activeTab, session, events.length]);
  const lastPlay = feed.find(e => !isSeparator(e.type));

  // ── Sim ahead ──
  const [simHintDone, setSimHintDone] = useState(true);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from browser storage, after the first render
    try { setSimHintDone(window.localStorage.getItem(SIM_HINT_KEY) === 'done'); } catch { /* storage blocked: never nag */ }
  }, []);
  const retireSimHint = () => { setSimHintDone(true); try { window.localStorage.setItem(SIM_HINT_KEY, 'done'); } catch { /* storage blocked */ } };
  const simToEnd = (source: string) => {
    trackEvent('sim_to_end_clicked', { game_id: game.id, quarter: liveQuarter, source });
    const rest = session.drain();
    setEvents(prev => [...prev, ...rest]);
    setAnimDone(true); setSkipped(true); setPlaying(false); bump();
  };
  const simQuarter = (source: string) => {
    trackEvent('sim_quarter_clicked', { game_id: game.id, quarter: liveQuarter, source });
    retireSimHint();
    const made = session.simQuarter();
    if (made.length) setEvents(prev => [...prev, ...made]);
    setAnimDone(true); setPlaying(true); bump();
  };

  // ── Live Coach ──
  const setCalling = (on: boolean, source: string) => {
    session.setCalling(on);
    setPlaying(true);
    trackEvent(on ? 'live_coach_on' : 'live_coach_off', { game_id: game.id, source });
    bump();
  };
  const setCallingDefense = (on: boolean, source: string) => {
    session.setCallingDefense(on);
    try { window.localStorage.setItem(CALL_DEFENSE_KEY, on ? '1' : '0'); } catch { /* storage blocked */ }
    trackEvent(on ? 'live_coach_defense_on' : 'live_coach_defense_off', { game_id: game.id, source });
    bump();
  };
  const callPlay = (call: PlayCallType) => {
    trackEvent('live_coach_play_called', { game_id: game.id, play: call, down: coach?.down ?? null, distance: coach?.yardsToGo ?? null, field_pos: coach?.fieldPos ?? null, def_look: coach?.defLook ?? null });
    setChip(null);
    step(call);
    setPlaying(true);
  };
  const callDefense = (look: DefensiveLook) => {
    trackEvent('live_coach_defense_called', { game_id: game.id, look, off_set: coach?.offSet ?? null, down: coach?.down ?? null, distance: coach?.yardsToGo ?? null, field_pos: coach?.fieldPos ?? null });
    setChip(null);
    step(undefined, look);
    setPlaying(true);
  };
  /** Charge a timeout between plays. `elapsed` is how much of the wait for the snap the clock on screen has already run off. */
  const callTimeout = (elapsed: number) => {
    const made = session.timeout(elapsed);
    if (!made.length) return;
    setEvents(prev => [...prev, ...made]);
    setAnimDone(true);
    if (paused) setMenuAt(events.length + made.length);   // the same snap is still the player's to call: keep the menu up
    bump();
  };
  const userOnDefense = !!coach && session.calling() && !finished && !coach.isGameOver && coach.possession !== userSide
    && !coach.awaitingXpChoice && !coach.awaitingKickoffChoice;
  const userTimeoutsLeft = coach ? (userIsHome ? coach.homeTimeouts : coach.awayTimeouts) : 0;
  const timeoutSaves = coach?.pendingRunoff ?? 0;

  // ── Ask the Booth: the call last taken from Marcus or Tony, judged once its play is in, and the running record ──
  const boothFollow = useRef<BoothFollow | null>(null);
  const [boothRecord, setBoothRecord] = useState<BoothRecord>(EMPTY_BOOTH_RECORD);
  const [boothVerdict, setBoothVerdict] = useState<{ host: BoothHost; right: boolean; side: BoothFollow['side']; agreed?: boolean; atCount: number } | null>(null);
  useEffect(() => {
    const f = boothFollow.current;
    // Judged once every part of the play is on screen (a touchdown comes as its own line after the pass that scored it).
    if (!f || events.length <= f.fromIdx || session.peek()) return;
    boothFollow.current = null;
    const right = judgeFollow(f, events, userSide);
    /* eslint-disable react-hooks/set-state-in-effect -- the verdict follows the play it judges */
    setBoothVerdict(right === null ? null : { host: f.host, right, side: f.side, agreed: f.agreed, atCount: events.length });
    if (right === null) return;
    const hosts: BoothHost[] = f.agreed ? ['marcus', 'tony'] : [f.host];
    setBoothRecord(r => {
      const next = { ...r };
      for (const h of hosts) next[h] = { right: r[h].right + (right ? 1 : 0), wrong: r[h].wrong + (right ? 0 : 1) };
      return next;
    });
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [events, session, userSide]);
  const boothFor = (es: LiveEngineState, side: 'offense' | 'defense') => {
    const userScore = userIsHome ? es.homeScore : es.awayScore, oppScore = userIsHome ? es.awayScore : es.homeScore;
    const special = side === 'offense' && (es.awaitingXpChoice || es.awaitingKickoffChoice || !!es.awaitingTwoPointCall);
    return {
      situation: {
        quarter: es.overtime && es.quarter < 5 ? 5 : es.quarter,
        timeSecs: es.timeSecs, down: es.down, yardsToGo: es.yardsToGo, fieldPos: es.fieldPos,
        userLead: userScore - oppScore, timeoutsLeft: userIsHome ? es.homeTimeouts : es.awayTimeouts,
      },
      seed: es.quarter * 100000 + es.timeSecs * 10 + es.down,
      record: boothRecord,
      // only on the next snap: once another play has run, the verdict is old news
      lastVerdict: boothVerdict && !events.slice(boothVerdict.atCount).some(e => BOOTH_PLAY_TYPES.includes(e.type)) ? boothVerdict : null,
      onAsk: () => trackEvent('live_coach_booth_asked', { game_id: game.id, side }),
      onFollow: (take: BoothTake, agreed: boolean) => {
        boothFollow.current = { host: take.host, agreed, side: special ? 'special' : side, call: take.call, down: es.down, yardsToGo: es.yardsToGo, fromIdx: events.length };
        setBoothVerdict(null);
        trackEvent('live_coach_booth_followed', { game_id: game.id, host: take.host, agreed, call: take.call, side, down: es.down, distance: es.yardsToGo });
      },
    };
  };
  /** How the player's last called snap fared against the look it ran into, and his last defensive call against the play. */
  const lastRead = <T,>(pick: (e: PlayEvent) => T | null): T | null => {
    for (let i = events.length - 1; i >= 0; i--) {
      const read = pick(events[i]);
      if (read) return read;
      if (READ_STALE_TYPES.includes(events[i].type)) return null;   // stale once another snap or a kick has happened
    }
    return null;
  };

  /** The call the game is waiting for: the offense's play, or the look against theirs. */
  const callMenu = (compact: boolean) => {
    if (!snap) return null;
    const state = {
      quarter: snap.overtime && snap.quarter < 5 ? 5 : snap.quarter, timeStr: clockText(snap.timeSecs),
      homeScore: snap.homeScore, awayScore: snap.awayScore, homeAbbr, awayAbbr,
      down: snap.down, yardsToGo: snap.yardsToGo, fieldPos: snap.fieldPos,
    };
    const timeoutsRemaining = userIsHome ? snap.homeTimeouts : snap.awayTimeouts;
    if (session.needsDefenseCall()) {
      return (
        <DefenseCallMenu
          compact={compact}
          state={{ ...state, offenseAbbr: snap.possession === 'home' ? homeAbbr : awayAbbr }}
          offSet={snap.offSet!}
          lastRead={lastRead(e => (e.userDefCall ? { call: e.userDefCall, edge: e.userDefEdge ?? 0 } : null))}
          timeoutsRemaining={timeoutsRemaining}
          pendingRunoff={snap.pendingRunoff ?? 0}
          onCall={callDefense}
          onTimeout={() => callTimeout(0)}
          onStopCalling={() => setCallingDefense(false, 'menu')}
          onAutoSimRest={() => simToEnd('defense_call')}
          onSimQuarter={() => simQuarter('defense_call')}
          booth={boothFor(snap, 'defense')}
        />
      );
    }
    const fp = snap.fieldPos;
    return (
      <PlayCallMenu
        compact={compact}
        state={{ ...state, fieldDescription: fp === 50 ? '50' : fp < 50 ? `OWN ${fp}` : `OPP ${100 - fp}` }}
        isFourthDown={snap.down === 4}
        awaitingXpChoice={snap.awaitingXpChoice}
        awaitingTwoPointCall={!!snap.awaitingTwoPointCall}
        awaitingKickoffChoice={snap.awaitingKickoffChoice}
        timeoutsRemaining={timeoutsRemaining}
        pendingRunoff={snap.pendingRunoff ?? 0}
        defLook={snap.defLook ?? null}
        lastRead={lastRead(e => (e.defLook ? { look: e.defLook, edge: e.lookEdge ?? 0 } : null))}
        booth={boothFor(snap, 'offense')}
        onPlayCall={callPlay}
        onSimQuarter={() => simQuarter('playcall')}
        onAutoSimRest={() => simToEnd('playcall')}
        onToggleOff={() => setCalling(false, 'menu')}
      />
    );
  };

  // ── Around the country: the week's other games, their scores moving with this game's clock ──
  const userQuarter = liveScoreQuarter(finished, current?.quarter);
  const otherGames: LeagueScoreRow[] = (week ?? []).map(g => ({
    id: g.id,
    away: { abbr: g.away.abbr, color: g.away.color, score: g.away.byQuarter[userQuarter - 1] },
    home: { abbr: g.home.abbr, color: g.home.color, score: g.home.byQuarter[userQuarter - 1] },
    highlight: g.highlight,
    status: finished ? 'final' : 'live',
  }));

  const ranksCard = ranks && <MatchupRanksCard awayAbbr={awayAbbr} homeAbbr={homeAbbr} rows={ranks.rows} teamCount={ranks.teamCount} title="National Ranks" />;
  const quarterTable = (
    <QuarterScoreTable events={shown} homeAbbr={homeAbbr} awayAbbr={awayAbbr} homeColor={homeColor} awayColor={awayColor} homeTotal={liveHomeScore} awayTotal={liveAwayScore} />
  );
  const winProbability = (
    <WinProbabilityChart events={shown} totalEvents={session.length()} homeColor={homeColor} awayColor={awayColor} homeAbbr={homeAbbr} awayAbbr={awayAbbr} userIsHome={userIsHome} />
  );
  const won = userIsHome ? liveHomeScore > liveAwayScore : liveAwayScore > liveHomeScore;

  return (
    <>
      <div className={`${sim3d ? 'max-w-7xl' : 'max-w-6xl'} mx-auto flex flex-col lg:flex-row items-start gap-4`}>
        {/* Main game content */}
        <div className="flex-1 min-w-0 space-y-3">

          {/* Game over, pinned to the top when the game ends */}
          {finished && settled && (
            <div className="bg-[var(--surface)] border-2 border-green-300 rounded-xl p-6 text-center space-y-4">
              <div className="text-sm font-bold uppercase tracking-wider text-green-600">Game Over</div>
              <div className="flex items-center justify-center gap-6">
                <div className="text-center">
                  <div className="text-xs text-[var(--text-sec)]">{awayAbbr}</div>
                  <div className="text-3xl font-black team-color-text" style={teamColorStyle(awayColor)}>{liveAwayScore}</div>
                </div>
                <div className="text-[var(--text-sec)] text-xl">–</div>
                <div className="text-center">
                  <div className="text-xs text-[var(--text-sec)]">{homeAbbr}</div>
                  <div className="text-3xl font-black team-color-text" style={teamColorStyle(homeColor)}>{liveHomeScore}</div>
                </div>
              </div>
              <span className={`inline-flex items-center font-semibold rounded-full px-3 py-1 text-sm ${won ? 'bg-green-100 text-green-600' : 'bg-red-100 text-red-600'}`}>
                {won ? 'Victory!' : 'Defeat'}
              </span>
              <div>
                {saved === 'yes' ? (
                  <Link href="/league" className="inline-flex items-center justify-center gap-2 font-semibold rounded-lg transition-all duration-150 active:scale-[0.98] bg-blue-600 hover:bg-blue-500 text-white shadow-lg shadow-blue-600/20 px-4 py-2 text-sm">
                    Continue →
                  </Link>
                ) : (
                  <button onClick={saved === 'failed' ? save : undefined} disabled={saved !== 'failed'}
                    className="inline-flex items-center justify-center gap-2 font-semibold rounded-lg transition-all duration-150 bg-blue-600 hover:bg-blue-500 text-white shadow-lg shadow-blue-600/20 px-4 py-2 text-sm disabled:opacity-75 disabled:cursor-progress">
                    {saved === 'failed' ? 'Try again' : 'Saving…'}
                  </button>
                )}
                {saved === 'yes' && (
                  <p className="text-[10px] text-green-600 mt-2">
                    Game result saved automatically. The rest of week {setup.week} has been played.{' '}
                    <Link href={`/league/game/${game.id}`} className="font-semibold underline">Box score</Link>
                  </p>
                )}
                {saved === 'saving' && <p className="text-[10px] text-[var(--text-sec)] mt-2">Saving the result and playing the rest of the week…</p>}
                {saved === 'failed' && <p className="text-[10px] text-red-600 mt-2">The result could not be saved.</p>}
              </div>
            </div>
          )}

          <ScoreBug
            homeAbbr={homeAbbr} awayAbbr={awayAbbr} homeColor={homeColor} awayColor={awayColor}
            homeScore={liveHomeScore} awayScore={liveAwayScore}
            quarter={liveQuarter} timeStr={tickingTime}
            possession={livePoss} down={liveDown} yardsToGo={liveYtg} fieldPos={liveFieldPos}
            isFinished={finished && settled} isPlaying={playing && !paused && !finished}
            drivePlays={currentDrive.plays} driveYards={currentDrive.yards}
            homeTimeouts={liveHomeTimeouts} awayTimeouts={liveAwayTimeouts}
            lastPlayDescription={lastPlay ? withPlayIcon(lastPlay) : null}
          />

          {/* Where the two teams rank, before kickoff */}
          {events.length === 0 && !finished && ranksCard}

          {/* The field. In 3D the box takes a broadcast shape: square on a phone (shorter while a call is up, so the
              call fits under it), widescreen from a tablet up. `isolate` keeps the 3D layer under the page's sticky header. */}
          <div className={`relative isolate ${sim3d ? `${paused ? 'aspect-video' : 'aspect-square'} sm:aspect-[4/3] md:aspect-video` : ''}`}>
            <AnimatedField
              event={snap ? {
                id: -1, type: 'run' as const, description: '', quarter: snap.quarter, timeStr: liveTime,
                possession: snap.possession, fieldPos: snap.fieldPos, down: snap.down, yardsToGo: snap.yardsToGo, yardsGained: 0,
                homeScore: snap.homeScore, awayScore: snap.awayScore, isScoring: false,
              } : current}
              prevEvent={previous}
              look={snap ? (snap.defLook ?? null) : (current?.defLook ?? current?.userDefCall ?? null)}
              homeColor={home.primaryColor} awayColor={away.primaryColor} homeAbbr={homeAbbr} awayAbbr={awayAbbr}
              isPlaying={playing && !paused} animationSpeed={SPEED_MS[speed]} onAnimationComplete={() => setAnimDone(true)}
              driveYards={currentDrive.yards} drivePossession={snap?.possession ?? current?.possession} userSide={userSide}
            />
            <LiveSim3D
              enabled={sim3d}
              event={current} nextEvent={upNext} disabled={instant} state={simState}
              homeTeam={{ abbreviation: homeAbbr, name: home.school, primaryColor: home.primaryColor, secondaryColor: home.secondaryColor }}
              awayTeam={{ abbreviation: awayAbbr, name: away.school, primaryColor: away.primaryColor, secondaryColor: away.secondaryColor }}
              homePlayers={setup.home.players} awayPlayers={setup.away.players}
              clock={{ secs: clockSeconds(tickingTime), quarter: liveQuarter }}
              onActiveChange={setSim3dActive} onPlayResult={setSim3dResultId}
            />
            {/* the 3D sim calls the result itself, after the play: the chip would announce it at the snap */}
            {chip && !sim3d && <OutcomeChip chip={chip} />}
          </div>

          {/* Call the play: on a phone it sits right under the field, so the call and its result are on one screen.
              From a laptop up it is in the column on the right. */}
          {paused && <div data-play-call-slot className="lg:hidden"><FullscreenOverlay>{callMenu(true)}</FullscreenOverlay></div>}

          <DriveRibbon plays={currentDrive.plays} yards={currentDrive.yards} down={liveDown} yardsToGo={liveYtg} fieldPos={liveFieldPos} possession={livePoss} homeAbbr={homeAbbr} awayAbbr={awayAbbr} />

          {/* Score by quarter. On a phone it is under the tabs, so the field and the controls stay above the fold. */}
          <div className="hidden sm:block bg-[var(--surface)] border border-[var(--border)] rounded-xl px-6 py-2">{quarterTable}</div>

          {!simHintDone && !finished && events.length >= 8 && !instant && liveQuarter <= 4 && (
            <SimQuarterHint quarter={liveQuarter} gameId={game.id} onSim={() => simQuarter('hint')} onSimToEnd={() => { retireSimHint(); simToEnd('hint'); }} onDismiss={retireSimHint} />
          )}

          <GameControls
            finished={finished} running={playing && !paused} quarter={liveQuarter} speed={speed}
            onPlayPause={() => setPlaying(!(playing && !paused))}
            onSimQuarter={() => simQuarter('controls')} onSimToEnd={() => simToEnd('controls')} onSpeed={setSpeed}
          >
            {!finished && (
              <GameToggle on={show3d} onColor="bg-blue-600 text-white hover:bg-blue-700" disabled={blocked} onClick={() => setSim3dOn(!sim3dOn)}
                title={quota?.capped
                  ? `Free players get ${SIM3D_WEEKLY_FREE_GAMES} live 3D games a week (a game counts once you've watched a quarter in 3D). Premium is unlimited.`
                  : 'Watch every play in the 3D sim (loads a 10 MB player model once)'}>
                🎥 3D Sim {show3d ? 'ON' : 'OFF'}
                {quota?.capped && !isPremium && (
                  <span className={`ml-1.5 rounded px-1 text-[10px] font-bold ${show3d ? 'bg-white/20 text-white' : 'bg-[var(--border)] text-[var(--text-sec)]'}`}>
                    {blocked ? '0 left' : quota.thisGameCounted ? `${quota.left} left` : `${quota.left} of ${SIM3D_WEEKLY_FREE_GAMES} left`}
                  </span>
                )}
              </GameToggle>
            )}
            {!finished && (
              <GameToggle on={session.calling()} onColor="bg-green-600 text-white hover:bg-green-700" disabled={!session.calling() && !session.canCoach()}
                onClick={() => setCalling(!session.calling(), 'toolbar')} title="Take control of every user offensive snap">
                🎯 Live Coach {session.calling() ? 'ON' : 'OFF'}
              </GameToggle>
            )}
            {!finished && session.calling() && (
              <GameToggle on={session.callingDefense()} onColor="bg-slate-700 text-white hover:bg-slate-800" onClick={() => setCallingDefense(!session.callingDefense(), 'toolbar')}
                title="Also call the defense: read the offense's formation and pick a look before every opponent snap">
                🛡️ Call Defense {session.callingDefense() ? 'ON' : 'OFF'}
              </GameToggle>
            )}
            {userOnDefense && (
              <GameToggle on onColor="bg-blue-600 text-white hover:bg-blue-700" disabled={userTimeoutsLeft <= 0}
                onClick={() => callTimeout(coach && clock != null ? Math.max(0, coach.timeSecs - clock) : 0)}
                title={userTimeoutsLeft <= 0 ? 'No timeouts left this half'
                  : timeoutSaves > 0 ? `Stop the clock — saves ${timeoutSaves}s of runoff`
                  : 'Clock is already stopped — a timeout won\'t save time right now'}>
                ⏱️ Timeout ({userTimeoutsLeft})
              </GameToggle>
            )}
            {!finished && (
              <GameToggle on={autoSubsOn} onColor="bg-teal-600 text-white hover:bg-teal-700" onClick={() => setAutoSubsOn(!autoSubsOn)}
                title="Rest tired skill players for a play (shown on the On the Field card)">
                🔄 Auto-subs {autoSubsOn ? 'ON' : 'OFF'}
              </GameToggle>
            )}
          </GameControls>
          {!finished && !session.calling() && !session.canCoach() && (
            <p className="text-xs text-[var(--text-sec)] px-1">Live Coach can&apos;t be switched on once a watched game reaches overtime.</p>
          )}
          {blocked && !isPremium && (
            <p className="text-xs text-[var(--text-sec)] px-1">
              You have used this week&apos;s {SIM3D_WEEKLY_FREE_GAMES} free 3D games. This game plays in 2D; the allowance resets on Monday. Premium has no limit.
            </p>
          )}

          <div className="hidden sm:block">{winProbability}</div>

          <GameTabBar active={activeTab} onChange={setActiveTab} />
          <div className="min-h-[400px]">
            {activeTab === 'gamecast' && (
              <div className="space-y-3">
                {!finished && lineup.length > 0 && <OnTheFieldCard slots={lineup} offenseAbbr={livePoss === 'home' ? homeAbbr : awayAbbr} autoSubsOn={autoSubsOn} />}
                {at && at === current && isTurnover(at.type) && <TurnoverAlert event={at} />}
                {feed.length > 0 && <AllPlaysCard events={feed} homeColor={homeColor} awayColor={awayColor} />}
              </div>
            )}
            {activeTab === 'play-by-play' && <PlayByPlayCard events={feed} homeAbbr={homeAbbr} awayAbbr={awayAbbr} homeColor={homeColor} awayColor={awayColor} />}
            {activeTab === 'drives' && (
              <div className="bg-[var(--surface)] border border-[var(--border)] rounded-lg p-4">
                <DriveChart drives={drives} homeColor={homeColor} awayColor={awayColor} homeAbbr={homeAbbr} awayAbbr={awayAbbr} />
              </div>
            )}
            {activeTab === 'stats' && (
              <StatLeadersCard stats={stats} homePlayers={setup.home.players} awayPlayers={setup.away.players} homeAbbr={homeAbbr} awayAbbr={awayAbbr} homeColor={homeColor} awayColor={awayColor} />
            )}
          </div>

          <div className="sm:hidden bg-[var(--surface)] border border-[var(--border)] rounded-xl px-4 py-2">{quarterTable}</div>
          <div className="sm:hidden">{winProbability}</div>
        </div>

        {/* Right column: the play call (laptop up), the live feed and the week's other scores */}
        <div className="w-full lg:w-72 shrink-0 space-y-2">
          <div className="lg:sticky lg:top-20 space-y-3">
            {/* The play call shares one fixed-height slot with the live feed: the menu on the player's snap, the feed otherwise. */}
            <div data-play-call-slot className="hidden lg:block">
              {paused && <div className="min-h-[22rem]">{callMenu(false)}</div>}
            </div>
            {feed.length > 0 && (
              <LiveFeed events={feed} className={session.coaching() ? (paused ? 'lg:hidden' : 'lg:min-h-[22rem]') : ''} listClassName={session.coaching() ? 'lg:max-h-[20rem]' : ''} />
            )}
            {otherGames.length > 0 && <AroundTheLeague games={otherGames} quarter={userQuarter} finished={finished} title="Around the Country" />}
          </div>
        </div>
      </div>

      {pregameOpen && !finished && events.length === 0 && (
        <PregameShowModal show={pregameShow} ranks={ranksCard || undefined} autoOff={pregameAutoOff} onToggleAutoOff={togglePregameAutoOff} onClose={closePregame} />
      )}
    </>
  );
}
