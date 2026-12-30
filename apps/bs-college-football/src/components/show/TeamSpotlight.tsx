'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { trackFeature } from '@bs/core/analytics/feature';
import { useSubscription } from '@/components/providers/SubscriptionProvider';
import { AVATAR_SRC, HOSTS, LISTEN_SRC, SHOW_CLIPS, TWO_SHOT_SRC, shotsFor, type EpisodeMessage, type ShowBlock, type ShowCredits, type ShowPayload } from '@/lib/show/episode';
import { Badge, readableOn } from '@/components/league/parts';
import { buildShow, episodeLabel, type EpisodeInput, type Host, type LineScore, type ShowBoard, type TopicGraphic } from '@/lib/show/notes';
import { CLIP_SECONDS, pickClips } from '@/lib/show/clips';
import { dressedRoster } from '@/lib/league/simWeek';
import type { LeagueState } from '@/lib/league/types';
import { HighlightReel } from './HighlightReel';

const NO_CLIPS: never[] = [];

/**
 * Team Spotlight on the Dashboard: this week's show with Marcus Cole and Tony
 * Blaze, the hosts of BS Football's and BS Hoops' shows.
 *
 * An episode opens on Marcus's recorded welcome, runs through the coach's last
 * game and the week's stories as a written conversation in the hosts' voices,
 * and closes on their recorded sign-offs. Premium, with the same monthly
 * number of new episodes as the other two games; an episode already made
 * replays for free.
 *
 * The clip video and the voice audio are always mounted, so pressing play
 * can start them inside the tap (phones refuse sound started later).
 */

type Clip = keyof typeof SHOW_CLIPS;
/** Where playback is: a recorded clip, a voiced block, waiting on the next block, or over. */
type At = { kind: 'idle' } | { kind: 'clip'; clip: Clip } | { kind: 'block'; index: number } | { kind: 'wait'; index: number } | { kind: 'end' };

// One sample of silence: played inside the tap so later lines are allowed to play.
const SILENCE = 'data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA==';
function blobUrl(b64: string): string {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return URL.createObjectURL(new Blob([bytes], { type: 'audio/mpeg' }));
}

const PILL = 'rounded-full bg-white/95 px-4 py-2 text-sm font-semibold shadow-lg';
const LABEL = 'rounded-full bg-white/90 px-3 py-1 text-xs font-semibold text-slate-700 shadow';
const PLAY = (
  <span className="flex h-16 w-16 items-center justify-center rounded-full bg-white/95 shadow-xl transition-transform group-hover:scale-105 sm:h-20 sm:w-20">
    <svg viewBox="0 0 24 24" aria-hidden="true" className="ml-1 h-8 w-8 fill-purple-600 sm:h-10 sm:w-10"><path d="M8 5v14l11-7z" /></svg>
  </span>
);

function fullscreenElement(): Element | null {
  const doc = document as Document & { webkitFullscreenElement?: Element | null };
  return doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
}
async function exitFullscreen() {
  const doc = document as Document & { webkitExitFullscreen?: () => Promise<void> };
  try { await (doc.exitFullscreen ?? doc.webkitExitFullscreen)?.call(doc); } catch { /* already out */ }
}

/** A number that counts up to its value as its tile comes in. Records ("6-2") and words are shown as they are. */
function CountUp({ value, delay }: { value: string; delay: number }) {
  const m = value.includes('-') ? null : /^(\D*)(\d+(?:\.\d+)?)(.*)$/.exec(value);
  const [p, setP] = useState(0);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { const t = window.setTimeout(() => setP(1), 0); return () => window.clearTimeout(t); }
    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const k = Math.min(1, Math.max(0, (now - t0 - delay) / 900));
      setP(1 - Math.pow(1 - k, 3));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    // A tab that draws no frames still ends on the real number.
    const done = window.setTimeout(() => setP(1), delay + 1200);
    return () => { cancelAnimationFrame(raf); window.clearTimeout(done); };
  }, [delay]);
  if (!m) return <>{value}</>;
  return <>{m[1]}{(Number(m[2]) * p).toFixed(m[2].split('.')[1]?.length ?? 0)}{m[3]}</>;
}

const PANEL = 'overflow-hidden rounded-[0.7em] bg-white text-slate-900 shadow-[0_10px_30px_rgba(0,0,0,0.45)]';
const PANEL_TITLE = 'bg-slate-900 px-[1em] py-[0.55em] text-[0.85em] font-black uppercase tracking-[0.14em] text-amber-400';
/** A program's color chip with its short name, as the scores bar draws one. */
function Chip({ abbr, color }: { abbr: string; color: string }) {
  return <span className="flex h-[2em] w-[3em] shrink-0 items-center justify-center rounded-[0.3em] text-[0.7em] font-extrabold" style={{ background: color, color: readableOn(color) }}>{abbr}</span>;
}

