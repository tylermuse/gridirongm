'use client';

/**
 * Team Spotlight video show — the cut to the replay.
 *
 * While the hosts talk about one of the game's key plays (showClip.ts), the
 * show cuts from the graphic to that basket, run by Court Cam: the 3D sim the
 * live games use (public/court-cam/, in an iframe, driven over postMessage —
 * see LiveSim3D). The possession comes straight from the game's play log, so
 * it is the real shooter, spot, five on the floor and score.
 *
 * A replay runs once, start to finish. A basket comes at the end of its
 * possession, so a replay that is still running when the hosts move to the
 * next line stays up until the ball goes in; the next one waits its turn.
 * The layer fades in only while the sim is running a play: a sim that is
 * still loading or that failed leaves the graphic on screen.
 *
 * BS Football's SpotlightShowClip is the model for this file.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { BasketballPlayer, BasketballTeam, PlayLog } from '@bs/sport-basketball';
import { isRealPhoto, lineupsAt, sampleSkinFromPhoto, toSimPlayers, toSimPossession, toSimTeam } from '@/lib/live/liveSim3d';
import { keyPlayWhen, type GameClips, type KeyPlay } from '@/lib/videoShow/showClip';
import { SIM_URL } from '@/components/live/LiveSim3D';

/** What the replays are cut from: the game's log and the league's own records of who played in it. */
export interface ShowClipSource {
  playLog: PlayLog;
  players: Record<string, BasketballPlayer>;
  home: BasketballTeam;
  away: BasketballTeam;
}

/** A touch quicker than the live game's 1x (1.3), so the build-up to the shot doesn't outlast the lines about it. */
const SHOW_RATE = 1.6;
/** A replay that hasn't reported back by now is stuck (frame loop stopped): take it down. */
const MAX_CLIP_MS = 30_000;

// Skin tones read from headshots, shared with nothing else: a replay only needs them once per player.
const skinCache = new Map<string, string | null>();

/**
 * The show has its own sound (the hosts, music, stings) and its own caption,
 * so the sim's crowd and ball stay silent and its play-type readout is hidden.
 * Done from here through the frame (it is same-origin), so the sim file the
 * live games use is untouched.
 */
function dressSim(w: Window): void {
  try {
    const x = w as unknown as { AudioContext?: unknown; webkitAudioContext?: unknown };
    x.AudioContext = undefined;
    x.webkitAudioContext = undefined;
    const hint = w.document.getElementById('hint');
    if (hint) hint.style.display = 'none';
  } catch { /* frame not reachable: the sim keeps its sound and readout */ }
}

