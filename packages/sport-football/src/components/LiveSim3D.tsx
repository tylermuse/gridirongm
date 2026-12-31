'use client';

/**
 * Live 3D sim cutaway — the chase-cam sim (public/chase-cam/, three.js, CC BY
 * player model) runs in an iframe over the 2D field and animates every
 * scrimmage / special-teams play as it happens. The engines stay the source
 * of truth: each event is sent to the sim with the real spot, down and score
 * (see liveSim3d.ts) and the sim replies when the play (plus a short post-play
 * beat) is over, which releases the page to advance.
 *
 * Toggle lives in the game controls ("3D Sim"); the choice is remembered per
 * browser. `?sim3d=1|0` in the URL overrides it. With no saved choice, new devices
 * start on or off by the default-on test arm (see sim3dTestArm). The iframe is created once
 * when the mode is on (≈10 MB: model + three.js) and stays mounted so later
 * plays start instantly and stays on screen between plays (pre-snap formation at
 * the current spot) so the view never flips back and forth with the 2D field.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { PlayEvent } from '../sim/playByPlay';
import { getDeviceId, DEVICE_CREATED_KEY, trackEvent } from '@bs/core/analytics/track';
import { isRealPhoto, sampleSkinFromPhoto, toSimPlay, toSimTeam, type SimFormation, type SimNamedPlayer, type SimPlayerLike, type SimStateMessage, type SimTeam } from '../sim3d/liveSim3d';
import { countPlay, emptyCounts, readVideoCounts, saveVideoCounts, videoFor, videoPlaysOn, VIDEO_PLAY_NAMES, type VideoCounts, type VideoPlayKey } from '../sim3d/videoPlays';

/** A defensive call the user just made is shown set for this long before the ball is snapped (ms). */
const LOOK_HOLD_MS = 900;
/** The offense lines up in a different formation for this snap than the one on screen (the call decided it, e.g. an I-formation run
 *  after the sim waited in the shotgun): the new line-up is shown this long before the snap, so nobody jumps into place at the snap. */
const FORM_HOLD_MS = 650;

/** Skin tones measured from real headshots, per photo URL, for the whole session (null = couldn't read it). */
const photoSkinCache = new Map<string, string | null>();
const STARTERS: Record<string, number> = { QB: 1, RB: 1, WR: 3, TE: 1, OL: 5, DL: 4, LB: 3, CB: 2, S: 2, K: 1, P: 1 };
function starterPhotos(players: SimPlayerLike[] | undefined): string[] {
  const seen: Record<string, number> = {}; const out: string[] = [];
  for (const p of players ?? []) {
    const k = STARTERS[p.position]; if (!k) continue;
    seen[p.position] = (seen[p.position] ?? 0) + 1;
    if (seen[p.position] <= k && isRealPhoto(p.photoUrl)) out.push(p.photoUrl);
  }
  return out;
}

const SIM_BUILD = 'b23g';   // bump with public/chase-cam/index.html so browsers never serve a cached sim
/** The sim as the game embeds it: the MakeHuman-based player (mh2) with the motion pass. Used by the scoring-play replay too.
 *  `speed` is the playback rate. The sim's clock is in real seconds (b21a), so 1 is real time: a play then averages 7.5 s on screen against 4.6 s
 *  before b21a, and a whole game drags (Tyler: "crazy slow"). 1.5, the rate the game ran at before b21a, averages 5.2 s; 1.75 matches the old 4.6 s.
 *  The timing between players stays real at any rate (throw, handoff, routes); everything is just fast-forwarded by this much.
 *  `run` fast-forwards handoff runs by that much more (1.33 on top of 1.5 is 2x) up to the line, and to the tackle on a short gain: at 1.5x passes read fine
 *  but runs still looked slow (Tyler), because a real back takes 2.5 s to reach the line. Play action gets the same rate through the fake and the drop (b21e):
 *  the fake is a handoff's timing plus the drop, so at 1.5x it crawled next to the runs (Tyler: "play action is super slow"). It is 1 (off) when left out. */