/** A ranking: the Top 25, a conference's standings or the signing classes, the viewer's program marked. */
function RankBoard({ board }: { board: ShowBoard }) {
  return (
    <div className={PANEL}>
      <div className={PANEL_TITLE}>{board.title}</div>
      <ol>
        {/* A phone's stage has room for four rows: the fourth goes, unless it is the viewer's. */}
        {board.rows.map((r, i) => (
          <li key={r.rank} className={`ts-rise flex items-center ${board.rows.length > 4 && i === (board.rows[3].mine ? 4 : 3) ? '@max-md:hidden' : ''} gap-[0.7em] border-t border-slate-200 px-[0.9em] py-[0.45em] ${r.mine ? 'bg-amber-100' : ''}`} style={{ animationDelay: `${0.45 + i * 0.12}s` }}>
            <span className="w-[1.6em] shrink-0 text-right text-[1.25em] font-black tabular-nums text-slate-400">{r.rank}</span>
            <Chip abbr={r.abbr} color={r.color} />
            <span className="min-w-0 flex-1 truncate text-[1.15em] font-bold">{r.school}</span>
            {r.stars ? (
              <span className="flex shrink-0 items-center gap-[0.6em] text-[0.95em] font-extrabold tabular-nums">
                {/* How many five-stars (gold) and four-stars (silver), then the size of the class. */}
                <span className="whitespace-nowrap rounded-[0.3em] bg-amber-400 px-[0.45em] py-[0.1em] text-slate-900"><span aria-hidden="true">5★ ×</span>{r.stars[0]}<span className="sr-only"> five-star</span></span>
                <span className="whitespace-nowrap rounded-[0.3em] bg-slate-200 px-[0.45em] py-[0.1em] text-slate-700"><span aria-hidden="true">4★ ×</span>{r.stars[1]}<span className="sr-only"> four-star</span></span>
                <span className="whitespace-nowrap text-slate-500">{r.size} signed</span>
              </span>
            ) : r.value ? <span className="shrink-0 text-[1.15em] font-extrabold tabular-nums text-slate-700">{r.value}</span> : null}
          </li>
        ))}
      </ol>
    </div>
  );
}

