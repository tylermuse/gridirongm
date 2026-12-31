'use client';

/**
 * Team Spotlight: the cut to the highlights.
 *
 * While the hosts talk through the viewer's game, the stage cuts from the
 * tables to the game's scores, re-enacted one after another by the 3D sim the
 * live games use (public/chase-cam, in an iframe, driven over postMessage; see
 * LiveSim3D in @bs/sport-football). Each play is rebuilt from the scoring log
 * (lib/show/clips.ts) and runs once: the teams line up, the play, the
 * celebration. Then the tables come back. Which score is shown when is the
 * caller's: the one a host is talking about, or a reel of the game's best.
 *
 * The layer fades in only once the sim is running the right play: a sim that
 * is still loading or that failed leaves the tables on screen. The same
 * approach as BS Football's show (src/components/game/SpotlightShowClip.tsx).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SIM_URL } from '@bs/sport-football/components/LiveSim3D';
import { toSimPlay, toSimTeam, type SimNamedPlayer } from '@bs/sport-football/sim3d/liveSim3d';
import { readableOn } from '@/components/league/parts';
import type { ShowClip } from '@/lib/show/clips';

/** The show's own sim rate, whatever the live game is set to: a touch quicker than real time, so a replay fits the lines spoken over it. */
const SHOW_SIM_URL = (() => {
  const [path, query = ''] = SIM_URL.split('?');
  const q = new URLSearchParams(query);
  q.set('speed', '1.25');
  return `${path}?${q}`;
})();

const CAM = 'replay';
// Behind the quarterback.
const REPLAY_CAM = { xf: 0.5, h: 4.6, back: 11, lxf: 0.7, ly: 1.1, ahead: 9, hLong: 9, backLong: 11, aheadLong: 5 };

/** Holds the sim's frames while the show is paused or on something else, so it neither runs ahead nor draws for nobody. */
interface Gate { held: boolean; waiting: FrameRequestCallback[]; raf: ((cb: FrameRequestCallback) => number) | null }

/**
 * Reached through the sim's own globals (the frame is same-origin), so the
 * sim file itself is untouched:
 * - a score is the same play whenever it is shown: the sim draws its routes,
 *   blocks and celebration from Math.random, which becomes a seeded generator
 *   reset as each play starts (the sim sets `__curPlayId` right before it
 *   plans one);
 * - the 'replay' camera is added to the sim's camera table;
 * - the sim's frame requests go through the gate.
 * If the frame can't be reached none of this applies: replays vary and run on.
 */