export function SpotlightShowClip({ source, clips, play, canShow: stageFree }: {
  source: ShowClipSource;
  clips: GameClips;
  /** The key play the current line is on (1-based), or null. */
  play: number | null;
  /** The stage is free for a replay (a voiced line, not a host on camera). */
  canShow: boolean;
}) {
  // A background tab stops requestAnimationFrame, so the sim couldn't finish a play: no replays while hidden.
  const [tabHidden, setTabHidden] = useState(false);
  useEffect(() => {
    const on = () => setTabHidden(document.visibilityState === 'hidden');
    on(); document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);
  const canShow = stageFree && !tabHidden;
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  // The replay the sim is running for us, and one we cut away from that it is
  // still fast-forwarding through (nothing new starts until that's gone).
  const [active, setActive] = useState<{ id: number; n: number } | null>(null);
  const activeRef = useRef<{ id: number; n: number } | null>(null);
  const [flushing, setFlushing] = useState<number | null>(null);
  const [finished, setFinished] = useState<ReadonlySet<number>>(() => new Set());
  const seq = useRef(0);

  const post = useCallback((m: unknown) => {
    const w = frameRef.current?.contentWindow; if (!w) return;
    try { w.postMessage(m, window.location.origin); } catch { /* frame gone */ }
  }, []);

  const finish = useCallback((n: number) => {
    activeRef.current = null;
    setActive(null);
    setFinished(prev => new Set(prev).add(n));
  }, []);

  useEffect(() => {
    const onMsg = (ev: MessageEvent) => {
      if (ev.source !== frameRef.current?.contentWindow) return;
      const m = ev.data as { type?: string; id?: number } | null;
      if (!m || typeof m !== 'object') return;
      if (m.type === 'bsh:ready') {
        if (frameRef.current?.contentWindow) dressSim(frameRef.current.contentWindow);
        setReady(true);
      } else if (m.type === 'bsh:error') setFailed(true);
      else if (m.type === 'bsh:done') {
        setFlushing(f => (f === m.id ? null : f));
        if (activeRef.current && m.id === activeRef.current.id) finish(activeRef.current.n);
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [finish]);

  // The sim's ready message can land before the listener above exists: ask until it answers.
  useEffect(() => {
    if (ready || failed) return;
    const iv = window.setInterval(() => post({ type: 'bsh:hello' }), 1000);
    return () => window.clearInterval(iv);
  }, [ready, failed, post]);

  // Skin tones from the headshots of everyone in the replays.
  const { playLog, players, home, away } = source;
  const [skins, setSkins] = useState<Record<string, string>>({});
  const photoKey = useMemo(() => {
    const ids = new Set<string>();
    for (const p of clips.plays) { const five = lineupsAt(playLog, p.idx); for (const id of [...five.home, ...five.away]) ids.add(id); }
    return [...new Set([...ids].map(id => players[id]?.sportData?.photoUrl).filter(isRealPhoto))].join('|');
  }, [clips, playLog, players]);
  useEffect(() => {
    if (!photoKey) return;
    let live = true;
    const known = () => Object.fromEntries([...skinCache].filter((e): e is [string, string] => !!e[1]));
    const urls = photoKey.split('|').filter(u => !skinCache.has(u));
    Promise.all(urls.map(u => sampleSkinFromPhoto(u).then(sk => { skinCache.set(u, sk); }))).then(() => { if (live) setSkins(known()); });
    return () => { live = false; };
  }, [photoKey]);
  const skinsRef = useRef(skins); skinsRef.current = skins;

  // Uniforms, the first five, the camera and the pace, once the sim is up.
  const gameKey = `${clips.gameId}|${clips.plays.map(p => p.idx).join(',')}`;
  useEffect(() => {
    const first = clips.plays[0];
    if (!ready || !first) return;
    const five = lineupsAt(playLog, first.idx);
    const e = playLog.entries[first.idx];
    post({
      type: 'bsh:setup',
      home: toSimTeam(home, 'home', away, toSimPlayers(five.home, players, skinsRef.current)),
      away: toSimTeam(away, 'away', home, toSimPlayers(five.away, players, skinsRef.current)),
      quarter: first.quarter, clock: e?.t ?? 720,
      homeScore: clips.usHome ? first.us : first.them, awayScore: clips.usHome ? first.them : first.us,
      possession: first.ours === clips.usHome ? 'home' : 'away',
    });
    post({ type: 'bsh:view', cam: 'broadcast', auto: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per game: a re-setup rebuilds every body at centre court
  }, [ready, gameKey, post]);

  // A new episode's game: none of its plays has been shown.
  useEffect(() => { setFinished(new Set()); }, [gameKey]);

  useEffect(() => {
    if (!ready || failed) return;
    const running = activeRef.current;
    if (running) {
      // A host came on camera (or the show stopped): cut the replay short.
      if (!canShow) {
        post({ type: 'bsh:skip' });   // the sim fast-forwards to the whistle and reports done
        setFlushing(running.id);
        finish(running.n);
      }
      return;   // otherwise it plays out, even if the hosts have moved on
    }
    if (!canShow || flushing != null || play == null || finished.has(play)) return;
    const kp = clips.plays[play - 1];
    const p = kp ? toSimPossession(playLog, kp.idx, players, skinsRef.current) : null;
    if (!p) { setFinished(prev => new Set(prev).add(play)); return; }
    const id = ++seq.current;
    const next = { id, n: play };
    activeRef.current = next;
    setActive(next);
    post({ type: 'bsh:speed', rate: SHOW_RATE });   // the sim drops back to its own pace after every play
    post({ type: 'bsh:poss', id, p: { ...p, id } });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the log and the rosters only describe the play: a change must not restart it
  }, [ready, failed, play, canShow, flushing, finished, post, finish]);

  // The sim stopped answering mid-replay: don't leave a frozen frame up.
  useEffect(() => {
    if (!active) return;
    const t = window.setTimeout(() => { if (activeRef.current?.id === active.id) { post({ type: 'bsh:skip' }); finish(active.n); } }, MAX_CLIP_MS);
    return () => window.clearTimeout(t);
  }, [active, post, finish]);

  const showing = ready && !failed && !!active && canShow;
  const shown: KeyPlay | undefined = active ? clips.plays[active.n - 1] : undefined;
  // Keep the last caption while the layer fades out.
  const lastShown = useRef<KeyPlay | undefined>(undefined);
  if (shown) lastShown.current = shown;
  const cap = shown ?? lastShown.current;
  const usAb = (clips.usHome ? home : away).abbreviation;
  const themAb = (clips.usHome ? away : home).abbreviation;

  return (
    <div
      className="pointer-events-none absolute inset-0 overflow-hidden bg-black transition-opacity duration-300"
      style={{ opacity: showing ? 1 : 0 }}
      aria-hidden={!showing}
      data-show-clip={showing && active ? active.n : 'off'}
    >
      <iframe ref={frameRef} src={SIM_URL} title="Key play replay" tabIndex={-1} className="h-full w-full border-0" />
      {cap && (
        <div className="absolute bottom-[6%] left-[4%] flex max-w-[70%] items-stretch overflow-hidden rounded-lg shadow-lg" style={{ fontSize: 'clamp(9px, 1.5vw, 18px)' }}>
          <div className="flex items-center bg-orange-600 px-[0.8em] text-[0.8em] font-black uppercase tracking-widest text-white">Replay</div>
          <div className="bg-slate-900/90 px-[1em] py-[0.5em] text-white">
            <div className="font-bold leading-tight">{cap.title}{cap.swing ? ` · ${cap.swing}` : ''}</div>
            <div className="text-[0.8em] font-semibold uppercase tracking-wide text-slate-300">{keyPlayWhen(cap)} · {usAb} {cap.us}, {themAb} {cap.them}</div>
          </div>
        </div>
      )}
    </div>
  );
}