export const SIM_URL = `/chase-cam/index.html?embed=1&model=fp27&motion=2&speed=1.5&run=1.33&v=${SIM_BUILD}`;
/** The live sim adds the lighting pass (reflections, ambient occlusion, depth of field) on desktop-class screens only: on phones it costs too much frame time.
 *  Overrides from the game page's own URL: `?simLook=0|2`, `?simModel=mh2` (the previous player, with body types and faces; the default is the sculpted fp27), `?simMotion=0`, `?simSplits=1.6` (yards between offensive linemen; the sim's own is 2.55, real is about 1.55), `?simSpeed=1` (playback rate; 1 is real time), `?simRun=1.5` (extra rate for handoff runs; 1 is off). */
function simSrc(): string {
  if (typeof window === 'undefined') return SIM_URL;
  const q = new URLSearchParams(window.location.search);
  if (videoPlaysOn()) {   // the video-players test page: same messages, same 3D players for whatever has no film (videoPlays.ts)
    const rate = q.get('clipSpeed');
    return SIM_URL.replace('/chase-cam/', '/video-plays-app/') + (rate && /^\d(\.\d+)?$/.test(rate) ? `&clipspeed=${rate}` : '');
  }
  let src = SIM_URL;
  if (q.get('simModel') === 'mh2') src = src.replace('model=fp27', 'model=mh2');
  if (q.get('simMotion') === '0') src = src.replace('&motion=2', '');
  const splits = q.get('simSplits');
  if (splits && /^[12](\.\d+)?$/.test(splits)) src += `&splits=${splits}`;
  const speed = q.get('simSpeed');
  if (speed && /^\d(\.\d+)?$/.test(speed)) src = src.replace(/speed=[^&]*/, `speed=${speed}`);
  const run = q.get('simRun');
  if (run && /^\d(\.\d+)?$/.test(run)) src = src.replace(/&run=[^&]*/, `&run=${run}`);
  const look = q.get('simLook');
  const desktop = window.matchMedia?.('(pointer: fine)').matches && window.innerWidth >= 900;
  if (look === '2' || (look !== '0' && desktop)) src += '&look=2';
  return src;
}
const STORAGE_KEY = 'bsgm.sim3d';
const VIEW_KEY = 'bsgm.sim3d.view';

type SimCam = 'low' | 'wide' | 'broadcast' | 'high';
type SimLighting = 'day' | 'night';
const CAM_LABELS: [SimCam, string][] = [['low', 'Chase'], ['wide', 'Wide'], ['broadcast', 'Broadcast'], ['high', 'High']];

/** Camera angle + day/night for the sim, remembered per browser. */
function useSimView(): [{ cam: SimCam; lighting: SimLighting }, (v: Partial<{ cam: SimCam; lighting: SimLighting }>) => void] {
  const [view, setViewState] = useState<{ cam: SimCam; lighting: SimLighting }>({ cam: 'low', lighting: 'day' });
  useEffect(() => {
    let saved: { cam?: SimCam; lighting?: SimLighting } | null = null;
    try { saved = JSON.parse(window.localStorage.getItem(VIEW_KEY) || 'null'); } catch { /* storage blocked / bad json */ }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time sync from browser state on mount
    if (saved) setViewState(v => ({ cam: saved?.cam ?? v.cam, lighting: saved?.lighting ?? v.lighting }));
  }, []);
  const setView = useCallback((patch: Partial<{ cam: SimCam; lighting: SimLighting }>) => {
    setViewState(v => { const next = { ...v, ...patch }; try { window.localStorage.setItem(VIEW_KEY, JSON.stringify(next)); } catch { /* storage blocked */ } return next; });
  }, []);
  return [view, setView];
}

/**
 * Default-on test (from 2026-11-06). The launch experiment showed devices with 3D on come back ~2× as often, but
 * those devices chose 3D themselves. To measure what 3D causes, a device first seen after this shipped that has
 * no saved 3D choice is put, once and at random, in arm 'on' (3D starts on) or 'off' (starts off, as before).
 * Everyone can still toggle; a saved choice always wins. Results: /admin/analytics → 3D Live Sim → Default-on test.
 * Set SIM3D_DEFAULT_TEST to false to stop enrolling (devices already in an arm keep it, so the read stays clean).
 *
 * ENDED 2026-12-12. With ~1,400 devices per arm, starting in 3D hurt retention (7+ day return 10.1% vs 13.8%,
 * active 2+ days 33.9% vs 38.2%, sessions/device 4.05 vs 5.16) and did not move Premium. 3D is now off by
 * default for everyone without a saved choice, including devices in the old 'on' arm; the arm label is kept
 * so existing events still carry it. Read the test card only up to this date.
 */