function installHooks(w: Window, seedFor: (id: number) => number, gate: Gate): void {
  try {
    const sim = w as unknown as { CAMS?: Record<string, unknown>; Math: { random: () => number }; requestAnimationFrame: (cb: FrameRequestCallback) => number; __showHooks?: boolean };
    if (sim.CAMS && !sim.CAMS.replay) sim.CAMS.replay = REPLAY_CAM;
    if (sim.__showHooks) return;
    sim.__showHooks = true;
    let state = 1;
    // mulberry32
    sim.Math.random = () => {
      state = (state + 0x6d2b79f5) | 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    let current: unknown;
    Object.defineProperty(w, '__curPlayId', {
      configurable: true,
      get: () => current,
      set: (id: unknown) => { current = id; state = seedFor(Number(id)) | 0; },
    });
    const raf = sim.requestAnimationFrame.bind(w);
    gate.raf = raf;
    sim.requestAnimationFrame = cb => { if (gate.held) { gate.waiting.push(cb); return 0; } return raf(cb); };
  } catch { /* frame not reachable */ }
}

/** FNV-1a: small, stable string hash. */
function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export interface ReelTeam { id: string; abbreviation: string; school: string; primaryColor: string; secondaryColor: string }

export function HighlightReel({ clips, run, paused, home, away, homePlayers, awayPlayers }: {
  /** The replays to show, in order. A new list starts over from its first, cutting off a replay that is not in it. */
  clips: ShowClip[];
  /** The show is on the part the reel plays over. When it stops, the reel starts over the next time. */
  run: boolean;
  paused: boolean;
  home: ReelTeam;
  away: ReelTeam;
  /** Each side's dressed players, so the starters' numbers go on the 3D players. */
  homePlayers: SimNamedPlayer[];
  awayPlayers: SimNamedPlayer[];
}) {
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  /** How many of the replays have been shown through. */
  const [shown, setShown] = useState(0);
  // The play the sim is running for us (and which score it is), and one we
  // cut away from that it is still fast-forwarding through (the layer stays
  // down until that's gone).
  const activeId = useRef<number | null>(null);
  const activeScore = useRef(0);
  const [flushing, setFlushing] = useState<number | null>(null);
  const seq = useRef(0);
  // Which score each message sent to the sim was (for its seed).
  const scoreOf = useRef(new Map<number, number>());
  const gate = useRef<Gate>({ held: false, waiting: [], raf: null });

  const post = useCallback((m: unknown) => {
    const w = frameRef.current?.contentWindow; if (!w) return;
    try { w.postMessage(m, window.location.origin); } catch { /* frame gone */ }
  }, []);

  useEffect(() => {
    const onMsg = (ev: MessageEvent) => {
      if (ev.source !== frameRef.current?.contentWindow) return;
      const m = ev.data as { type?: string; id?: number } | null;
      if (!m || typeof m !== 'object') return;
      if (m.type === 'bsgm:ready') setReady(true);
      else if (m.type === 'bsgm:error') setFailed(true);
      else if (m.type === 'bsgm:done') {
        // The play and its celebration are over.
        setFlushing(f => (f === m.id ? null : f));
        if (m.id === activeId.current) { activeId.current = null; setShown(n => n + 1); }
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, []);

  // The sim's ready message can land before the listener above exists: ask until it answers.
  useEffect(() => {
    if (ready || failed) return;
    const iv = window.setInterval(() => post({ type: 'bsgm:hello' }), 1000);
    return () => window.clearInterval(iv);
  }, [ready, failed, post]);

  // Uniforms, numbers and the camera, once the sim is up.
  const setup = useMemo(() => JSON.stringify({
    type: 'bsgm:setup',
    home: toSimTeam({ abbreviation: home.abbreviation, name: home.school, primaryColor: home.primaryColor, secondaryColor: home.secondaryColor }, 'home', homePlayers),
    away: toSimTeam({ abbreviation: away.abbreviation, name: away.school, primaryColor: away.primaryColor, secondaryColor: away.secondaryColor }, 'away', awayPlayers),
  }), [home, away, homePlayers, awayPlayers]);
  const gameKey = `${home.id}|${away.id}`;
  useEffect(() => {
    const w = frameRef.current?.contentWindow;
    if (!ready || !w) return;
    installHooks(w, id => hash(`${gameKey}|${scoreOf.current.get(id) ?? 0}`), gate.current);
    post(JSON.parse(setup));
    post({ type: 'bsgm:view', cam: CAM, lighting: 'day' });
  }, [ready, setup, gameKey, post]);

  const clip = run && shown < clips.length ? clips[shown] : null;

  // Run each replay once, from the line-up to the end of the celebration, and stop it if the show moves on first.
  useEffect(() => {
    if (!ready || failed) return;
    const running = activeId.current;
    // Nothing to show, or the show has moved to a different score than the one running.
    if (!clip || (running != null && activeScore.current !== clip.n)) {
      if (running != null) {
        post({ type: 'bsgm:skip' });   // the sim fast-forwards to the whistle and reports done
        activeId.current = null;
        setFlushing(running);
      }
      return;
    }
    // Already running, or still clearing the one that was cut.
    if (running != null || flushing != null) return;
    const msg = toSimPlay({ ...clip.event, id: ++seq.current }, { home: homePlayers, away: awayPlayers });
    if (!msg) { setShown(n => n + 1); return; }
    activeId.current = msg.id;
    activeScore.current = clip.n;
    scoreOf.current.set(msg.id, clip.n);
    post(msg);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the rosters only label the play: a change must not restart it
  }, [ready, failed, clip, flushing, post]);

  // Off the game, or given other replays: start from the first again.
  useEffect(() => { setShown(0); }, [run, clips]);

  // The sim draws only while a replay is up (or being cleared), and stops with the show.
  const hold = paused || (!run && flushing == null);
  useEffect(() => {
    const g = gate.current;
    g.held = hold;
    if (!hold && g.raf) for (const cb of g.waiting.splice(0)) g.raf(cb);
  }, [hold, ready]);

  const showing = ready && !failed && !!clip && flushing == null;
  const scorer = clip ? (clip.event.type === 'kickoff' ? (clip.event.possession === 'home' ? away : home) : clip.event.possession === 'home' ? home : away) : null;

  return (
    <div
      className="pointer-events-none absolute inset-0 overflow-hidden bg-black transition-opacity duration-300"
      style={{ opacity: showing ? 1 : 0, fontSize: 'clamp(7px, 1.5cqw, 30px)' }}
      aria-hidden={!showing}
      data-show-clip={showing && clip ? clip.n : 'off'}
    >
      <iframe ref={frameRef} src={SHOW_SIM_URL} title="Scoring play replay" tabIndex={-1} allow="autoplay" className="h-full w-full border-0" />
      {/* Lower third: what the score was, and the score once it counted. It sits clear of the controls along the bottom. */}
      {clip && scorer && (
          <div key={clip.n} className="ts-rise absolute bottom-12 left-[2.5%] flex max-w-[95%] items-stretch overflow-hidden rounded-[0.5em] bg-white/95 text-slate-900 shadow-[0_6px_18px_rgba(0,0,0,0.45)]">
            <div className="flex shrink-0 items-center px-[0.8em] text-[1.05em] font-black uppercase tracking-[0.08em]" style={{ background: scorer.primaryColor, color: readableOn(scorer.primaryColor) }}>{scorer.abbreviation}</div>
            <div className="min-w-0 px-[0.9em] py-[0.4em]">
              {/* The sim's own scorebug has the top of the picture, so the reel's count sits here. */}
              <div className="truncate text-[0.8em] font-black uppercase tracking-[0.12em] text-purple-700">{clip.kind === 'fg' ? 'Field goal' : 'Touchdown'} · {clip.quarter > 4 ? 'Overtime' : `Quarter ${clip.quarter}`} <span className="font-bold text-slate-500">· 3D replay{clips.length > 1 ? ` ${shown + 1} of ${clips.length}` : ''}</span></div>
              <div className="truncate text-[1.2em] font-bold">{clip.caption}</div>
            </div>
            <div className="flex shrink-0 items-center whitespace-nowrap bg-slate-900 px-[0.9em] text-[1.15em] font-extrabold tabular-nums text-white">{away.abbreviation} {clip.score[0]} · {home.abbreviation} {clip.score[1]}</div>
          </div>
      )}
    </div>
  );
}
