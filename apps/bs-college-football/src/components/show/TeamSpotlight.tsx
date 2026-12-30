'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { trackFeature } from '@bs/core/analytics/feature';
import { useSubscription } from '@/components/providers/SubscriptionProvider';
import { AVATAR_SRC, HOSTS, LISTEN_SRC, SHOW_CLIPS, TWO_SHOT_SRC, shotsFor, type EpisodeMessage, type ShowBlock, type ShowCredits, type ShowPayload } from '@/lib/show/episode';
import { Badge } from '@/components/league/parts';
import { buildShow, episodeLabel, type EpisodeInput, type Host, type TopicGraphic } from '@/lib/show/notes';
import type { LeagueState } from '@/lib/league/types';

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

  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const loopRef = useRef<HTMLVideoElement>(null);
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

  // The listening shot plays only while it is on screen.
  useEffect(() => {
    const v = loopRef.current;
    if (!v) return;
    if (shot !== 'card' && !paused) void v.play().catch(() => {}); else v.pause();
  }, [shot, paused]);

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
  // Space pauses, F is full screen, Escape leaves it. Re-bound each render so the keys act on the current segment.
  useEffect(() => {
    if (at.kind === 'idle') return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(el.tagName))) return;
      if (e.key === ' ') { e.preventDefault(); toggle(); }
      else if (e.key === 'f' || e.key === 'F') toggleFull();
      else if (e.key === 'Escape' && full) setFull(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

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
  const segments = shown.topics.length + 3;
  const pos = at.kind === 'clip' ? (at.clip === 'intro' ? 0 : segments - 1) : at.kind === 'block' || at.kind === 'wait' ? Math.min(segments - 2, at.index + 1) : at.kind === 'end' ? segments : 0;
  const segFrac = at.kind === 'clip' && at.clip !== 'intro' ? (at.clip === 'marcusOut' ? frac / 2 : 0.5 + frac / 2) : at.kind === 'wait' ? 0 : frac;
  const canToggle = at.kind === 'clip' || at.kind === 'block';
  const accent = program?.primaryColor ?? '#f59e0b';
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
          <img src={TWO_SHOT_SRC} alt="" className="ts-zoom absolute inset-0 h-full w-full object-cover opacity-30" />
          <div className="absolute inset-0 bg-gradient-to-r from-slate-950 via-slate-950/75 to-slate-950/10" />
          {/* The graphic: what the hosts are talking about. Sized from the stage, so it scales with it. */}
          <div key={at.kind === 'block' ? `b${at.index}` : at.kind} className="absolute inset-0 flex flex-col justify-center px-[6%] pb-10 pt-1" style={{ fontSize: 'clamp(7px, 1.5cqw, 30px)' }}>
            <div className="ts-rise text-[1em] font-black uppercase tracking-[0.2em] text-amber-400">Team Spotlight · {label}</div>
            <div className="ts-wipe mt-[0.6em] h-[0.3em] w-[6em] rounded-full" style={{ background: accent }} />
            {at.kind === 'wait' || (at.kind === 'end' && error) ? (
              <div className="ts-rise mt-[0.6em] text-[2.2em] font-bold leading-tight">{error ?? 'Marcus and Tony are getting to the next topic…'}</div>
            ) : at.kind === 'end' ? (
              <div className="ts-rise mt-[0.6em] text-[2.6em] font-bold">That&apos;s the show.</div>
            ) : topic ? (
              <>
                <div className="ts-rise mt-[0.35em] text-[2.6em] font-black leading-[1.1]" style={{ animationDelay: '0.1s' }}><span aria-hidden="true">{topic.icon}</span> {topic.headline}</div>
                <div className="ts-rise mt-[0.3em] text-[1em] text-slate-300" style={{ animationDelay: '0.2s' }}>Topic {block!.topic + 1} of {shown.topics.length}</div>
                {graphic?.stats?.length ? (
                  <div className="mt-[1em] grid max-w-[56em] grid-cols-4 gap-[0.9em]">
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
                    {graphic.points.slice(0, 4).map((pt, i) => i <= line && (
                      <li key={i} className="ts-rise truncate rounded-[0.4em] bg-white/10 px-[0.8em] py-[0.45em] text-[1.25em] font-semibold backdrop-blur-sm" style={{ borderLeft: `0.3em solid ${accent}` }}>{pt}</li>
                    ))}
                  </ul>
                ) : null}
              </>
            ) : (
              <>
                <div className="ts-rise mt-[0.3em] text-[4.2em] font-black leading-[1.05]" style={{ animationDelay: '0.1s' }}>{shown.school}</div>
                <div className="ts-rise mt-[0.3em] text-[1.4em] text-slate-300" style={{ animationDelay: '0.25s' }}>{[shown.record, shown.rank ? `No. ${shown.rank}` : '', shown.conference].filter(Boolean).join(' · ')}</div>
              </>
            )}
          </div>
          {/* The other host, listening. */}
          <video ref={loopRef} key={shot === 'card' ? 'none' : shot} src={shot === 'card' ? undefined : LISTEN_SRC[shot]} muted loop playsInline preload="none"
            className={`absolute inset-0 h-full w-full object-cover ${at.kind === 'block' && shot !== 'card' ? '' : 'hidden'}`} />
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
            <div className="flex min-w-0 flex-1 items-center gap-1" role="progressbar" aria-label="Episode progress" aria-valuemin={0} aria-valuemax={segments} aria-valuenow={Math.min(segments, pos)}>
              {Array.from({ length: segments }, (_, i) => (
                <div key={i} className="h-1 flex-1 overflow-hidden rounded-full bg-white/25"><div className="h-full rounded-full bg-amber-400" style={{ width: i < pos ? '100%' : i === pos ? `${segFrac * 100}%` : '0%' }} /></div>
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