/** The viewer's game, quarter by quarter. */
function LineBoard({ line }: { line: LineScore }) {
  return (
    <div className={PANEL}>
      <div className={PANEL_TITLE}>Scoring by quarter</div>
      <table className="w-full tabular-nums">
        <thead>
          <tr className="text-[0.8em] font-bold uppercase tracking-[0.1em] text-slate-500">
            <th className="px-[1em] py-[0.4em] text-left font-bold">Team</th>
            {line.periods.map(q => <th key={q} className="px-[0.4em] py-[0.4em] font-bold">{q}</th>)}
            <th className="px-[1em] py-[0.4em] font-bold">Final</th>
          </tr>
        </thead>
        <tbody>
          {line.teams.map((t, i) => (
            <tr key={t.abbr} className={`ts-rise border-t border-slate-200 ${t.mine ? 'bg-amber-100' : ''}`} style={{ animationDelay: `${0.45 + i * 0.15}s` }}>
              <td className="px-[1em] py-[0.6em]"><span className="flex items-center gap-[0.6em]"><Chip abbr={t.abbr} color={t.color} /><span className="truncate text-[1.15em] font-bold">{t.school}</span></span></td>
              {t.byPeriod.map((n, k) => <td key={k} className="px-[0.4em] text-center text-[1.2em] font-semibold text-slate-600">{n}</td>)}
              <td className="px-[1em] text-center text-[1.7em] font-black">{t.total}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function TeamSpotlight({ league }: { league: LeagueState }) {
  const { user, loading, tier, isAdmin, isFoundingMember } = useSubscription();
  const premium = tier === 'premium' || isAdmin || isFoundingMember;
  const show = useMemo(() => buildShow(league), [league]);
  const episode = show?.episode ?? null;
  const [credits, setCredits] = useState<ShowCredits | null>(null);
  const [at, setAt] = useState<At>({ kind: 'idle' });
  const [blocks, setBlocks] = useState<ShowBlock[]>([]);
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [line, setLine] = useState(0);
  const [paused, setPaused] = useState(false);
  /** The episode being played: the save may move on while it does. */
  const [playing, setPlaying] = useState<{ episode: EpisodeInput; graphics: TopicGraphic[] } | null>(null);
  /** How far through the current clip or block playback is, 0 to 1. */
  const [frac, setFrac] = useState(0);
  const [full, setFull] = useState(false);
  const shellRef = useRef<HTMLDivElement>(null);
  /** Where in the next block to start (0 to 1), set by a jump from the progress bar. */
  const seekStart = useRef<number | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const loops = useRef<Partial<Record<Host, HTMLVideoElement | null>>>({});
  const rootRef = useRef<HTMLDivElement>(null);
  const urls = useRef<string[]>([]);
  const abort = useRef<AbortController | null>(null);

  const loadCredits = useCallback(() => {
    fetch('/api/spotlight-show').then(r => (r.ok ? r.json() : null)).then((c: ShowCredits | null) => setCredits(c)).catch(() => setCredits(null));
  }, []);
  useEffect(() => { if (user) loadCredits(); else setCredits(null); }, [user, loadCredits]);

  const stop = useCallback(() => {
    abort.current?.abort();
    abort.current = null;
    videoRef.current?.pause();
    audioRef.current?.pause();
    for (const u of urls.current) URL.revokeObjectURL(u);
    urls.current = [];
    setAt({ kind: 'idle' }); setBlocks([]); setComplete(false); setError(null); setPaused(false); setPlaying(null); setFrac(0); setFull(false);
    if (fullscreenElement()) void exitFullscreen();
  }, []);
  useEffect(() => stop, [stop]);

  /** Fetch the episode: all at once from the cache, or block by block as it is made. */
  const load = useCallback(async (e: EpisodeInput) => {
    const ctrl = new AbortController();
    abort.current = ctrl;
    const add = (b: ShowBlock) => { urls.current[b.index] = blobUrl(b.audio); setBlocks(prev => [...prev, { ...b, audio: '' }]); };
    try {
      const res = await fetch('/api/spotlight-show', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(e), signal: ctrl.signal });
      if (!res.ok) {
        const body = await res.json().catch(() => ({})) as { error?: string };
        setError(res.status === 402 ? 'You have used this month\'s episodes. Episodes you have already watched still replay.' : res.status === 403 ? 'Team Spotlight is for Premium members.' : res.status === 401 ? 'Sign in to watch the show.' : body.error ?? 'The show could not be started.');
        return;
      }
      if ((res.headers.get('content-type') ?? '').includes('application/json')) {
        for (const b of ((await res.json()) as ShowPayload).blocks) add(b);
        setComplete(true);
        return;
      }
      const reader = res.body!.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let nl: number;
        while ((nl = buf.indexOf('\n')) >= 0) {
          const raw = buf.slice(0, nl); buf = buf.slice(nl + 1);
          if (!raw.trim()) continue;
          const m = JSON.parse(raw) as EpisodeMessage;
          if (m.type === 'block') add(m);
          else if (m.type === 'done') setComplete(true);
          else if (m.type === 'error') setError(m.message);
        }
      }
      loadCredits();
    } catch (err) {
      if (!ctrl.signal.aborted) { console.error('[spotlight-show]', err); setError('The show could not be loaded. Check your connection and try again.'); }
    }
  }, [loadCredits]);

  const playClip = useCallback((clip: Clip) => {
    const v = videoRef.current;
    if (!v) return;
    const c = SHOW_CLIPS[clip];
    if (!v.src.endsWith(c.src)) v.src = c.src;
    v.currentTime = c.speech.start;
    setAt({ kind: 'clip', clip });
    void v.play().catch(() => setPaused(true));
  }, []);

  const watch = () => {
    if (!show || !episode) return;
    trackFeature('spotlight_show', { app: 'college' });
    setPlaying(show);
    // Inside the tap: start the welcome, and open the voice channel for the lines that follow.
    const a = audioRef.current;
    if (a) { a.src = SILENCE; void a.play().catch(() => {}); }
    playClip('intro');
    void load(episode);
  };

  /** Move to block `index`, or wait for it, or wrap up when the episode has no more. */
  const goTo = useCallback((index: number, have: ShowBlock[], done: boolean, failed: boolean) => {
    if (have.some(b => b.index === index)) { setLine(0); setAt({ kind: 'block', index }); return; }
    // Nothing more is coming: sign off if the show got anywhere, otherwise just stop on the message.
    if (done) { playClip('marcusOut'); return; }
    if (failed) { setAt({ kind: 'end' }); return; }
    setAt({ kind: 'wait', index });
  }, [playClip]);

  // A block becomes the current one: play its audio.
  useEffect(() => {
    if (at.kind !== 'block') return;
    const a = audioRef.current;
    if (!a) return;
    a.src = urls.current[at.index];
    // A jump from the progress bar lands part-way into the block.
    const from = seekStart.current;
    seekStart.current = null;
    if (from) a.addEventListener('loadedmetadata', () => { if (Number.isFinite(a.duration)) a.currentTime = from * a.duration; }, { once: true });
    void a.play().catch(() => setPaused(true));
  }, [at]);
  // Waiting on a block that has now arrived (or will never).
  useEffect(() => {
    // Only once something has changed: going back to waiting from here would loop.
    if (at.kind === 'wait' && (complete || !!error || blocks.some(b => b.index === at.index))) goTo(at.index, blocks, complete, !!error);
  }, [at, blocks, complete, error, goTo]);

  const block = at.kind === 'block' ? blocks.find(b => b.index === at.index) : undefined;
  const shots = useMemo(() => (block ? shotsFor(block.lines) : []), [block]);
  const current = block?.lines[line];
  const shot = shots[line] ?? 'card';

  // The host who is listening is always moving behind the graphic; only his shot plays.
  const listener: Host | null = at.kind === 'block' && current ? (current.speaker === 'marcus' ? 'tony' : 'marcus') : null;
  useEffect(() => {
    for (const h of ['marcus', 'tony'] as Host[]) {
      const v = loops.current[h];
      if (!v) continue;
      if (h === listener && !paused) void v.play().catch(() => {}); else v.pause();
    }
  }, [listener, paused]);

  const onClipTime = () => {
    const v = videoRef.current;
    if (!v || at.kind !== 'clip') return;
    const sp = SHOW_CLIPS[at.clip].speech;
    setFrac(Math.min(1, Math.max(0, (v.currentTime - sp.start) / (sp.end - sp.start))));
    if (v.currentTime >= SHOW_CLIPS[at.clip].speech.end + 0.25) onClipEnd();
  };
  const onClipEnd = () => {
    if (at.kind !== 'clip') return;
    videoRef.current?.pause();
    if (at.clip === 'intro') goTo(0, blocks, complete, !!error);
    else if (at.clip === 'marcusOut') playClip('tonyOut');
    else setAt({ kind: 'end' });
  };
  const onAudioTime = () => {
    const a = audioRef.current;
    if (!a || !block) return;
    if (a.duration > 0) setFrac(Math.min(1, a.currentTime / a.duration));
    let k = 0;
    block.lines.forEach((l, i) => { if (a.currentTime >= l.start - 0.05) k = i; });
    if (k !== line) setLine(k);
  };
  const onAudioEnd = () => { if (at.kind === 'block') goTo(at.index + 1, blocks, complete, !!error); };

  const toggle = () => {
    const media = at.kind === 'clip' ? videoRef.current : at.kind === 'block' ? audioRef.current : null;
    if (!media) return;
    if (media.paused) { void media.play().catch(() => {}); setPaused(false); } else { media.pause(); setPaused(true); }
  };

  // Full screen: the browser's own where it has one for elements, otherwise the player covers the page (iPhone).
  const toggleFull = () => {
    if (full) { setFull(false); if (fullscreenElement()) void exitFullscreen(); return; }
    setFull(true);
    const el = shellRef.current as (HTMLDivElement & { webkitRequestFullscreen?: () => Promise<void> }) | null;
    try { void (el?.requestFullscreen ?? el?.webkitRequestFullscreen)?.call(el)?.catch(() => {}); } catch { /* the page cover is enough */ }
  };
  useEffect(() => {
    const onChange = () => { if (!fullscreenElement()) setFull(false); };
    document.addEventListener('fullscreenchange', onChange);
    document.addEventListener('webkitfullscreenchange', onChange);
    return () => { document.removeEventListener('fullscreenchange', onChange); document.removeEventListener('webkitfullscreenchange', onChange); };
  }, []);
  // Space pauses, the arrows skip ten seconds, F is full screen, Escape leaves it. Re-bound each render so the keys act on the current segment.
  useEffect(() => {
    if (at.kind === 'idle') return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      const onControl = !!el && /^(BUTTON|A)$/.test(el.tagName);
      if (e.key === ' ') { if (onControl) return; e.preventDefault(); toggle(); }
      else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && at.kind === 'block') {
        const a = audioRef.current;
        if (!a || !Number.isFinite(a.duration)) return;
        e.preventDefault();
        a.currentTime = Math.min(Math.max(0, a.currentTime + (e.key === 'ArrowRight' ? 10 : -10)), Math.max(0, a.duration - 0.2));
      }
      else if (e.key === 'f' || e.key === 'F') toggleFull();
      else if (e.key === 'Escape' && full) setFull(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // The viewer's game: its scores, replayed in the 3D sim once the hosts are past the tee-up line.
  const gameGraphic = useMemo(() => (playing?.graphics ?? show?.graphics ?? []).find(g => g.clips?.length), [playing, show]);
  const sides = useMemo(() => {
    if (!gameGraphic) return null;
    const home = league.programs.find(p => p.id === gameGraphic.homeId), away = league.programs.find(p => p.id === gameGraphic.awayId);
    if (!home || !away) return null;
    const byId = new Map(league.players.map(p => [p.id, p]));
    return { home, away, homePlayers: dressedRoster(home, byId).players, awayPlayers: dressedRoster(away, byId).players };
  }, [gameGraphic, league.programs, league.players]);
  // What the replays follow in this block. When the writer said which score a
  // line is about, each of those lines gets that score's replay ("cues", one
  // list per line). An episode written before that (or one whose writer named
  // none) gets a reel instead: as many replays as fit after the first line.
  const replays = useMemo(() => {
    const lines = block?.lines ?? [];
    const g = block && block.topic >= 0 ? (playing?.graphics ?? [])[block.topic] : undefined;
    if (!g?.clips?.length || lines.length < 2) return null;
    const cues = lines.map((l, i) => { const c = i > 0 && l.play ? g.clips!.find(x => x.n === l.play) : undefined; return c ? [c] : null; });
    if (cues.some(Boolean)) return { cues, reel: null };
    const end = lines[lines.length - 1].start + lines[lines.length - 1].duration;
    return { cues: null, reel: pickClips(g.clips, Math.max(1, (end - lines[1].start) / CLIP_SECONDS)) };
  }, [block, playing]);
  // A replay that outlasts its line runs on into the next one, unless that line has a score of its own.
  const reelClips = !replays ? NO_CLIPS : replays.reel ?? replays.cues?.[line] ?? (line > 0 ? replays.cues?.[line - 1] : null) ?? NO_CLIPS;

  // The picture and the words under it come into view together when the show starts.
  const isOpen = at.kind !== 'idle';
  useEffect(() => { if (isOpen) rootRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, [isOpen]);

  if (!episode && at.kind === 'idle') return null;
  const program = league.programs.find(p => p.id === league.meta.userProgramId);
  const shown = playing?.episode ?? episode!;
  const graphics = playing?.graphics ?? show?.graphics ?? [];
  const label = episodeLabel(shown);
  const open = isOpen;
  const topic = block && block.topic >= 0 ? shown.topics[block.topic] : undefined;
  const graphic = block && block.topic >= 0 ? graphics[block.topic] : undefined;
  // Where the show is: the welcome, the opening line, each topic, the sign-off.
  /** A table for this topic: it takes the right of the stage. */
  const side = !!(graphic?.line || graphic?.board);
  // A cutaway to the listening host never covers a table: those topics keep their graphic up.
  const cut = at.kind === 'block' && shot !== 'card' && !side;
  const segments = shown.topics.length + 3;
  const pos = at.kind === 'clip' ? (at.clip === 'intro' ? 0 : segments - 1) : at.kind === 'block' || at.kind === 'wait' ? Math.min(segments - 2, at.index + 1) : at.kind === 'end' ? segments : 0;
  const segFrac = at.kind === 'clip' && at.clip !== 'intro' ? (at.clip === 'marcusOut' ? frac / 2 : 0.5 + frac / 2) : at.kind === 'wait' ? 0 : frac;
  const canToggle = at.kind === 'clip' || at.kind === 'block';
  const accent = program?.primaryColor ?? '#f59e0b';
  /** Jump to a part of the show (a segment of the bar) and how far into it, 0 to 1. Parts not made yet cannot be jumped to. */
  const ready = (seg: number) => seg === 0 || (seg === segments - 1 ? complete : blocks.some(b => b.index === seg - 1));
  const seek = (seg: number, f: number) => {
    const v = videoRef.current, a = audioRef.current;
    if (!v || !a || !ready(seg)) return;
    setPaused(false);
    if (seg === 0 || seg === segments - 1) {
      const clip: Clip = seg === 0 ? 'intro' : f < 0.5 ? 'marcusOut' : 'tonyOut';
      const g = seg === 0 ? f : f < 0.5 ? f * 2 : (f - 0.5) * 2;
      const sp = SHOW_CLIPS[clip].speech;
      a.pause();
      playClip(clip);
      v.currentTime = sp.start + g * (sp.end - sp.start);
      setFrac(g);
      return;
    }
    v.pause();
    seekStart.current = f;
    setLine(0); setFrac(f);
    setAt({ kind: 'block', index: seg - 1 });
  };
  const partName = (seg: number) => (seg === 0 ? 'The welcome' : seg === 1 ? 'The opening' : seg === segments - 1 ? 'The sign-off' : shown.topics[seg - 2]?.headline ?? 'Topic');
  const fit = full ? { maxWidth: 'calc((100dvh - 6.5rem) * 16 / 9)' } : undefined;
  const speaker: Host | null = at.kind === 'clip' ? SHOW_CLIPS[at.clip].speaker : current?.speaker ?? null;
  const caption = at.kind === 'clip' ? SHOW_CLIPS[at.clip].text : current?.text ?? '';
  const left = credits && credits.premium && credits.remaining >= 0 ? credits.remaining : null;

  return (
    <section ref={rootRef} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5">
      <div className="mb-3">
        <h3 className="flex items-center gap-2 text-lg font-bold text-[var(--text)]"><span aria-hidden="true">🎬</span> Team Spotlight</h3>
        <p className="mt-0.5 text-xs text-[var(--text-sec)]">with Marcus Cole <span aria-hidden="true">😎</span> &amp; Tony Blaze <span aria-hidden="true">🔥</span> <span className="ml-2 font-medium text-purple-500">AI</span></p>
      </div>
      <div ref={shellRef} className={!open ? 'hidden' : full ? 'fixed inset-0 z-[100] flex flex-col items-center justify-center bg-black' : 'overflow-hidden rounded-xl bg-black'}>
        <div onClick={canToggle ? toggle : undefined} style={fit}
          className={`relative aspect-video w-full overflow-hidden bg-slate-950 text-white [container-type:inline-size] ${canToggle ? 'cursor-pointer' : ''} ${paused ? 'ts-paused' : ''}`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={TWO_SHOT_SRC} alt="" className="ts-zoom absolute inset-0 h-full w-full object-cover opacity-40" />
          {/* The other host, listening: dimmed behind the graphic, or the whole picture for a cutaway. */}
          {(['marcus', 'tony'] as Host[]).map(h => (
            <video key={h} ref={el => { loops.current[h] = el; }} src={LISTEN_SRC[h]} muted loop playsInline preload={open ? 'auto' : 'none'}
              className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-500 ${listener !== h ? 'opacity-0' : cut ? 'opacity-100' : 'opacity-45'}`} />
          ))}
          <div className={`absolute inset-0 bg-gradient-to-r from-slate-950 via-slate-950/75 to-slate-950/10 transition-opacity duration-500 ${cut ? 'opacity-0' : ''}`} />
          {/* The graphic: what the hosts are talking about. Sized from the stage, so it scales with it. */}
          <div key={at.kind === 'block' ? `b${at.index}` : at.kind} className={`absolute inset-0 flex flex-col justify-center px-[6%] pb-10 pt-1 transition-opacity duration-300 ${cut ? 'opacity-0' : ''}`} style={{ fontSize: 'clamp(7px, 1.5cqw, 30px)' }}>
            <div className={`ts-rise text-[1em] font-black uppercase tracking-[0.2em] text-amber-400 ${side ? '@max-md:hidden' : ''}`}>Team Spotlight · {label}</div>
            <div className={`ts-wipe mt-[0.6em] h-[0.3em] w-[6em] rounded-full ${side ? '@max-md:hidden' : ''}`} style={{ background: accent }} />
            {at.kind === 'wait' || (at.kind === 'end' && error) ? (
              <div className="ts-rise mt-[0.6em] text-[2.2em] font-bold leading-tight">{error ?? 'Marcus and Tony are getting to the next topic…'}</div>
            ) : at.kind === 'end' ? (
              <div className="ts-rise mt-[0.6em] text-[2.6em] font-bold">That&apos;s the show.</div>
            ) : topic ? (
              <div className="mt-[0.4em] flex min-h-0 items-start gap-[2.5em]">
                <div className={`min-w-0 flex-1 ${side ? '@max-md:hidden' : ''} ${side && !graphic?.stats?.length ? '@md:max-w-[26em]' : ''}`}>
                  <div className={`ts-rise font-black leading-[1.1] ${side ? 'text-[2.2em]' : 'text-[2.6em]'}`} style={{ animationDelay: '0.1s' }}><span aria-hidden="true">{topic.icon}</span> {topic.headline}</div>
                  <div className="ts-rise mt-[0.3em] text-[1em] text-slate-300" style={{ animationDelay: '0.2s' }}>Topic {block!.topic + 1} of {shown.topics.length}</div>
                  {graphic?.stats?.length ? (
                    <div className={`mt-[1em] grid gap-[0.9em] ${side ? 'max-w-[26em] grid-cols-2' : 'max-w-[56em] grid-cols-4'}`}>
                      {graphic.stats.slice(0, 4).map((st, i) => (
                        <div key={i} className="ts-rise min-w-0 rounded-[0.6em] bg-white px-[0.9em] pb-[0.7em] pt-[0.6em] text-left shadow-[0_6px_18px_rgba(0,0,0,0.35)]" style={{ animationDelay: `${0.35 + i * 0.1}s`, borderTop: `0.3em solid ${i === 0 ? accent : '#cbd5e1'}` }}>
                          <div className="truncate text-[0.75em] font-bold uppercase tracking-[0.1em] text-slate-500">{st.label}</div>
                          <div className="text-[2.3em] font-extrabold leading-[1.05] tabular-nums text-slate-900"><CountUp value={st.value} delay={450 + i * 100} /></div>
                          {st.note && <div className="mt-[0.2em] truncate text-[0.8em] font-bold text-slate-500">{st.note}</div>}
                        </div>
                      ))}
                    </div>
                  ) : graphic?.points?.length ? (
                    <ul className="mt-[1em] max-w-[40em] space-y-[0.5em]">
                      {/* The stories come up one by one as the hosts get through the topic. */}
                      {graphic.points.slice(0, side ? 3 : 4).map((pt, i) => i <= line && (
                        <li key={i} className={`ts-rise rounded-[0.4em] bg-white/10 px-[0.8em] py-[0.45em] font-semibold backdrop-blur-sm ${side ? 'line-clamp-2 text-[1.05em]' : 'truncate text-[1.25em]'}`} style={{ borderLeft: `0.3em solid ${accent}` }}>{pt}</li>
                      ))}
                    </ul>
                  ) : null}
                </div>
                {side && (
                  <div className="ts-rise min-w-0 flex-1 @md:max-w-[30em] @md:flex-none @md:basis-[30em]" style={{ animationDelay: '0.25s' }}>
                    {/* On a phone the table has the stage to itself, under a one-line headline. */}
                    <div className="mb-[0.5em] truncate text-[1.5em] font-black @md:hidden"><span aria-hidden="true">{topic.icon}</span> {topic.headline}</div>
                    {graphic?.line ? <LineBoard line={graphic.line} /> : graphic?.board ? <RankBoard board={graphic.board} /> : null}
                  </div>
                )}
              </div>
            ) : (
              <>
                <div className="ts-rise mt-[0.3em] text-[4.2em] font-black leading-[1.05]" style={{ animationDelay: '0.1s' }}>{shown.school}</div>
                <div className="ts-rise mt-[0.3em] text-[1.4em] text-slate-300" style={{ animationDelay: '0.25s' }}>{[shown.record, shown.rank ? `No. ${shown.rank}` : '', shown.conference].filter(Boolean).join(' · ')}</div>
              </>
            )}
          </div>
          {/* The game's scores in 3D. Loaded with the show, so it is ready by the time the hosts reach the game. */}
          {open && sides && <HighlightReel clips={reelClips} run={at.kind === 'block' && reelClips.length > 0 && line >= 1} paused={paused} {...sides} />}
          {/* The recorded welcome and sign-offs. */}
          <video ref={videoRef} src={SHOW_CLIPS.intro.src} playsInline preload="metadata" onTimeUpdate={onClipTime} onEnded={onClipEnd}
            className={`absolute inset-0 h-full w-full object-cover ${at.kind === 'clip' ? '' : 'hidden'}`} />
          <audio ref={audioRef} onTimeUpdate={onAudioTime} onEnded={onAudioEnd} className="hidden" />
          {paused && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/40">
              <span className="flex h-16 w-16 items-center justify-center rounded-full bg-white/95 shadow-xl sm:h-20 sm:w-20"><svg viewBox="0 0 24 24" aria-hidden="true" className="ml-1 h-8 w-8 fill-purple-600 sm:h-10 sm:w-10"><path d="M8 5v14l11-7z" /></svg></span>
            </div>
          )}
          <button type="button" onClick={e => { e.stopPropagation(); stop(); }} className="absolute right-2 top-2 rounded-lg bg-black/60 px-3 py-1.5 text-xs font-bold hover:bg-black/80">Close</button>
          {/* Controls: play or pause, where the show is, full screen. */}
          <div onClick={e => e.stopPropagation()} className="absolute inset-x-0 bottom-0 flex cursor-default items-center gap-2 bg-gradient-to-t from-black/85 to-transparent px-2 pb-1.5 pt-6 sm:gap-3 sm:px-3 sm:pb-2">
            <button type="button" onClick={toggle} disabled={!canToggle} aria-label={paused ? 'Play' : 'Pause'} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full hover:bg-white/20 disabled:opacity-40">
              <svg viewBox="0 0 24 24" aria-hidden="true" className="h-5 w-5 fill-white">{paused ? <path d="M8 5v14l11-7z" /> : <path d="M6 5h4v14H6zM14 5h4v14h-4z" />}</svg>
            </button>
            {/* One piece of the bar per part of the show. A click jumps to that point; parts still being made are dimmed. */}
            <div className="flex min-w-0 flex-1 items-center gap-1" role="group" aria-label="Episode progress">
              {Array.from({ length: segments }, (_, i) => (
                <button key={i} type="button" disabled={!ready(i)} title={partName(i)} aria-label={`Skip to: ${partName(i)}`}
                  onClick={e => { const r = e.currentTarget.getBoundingClientRect(); /* A pointer click does not keep the keys: Space after it pauses, as it would on a video. */ if (e.detail > 0) e.currentTarget.blur(); seek(i, r.width > 0 && e.clientX > 0 ? Math.min(0.97, Math.max(0, (e.clientX - r.left) / r.width)) : 0); }}
                  className="group/seg flex h-7 min-w-0 flex-1 items-center disabled:cursor-default disabled:opacity-50">
                  <span className="block h-1 w-full overflow-hidden rounded-full bg-white/25 transition-[height] group-enabled/seg:group-hover/seg:h-2">
                    <span className="block h-full rounded-full bg-amber-400" style={{ width: i < pos ? '100%' : i === pos ? `${segFrac * 100}%` : '0%' }} />
                  </span>
                </button>
              ))}
            </div>
            <button type="button" onClick={toggleFull} aria-label={full ? 'Exit full screen' : 'Full screen'} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full hover:bg-white/20">
              <svg viewBox="0 0 24 24" aria-hidden="true" className="h-5 w-5 fill-none stroke-white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{full ? <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" /> : <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />}</svg>
            </button>
          </div>
        </div>
        {/* Who is talking, and what he is saying. Under the picture, so a long line never covers it. */}
        <div style={fit} className="flex min-h-[5.5rem] w-full items-start gap-3 px-4 py-3 text-white">
          {speaker && caption ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={AVATAR_SRC[speaker]} alt="" className="h-10 w-10 shrink-0 rounded-full object-cover" />
              <div className="min-w-0">
                <div className={`flex items-center gap-2 text-xs font-black uppercase tracking-wide text-amber-400 ${paused ? 'ts-paused' : ''}`}>
                  <span>{HOSTS[speaker].name} <span className="font-medium normal-case text-slate-400">{HOSTS[speaker].title}</span></span>
                  {/* On air: a small level meter beside whoever is talking. */}
                  <span aria-hidden="true" className="flex h-3 items-end gap-0.5">{[0, 1, 2, 3].map(k => <span key={k} className="ts-meter h-full w-0.5 rounded-sm bg-amber-400" style={{ animationDelay: `${k * 0.13}s` }} />)}</span>
                </div>
                <p className="mt-0.5 text-sm leading-snug">{caption}</p>
              </div>
            </>
          ) : at.kind === 'end' ? (
            <button type="button" onClick={stop} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-bold hover:bg-blue-700">Back to the Dashboard</button>
          ) : null}
        </div>
      </div>

      {!open && (
        <>
          {/* The show's front door, as on BS Football: the desk, whose show it is, and a play button. */}
          <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-800 shadow-sm">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={TWO_SHOT_SRC} alt="Marcus Cole and Tony Blaze at the Team Spotlight desk" className="absolute inset-0 h-full w-full object-cover" />
            {loading ? (
              <div className="absolute inset-0 flex items-center justify-center bg-black/10">
                <span className={PILL + ' text-purple-700'}><span className="animate-pulse" aria-hidden="true">📺</span> Loading this week&rsquo;s Spotlight…</span>
              </div>
            ) : !user ? (
              <Link href="/login?mode=up" className="group absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/10 transition-colors hover:bg-black/20">
                {PLAY}
                <span className={LABEL}>Sign in to watch</span>
              </Link>
            ) : !premium ? (
              <div className="absolute inset-0 flex items-center justify-center bg-black/10">
                <span className={PILL + ' text-slate-600'}>🔒 Premium members only</span>
              </div>
            ) : (
              <button type="button" onClick={watch} aria-label={`Play Team Spotlight: ${shown.school}`} className="group absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/10 transition-colors hover:bg-black/20">
                {PLAY}
                <span className={LABEL}>Watch your episode</span>
              </button>
            )}
            {/* Lower third: whose show this is. Clicks pass through to the play button. */}
            <div className="pointer-events-none absolute bottom-3 left-3 right-3 flex items-stretch overflow-hidden rounded-lg bg-white/95 shadow-md sm:bottom-5 sm:left-5 sm:right-auto">
              <div className="w-1.5 shrink-0" style={{ background: program?.primaryColor }} />
              <div className="flex items-center gap-2.5 px-3 py-2">
                {program && <Badge program={program} size={36} />}
                <div className="min-w-0">
                  <div className="truncate text-[10px] font-bold uppercase tracking-wider text-purple-700">Team Spotlight · {label}</div>
                  <div className="truncate text-sm font-bold text-slate-900">{shown.school} <span className="font-semibold text-slate-500">· {[shown.record, shown.rank ? `No. ${shown.rank}` : ''].filter(Boolean).join(' · ')}</span></div>
                </div>
              </div>
            </div>
          </div>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
            <ul className="min-w-0 space-y-0.5 text-sm text-[var(--text)]">
              {shown.topics.map(t => <li key={t.headline} className="truncate"><span aria-hidden="true">{t.icon}</span> {t.headline}</li>)}
            </ul>
            {!loading && (
              <p className="text-xs text-[var(--text-sec)] sm:max-w-xs sm:shrink-0 sm:text-right">
                {!user ? 'The show is for Premium members.'
                  : !premium ? 'The show is for Premium members. A Premium membership from BS Football or BS Hoops works here too.'
                  : left === null ? '' : left === 0 ? 'No new episodes left this month. Episodes you have watched still replay.' : `${left} new ${left === 1 ? 'episode' : 'episodes'} left this month`}
              </p>
            )}
          </div>
        </>
      )}
    </section>
  );
}