const SIM3D_DEFAULT_TEST = false;
const SIM3D_DEFAULT_ON = false;
const ARM_KEY = 'bsgm.sim3d.arm';
export type Sim3DArm = 'on' | 'off';

/** This device's default-on test arm, assigning one if it qualifies; null = not in the test. Client only. */
export function sim3dTestArm(): Sim3DArm | null {
  if (typeof window === 'undefined') return null;
  try {
    const ls = window.localStorage;
    const saved = ls.getItem(ARM_KEY);
    if (saved === 'on' || saved === 'off') return saved;
    if (!SIM3D_DEFAULT_TEST) return null;
    getDeviceId();                                     // a brand-new device gets its id + created stamp here
    if (!ls.getItem(DEVICE_CREATED_KEY)) return null;  // device predates the test
    if (ls.getItem(STORAGE_KEY) !== null) return null; // already made its own 3D choice
    const arm: Sim3DArm = Math.random() < 0.5 ? 'on' : 'off';
    ls.setItem(ARM_KEY, arm);
    return arm;
  } catch { return null; }
}

/** The browser's 3D choice: the ?sim3d= override, else the saved choice, else off (the default-on test has ended). Client only. */
export function readSim3DPref(): boolean {
  if (typeof window === 'undefined') return false;
  const q = new URLSearchParams(window.location.search).get('sim3d');
  if (q !== null) return q === '1' || q === 'on';
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved !== null) return saved === '1';
  } catch { return false; }
  return SIM3D_DEFAULT_ON;
}

/** This browser turned the 3D sim off itself (not just "never chose"): other 3D features stay off too. Client only. */
export function sim3dOptedOut(): boolean {
  if (typeof window === 'undefined') return false;
  try { return window.localStorage.getItem(STORAGE_KEY) === '0'; } catch { return false; }
}

/** Real-roster players (imported photos): each starter's skin tone, read off his headshot once per session. */
export function usePhotoSkins(enabled: boolean, homePlayers?: SimPlayerLike[], awayPlayers?: SimPlayerLike[]): Record<string, string> {
  const [photoSkins, setPhotoSkins] = useState<Record<string, string>>({});
  const photoKey = [...starterPhotos(homePlayers), ...starterPhotos(awayPlayers)].join('|');
  useEffect(() => {
    if (!enabled || !photoKey) return;
    let live = true;
    const urls = photoKey.split('|').filter(u => !photoSkinCache.has(u));
    const known = () => Object.fromEntries([...photoSkinCache].filter((e): e is [string, string] => !!e[1]));
    // nothing new to measure: the tones already read this session are handed over the same way, a tick later
    Promise.all(urls.map(u => sampleSkinFromPhoto(u).then(s => { photoSkinCache.set(u, s); }))).then(() => { if (live) setPhotoSkins(known()); });
    return () => { live = false; };
  }, [enabled, photoKey]);
  return photoSkins;
}

export function useSim3DMode(): [boolean, (on: boolean) => void] {
  const [on, setOnState] = useState(false);
  useEffect(() => {
    // effect-gated read of URL / localStorage so SSR and the first client render agree (no hydration mismatch)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time sync from browser state on mount
    setOnState(readSim3DPref());
  }, []);
  const setOn = useCallback((v: boolean) => {
    setOnState(v);
    try { window.localStorage.setItem(STORAGE_KEY, v ? '1' : '0'); } catch { /* storage blocked */ }
  }, []);
  return [on, setOn];
}

type TeamLike = { abbreviation: string; name: string; primaryColor: string; secondaryColor: string };

export function LiveSim3D({
  enabled,
  event,
  nextEvent,
  disabled,
  homeTeam,
  awayTeam,
  homePlayers,
  awayPlayers,
  clock,
  state,
  onActiveChange,
  onPlayDead,
  onPlayResult,
}: {
  enabled: boolean;
  event: PlayEvent | null;
  /** the event after this one, when the page already has it (a lost fumble is logged right after its run) */
  nextEvent?: PlayEvent | null;
  /** Current situation (spot, down, score, clock) for the pre-snap formation between plays — e.g. the two-point try at the 3 while the user picks a play */
  state: SimStateMessage['pre'] & { possession: 'home' | 'away'; form?: 'xp' | 'kickoff' | 'punt' | 'fg'; look?: SimStateMessage['look']; formation?: SimFormation } | null;
  /** e.g. speed === 'max' or the user skipped to the end: never hold the game */
  disabled?: boolean;
  homeTeam: TeamLike | null;
  awayTeam: TeamLike | null;
  /** Rosters in depth-chart order: starters' jersey numbers and skin tones go on the 3D players */
  homePlayers?: SimNamedPlayer[];
  awayPlayers?: SimNamedPlayer[];
  /** The clock the page's scorebug shows right now (it runs between plays) — mirrored on the 3D scorebug */
  clock?: { secs: number; quarter: number } | null;
  onActiveChange: (active: boolean) => void;
  /** the play is dead in 3D (whistle): the page can show its play-by-play line now, before the result callout */
  onPlayDead?: (eventId: number) => void;
  /** the result banner is up in 3D: the page shows the play-by-play line and feed entry now, not before */
  onPlayResult?: (eventId: number) => void;
}) {
  // A background tab stops requestAnimationFrame, so the sim can't finish a play and the page sat waiting on it — the CPU's
  // drive froze until you came back. While the tab is hidden the sim steps aside (the game advances as without 3D) and
  // re-forms at the current situation when you return.
  const [tabHidden, setTabHidden] = useState(false);
  useEffect(() => {
    const on = () => setTabHidden(document.visibilityState === 'hidden');
    on(); document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);
  const off = !!disabled || tabHidden;
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [active, setActive] = useState(false);
  const [counts, setCounts] = useState<VideoCounts | null>(null);   // video-players test only: how often each film has played
  const [view, setView] = useSimView();
  const activeIdRef = useRef<number | null>(null);
  const lastIdRef = useRef<number | null>(null);
  const activeRef = useRef(false);
  /** Pending "show the called look, then snap" delay (see LOOK_HOLD_MS) */
  const holdTimerRef = useRef<number | null>(null);
  /** The offensive formation the sim has on the field now (the last one sent with a state or a play; the sim's default is the shotgun) */
  const shownFormRef = useRef<SimFormation>('shotgun');

  const setActiveBoth = useCallback((v: boolean) => {
    if (activeRef.current === v) return;
    activeRef.current = v; setActive(v); onActiveChange(v);
  }, [onActiveChange]);

  const post = useCallback((m: unknown) => {
    const w = frameRef.current?.contentWindow; if (!w) return;
    try { w.postMessage(m, window.location.origin); } catch { /* frame gone */ }
  }, []);
  // A state or play message carries the snap time of its play, and the sim puts that on its scorebug. The page's clock has
  // usually run on since, so the 3D bug jumped back until the next tick (or sat there, once the page's clock had stopped).
  // Send the page's clock right behind every such message.
  const clockRef = useRef(clock);
  useEffect(() => { clockRef.current = clock; });
  const postClock = useCallback(() => {
    const c = clockRef.current;
    if (c) post({ type: 'bsgm:clock', clock: c.secs, quarter: c.quarter });
  }, [post]);

  // Messages from the sim: ready / done / error
  useEffect(() => {
    if (!enabled) return;
    const onMsg = (ev: MessageEvent) => {
      if (ev.source !== frameRef.current?.contentWindow) return;
      const m = ev.data as { type?: string; id?: number; message?: string } | null;
      if (!m || typeof m !== 'object') return;
      // a play the sim had queued behind another starts when that one ends, and puts its own snap time on the bug then
      if (m.type === 'bsgm:dead' || m.type === 'bsgm:result' || m.type === 'bsgm:done') postClock();
      if (m.type === 'bsgm:ready') { setReady(true); setFailed(null); }
      else if (m.type === 'bsgm:dead') { if (m.id != null && m.id === activeIdRef.current) onPlayDead?.(m.id); }
      else if (m.type === 'bsgm:result') { if (m.id != null && m.id === activeIdRef.current) onPlayResult?.(m.id); }
      else if (m.type === 'bsgm:done') { if (m.id === activeIdRef.current) { activeIdRef.current = null; setActiveBoth(false); } }
      else if (m.type === 'bsgm:film') { const f = ev.data as { key: string | null; why?: string }; const c = countPlay(readVideoCounts(), f.key, f.why); saveVideoCounts(c); setCounts(c); }
      else if (m.type === 'bsgm:perf') { const perf: Record<string, unknown> = { ...m }; delete perf.type; trackEvent('sim3d_perf', perf); }   // frame rate + quality tier the sim settled on (one per page load)
      else if (m.type === 'bsgm:error') { setFailed(m.message || 'failed to load'); setActiveBoth(false); }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [enabled, setActiveBoth, onPlayDead, onPlayResult, postClock]);

  // Until the sim says ready, ask it every second: its ready message can land before this
  // listener exists (dev double-mount, a cached iframe), and a lost ready meant the sim ran the
  // whole game as its demo teams at the wrong spot.
  useEffect(() => {
    if (!enabled || ready) return;
    const iv = window.setInterval(() => post({ type: 'bsgm:hello' }), 1000);
    return () => window.clearInterval(iv);
  }, [enabled, ready, post]);

  // Team colours → sim (once ready, and whenever the matchup changes)
  // Real-roster players (imported photos): read each starter's skin tone off his headshot once, then re-send the lineup
  const photoSkins = usePhotoSkins(enabled, homePlayers, awayPlayers);
  const homeSim: SimTeam | null = homeTeam ? toSimTeam(homeTeam, 'home', homePlayers, photoSkins) : null;
  const awaySim: SimTeam | null = awayTeam ? toSimTeam(awayTeam, 'away', awayPlayers, photoSkins) : null;
  const homeKey = JSON.stringify(homeSim), awayKey = JSON.stringify(awaySim);
  useEffect(() => {
    if (!enabled || !ready || !homeSim || !awaySim) return;
    post({ type: 'bsgm:setup', home: homeSim, away: awaySim });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, ready, homeKey, awayKey, post]);

  // Camera angle / lighting → sim (on ready and whenever they change)
  useEffect(() => {
    if (!enabled || !ready) return;
    post({ type: 'bsgm:view', cam: view.cam, lighting: view.lighting });
  }, [enabled, ready, view.cam, view.lighting, post]);

  // Situation → sim while idle, so the formation between plays sits at the real spot (after a score, at the 3 for a two-point try…)
  const stateKey = state ? JSON.stringify(state) : '';
  const lastPlayPreRef = useRef('');
  useEffect(() => {
    if (!enabled || !ready || !state || active) return;
    if (tabHidden) return;
    if (stateKey === lastPlayPreRef.current) return;   // still the situation of the play just shown: the sim already moved on to its result
    const { possession, form, look, formation, ...pre } = state;
    shownFormRef.current = (!form && formation) || 'shotgun';   // the sim falls back to the shotgun for a state with no formation (a kick unit included)
    post({ type: 'bsgm:state', possession, pre, ...(form ? { form } : {}), ...(look ? { look } : {}), ...(formation && !form ? { formation } : {}) } satisfies SimStateMessage);
    postClock();
  }, [enabled, ready, stateKey, active, post, postClock, tabHidden]);   // eslint-disable-line react-hooks/exhaustive-deps -- state is keyed by stateKey

  // Game clock → 3D scorebug, always (the page's clock runs during the play; without this the 3D bug sat at the snap time)
  const clockKey = clock ? `${clock.quarter}:${clock.secs}` : '';
  useEffect(() => {
    if (!enabled || !ready || !clock) return;
    post({ type: 'bsgm:clock', clock: clock.secs, quarter: clock.quarter });
  }, [enabled, ready, clockKey, post]);   // eslint-disable-line react-hooks/exhaustive-deps -- clock is keyed by clockKey

  // New event → send it to the sim and hold the game until it reports done
  useEffect(() => {
    if (!enabled || !event || !ready || failed) return;
    if (off) { lastIdRef.current = event.id; return; }   // skipped while hidden / at max speed: never replay it later
    if (lastIdRef.current === event.id) return;
    lastIdRef.current = event.id;
    const play = toSimPlay(event, { home: homePlayers ?? [], away: awayPlayers ?? [], photoSkins }, nextEvent);
    if (!play) return;   // nothing to picture (kickoff, fumble, XP, penalty…): the 2D field carries it
    const msg = videoPlaysOn() ? { ...play, ...videoFor(play) } : play;   // which film shows this result, or why none does
    activeIdRef.current = play.id;
    lastPlayPreRef.current = JSON.stringify({ possession: play.possession, ...play.pre });
    setActiveBoth(true);
    const newForm = !!play.formation && play.formation !== shownFormRef.current;
    if (play.formation) shownFormRef.current = play.formation;
    if ((event.userDefCall && play.look) || newForm) {
      // The user just called this look: line the defense up in it and let it be seen before the snap. (On the user's own
      // snaps the CPU's look has been on the field the whole time they were choosing, so those go straight to the play.)
      // Same when the offense lines up differently for this snap than what's on screen: show the new formation, then snap.
      post({ type: 'bsgm:state', possession: play.possession, pre: play.pre, ...(play.look ? { look: play.look } : {}), ...(play.formation ? { formation: play.formation } : {}) } satisfies SimStateMessage);
      postClock();
      holdTimerRef.current = window.setTimeout(() => { holdTimerRef.current = null; if (activeIdRef.current === play.id) { post(msg); postClock(); } },
        event.userDefCall && play.look ? LOOK_HOLD_MS : FORM_HOLD_MS);
    } else {
      post(msg);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- rosters/skins only label the play; a change must not re-send it
  }, [enabled, event, off, ready, failed, post, postClock, setActiveBoth]);

  // Bail out if playback gets disabled mid-play (skip to end / max speed) or the mode is switched off
  useEffect(() => {
    if ((off || !enabled) && activeRef.current) {
      if (holdTimerRef.current != null) { window.clearTimeout(holdTimerRef.current); holdTimerRef.current = null; }
      post({ type: 'bsgm:skip' }); activeIdRef.current = null; setActiveBoth(false);
    }
  }, [off, enabled, post, setActiveBoth]);

  // Unmount → never leave the page held
  useEffect(() => () => { if (activeRef.current) onActiveChange(false); }, [onActiveChange]);
  useEffect(() => () => { if (holdTimerRef.current != null) window.clearTimeout(holdTimerRef.current); }, []);

  if (!enabled) return null;
  const video = videoPlaysOn();
  return (
    <div ref={boxRef} className="absolute inset-0 z-30 overflow-hidden rounded-lg bg-black">
      <iframe
        ref={frameRef}
        src={simSrc()}
        title="3D live sim"
        allow="autoplay"
        className="h-full w-full border-0"
      />
      {!ready && !failed && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/70 text-sm font-semibold text-white">
          Loading 3D sim…
        </div>
      )}
      {failed && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/80 text-xs text-white">
          3D sim unavailable ({failed}) — showing the 2D field
        </div>
      )}
      {ready && !failed && !video && (
        /* phones: one small chip that cycles the camera, plus the day/night icon — the full pill row covered a third of the frame */
        <div className="absolute bottom-2 left-2 flex items-center gap-1 rounded-full bg-black/55 p-0.5 text-[10px] font-bold text-white sm:hidden">
          <button type="button" onClick={() => { const i = CAM_LABELS.findIndex(([c]) => c === view.cam); setView({ cam: CAM_LABELS[(i + 1) % CAM_LABELS.length][0] }); }}
            className="rounded-full bg-white px-2 py-0.5 text-black">🎥 {(CAM_LABELS.find(([c]) => c === view.cam) ?? CAM_LABELS[0])[1]}</button>
          <button type="button" onClick={() => setView({ lighting: view.lighting === 'day' ? 'night' : 'day' })} title="Day / night"
            className="rounded-full px-1.5 py-0.5">{view.lighting === 'day' ? '☀️' : '🌙'}</button>
        </div>
      )}
      {ready && !failed && !video && (
        <div className="absolute bottom-3 left-3 hidden items-center gap-1 rounded-full bg-black/55 p-1 text-[11px] font-bold text-white sm:flex">
          {CAM_LABELS.map(([c, label]) => (
            <button key={c} type="button" onClick={() => setView({ cam: c })} aria-pressed={view.cam === c}
              className={`rounded-full px-2 py-0.5 ${view.cam === c ? 'bg-white text-black' : 'hover:bg-white/20'}`}>{label}</button>
          ))}
          <span className="mx-1 h-4 w-px bg-white/30" />
          <button type="button" onClick={() => setView({ lighting: view.lighting === 'day' ? 'night' : 'day' })} title="Day / night"
            className="rounded-full px-2 py-0.5 hover:bg-white/20">{view.lighting === 'day' ? '☀️ Day' : '🌙 Night'}</button>
        </div>
      )}
      {ready && !failed && video && <VideoRepeats counts={counts} onReset={() => { const c = emptyCounts(); saveVideoCounts(c); setCounts(c); }} />}
      {ready && !failed && (
        <button
          type="button"
          title="Full screen"
          onClick={() => { const el = boxRef.current; if (!el) return; if (document.fullscreenElement) void document.exitFullscreen(); else void el.requestFullscreen?.(); }}
          className="absolute right-2 top-2 rounded-full bg-black/55 px-2 py-0.5 text-xs font-bold text-white shadow hover:bg-black/75 sm:right-3 sm:top-3 sm:px-2.5 sm:py-1"
        >
          ⛶
        </button>
      )}
      {active && (
        <button
          type="button"
          onClick={() => { post({ type: 'bsgm:skip' }); activeIdRef.current = null; setActiveBoth(false); }}
          className="absolute bottom-2 right-2 rounded-full bg-white/90 px-2.5 py-0.5 text-[11px] font-bold text-black shadow sm:bottom-3 sm:right-3 sm:px-3 sm:py-1 sm:text-xs"
        >
          Skip ▸
        </button>
      )}
    </div>
  );
}

/** Video-players test only: how often each film has played, so the most repeated ones get new versions first. Kept across games in this browser. */
function VideoRepeats({ counts, onReset }: { counts: VideoCounts | null; onReset: () => void }) {
  const [open, setOpen] = useState(false);
  const c = counts ?? readVideoCounts();
  const rows = (o: Record<string, number>) => Object.entries(o).sort((a, b) => b[1] - a[1]);
  const in3d = rows(c.in3d).reduce((a, [, n]) => a + n, 0);
  return (
    <div className="absolute bottom-2 left-2 z-10 text-xs text-slate-900 sm:bottom-3 sm:left-3">
      {open && (
        <div className="mb-1 max-h-[60vh] w-64 overflow-y-auto rounded-lg bg-white p-3 shadow-lg" style={{ maxHeight: 'min(60vh, 260px)' }}>
          <p className="font-bold">{c.plays} plays shown, {c.plays - in3d} as video</p>
          <p className="mb-2 text-slate-600">Same video twice in a row: {c.backToBack}</p>
          <table className="w-full">
            <tbody>
              {rows(c.films).map(([k, n]) => <tr key={k}><td className="py-0.5">{VIDEO_PLAY_NAMES[k as VideoPlayKey] ?? k}</td><td className="text-right tabular-nums font-semibold">{n}</td></tr>)}
            </tbody>
          </table>
          {in3d > 0 && (
            <>
              <p className="mt-2 font-bold">No video, shown in 3D: {in3d}</p>
              <table className="w-full"><tbody>{rows(c.in3d).map(([k, n]) => <tr key={k}><td className="py-0.5">{k}</td><td className="text-right tabular-nums font-semibold">{n}</td></tr>)}</tbody></table>
            </>
          )}
          <button type="button" onClick={onReset} className="mt-2 rounded border border-slate-300 px-2 py-1 font-semibold">Start the count over</button>
        </div>
      )}
      <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} className="rounded-full bg-white/90 px-2.5 py-1 font-bold shadow">{open ? 'Close' : 'Play counts'}</button>
    </div>
  );
}
