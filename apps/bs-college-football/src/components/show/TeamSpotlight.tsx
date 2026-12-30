'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { trackFeature } from '@bs/core/analytics/feature';
import { useSubscription } from '@/components/providers/SubscriptionProvider';
import { AVATAR_SRC, HOSTS, LISTEN_SRC, SHOW_CLIPS, TWO_SHOT_SRC, shotsFor, type EpisodeMessage, type ShowBlock, type ShowCredits, type ShowPayload } from '@/lib/show/episode';
import { buildEpisode, episodeLabel, type EpisodeInput, type Host } from '@/lib/show/notes';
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
 * The clip video and the voice audio are always mounted, so pressing Watch
 * Show can start them inside the tap (phones refuse sound started later).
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

export function TeamSpotlight({ league }: { league: LeagueState }) {
  const { user, loading, tier, isAdmin, isFoundingMember } = useSubscription();
  const premium = tier === 'premium' || isAdmin || isFoundingMember;
  const episode = useMemo(() => buildEpisode(league), [league]);
  const [credits, setCredits] = useState<ShowCredits | null>(null);
  const [at, setAt] = useState<At>({ kind: 'idle' });
  const [blocks, setBlocks] = useState<ShowBlock[]>([]);
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [line, setLine] = useState(0);
  const [paused, setPaused] = useState(false);
  /** The episode being played: the save may move on while it does. */
  const [playing, setPlaying] = useState<EpisodeInput | null>(null);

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
    setAt({ kind: 'idle' }); setBlocks([]); setComplete(false); setError(null); setPaused(false); setPlaying(null);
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
    if (!episode) return;
    trackFeature('spotlight_show', { app: 'college' });
    setPlaying(episode);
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
    if (at.kind === 'wait') goTo(at.index, blocks, complete, !!error);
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

  // The picture and the words under it come into view together when the show starts.
  const isOpen = at.kind !== 'idle';
  useEffect(() => { if (isOpen) rootRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, [isOpen]);

  if (!episode && at.kind === 'idle') return null;
  const shown = playing ?? episode!;
  const label = episodeLabel(shown);
  const open = isOpen;
  const topic = block && block.topic >= 0 ? shown.topics[block.topic] : undefined;
  const speaker: Host | null = at.kind === 'clip' ? SHOW_CLIPS[at.clip].speaker : current?.speaker ?? null;
  const caption = at.kind === 'clip' ? SHOW_CLIPS[at.clip].text : current?.text ?? '';
  const left = credits && credits.premium && credits.remaining >= 0 ? credits.remaining : null;

  return (
    <div ref={rootRef} className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]">
      <div className={open ? 'bg-black' : 'hidden'}>
        <div className="relative mx-auto aspect-video w-full max-w-3xl overflow-hidden bg-slate-950 text-white">
          {/* The topic card: what the hosts are talking about. */}
          <div className="absolute inset-0 flex flex-col justify-center gap-2 px-5 sm:px-10">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={TWO_SHOT_SRC} alt="" className="absolute inset-0 h-full w-full object-cover opacity-25" />
            <div className="absolute inset-0 bg-gradient-to-r from-slate-950 via-slate-950/80 to-transparent" />
            <div className="relative">
              <div className="text-[10px] font-black uppercase tracking-[0.2em] text-amber-400 sm:text-xs">Team Spotlight · {label}</div>
              {at.kind === 'wait' || (at.kind === 'end' && error) ? (
                <div className="mt-2 text-base font-bold sm:text-2xl">{error ?? 'Marcus and Tony are getting to the next topic…'}</div>
              ) : at.kind === 'end' ? (
                <div className="mt-2 text-base font-bold sm:text-2xl">That&apos;s the show.</div>
              ) : topic ? (
                <>
                  <div className="mt-2 text-xl font-black leading-tight sm:text-4xl"><span aria-hidden="true">{topic.icon}</span> {topic.headline}</div>
                  <div className="mt-1 text-xs text-slate-300 sm:text-sm">Topic {block!.topic + 1} of {shown.topics.length}</div>
                </>
              ) : (
                <>
                  <div className="mt-2 text-2xl font-black leading-tight sm:text-5xl">{shown.school}</div>
                  <div className="mt-1 text-xs text-slate-300 sm:text-base">{[shown.record, shown.rank ? `No. ${shown.rank}` : '', shown.conference].filter(Boolean).join(' · ')}</div>
                </>
              )}
            </div>
          </div>
          {/* The other host, listening. */}
          <video ref={loopRef} key={shot === 'card' ? 'none' : shot} src={shot === 'card' ? undefined : LISTEN_SRC[shot]} muted loop playsInline preload="none"
            className={`absolute inset-0 h-full w-full object-cover ${at.kind === 'block' && shot !== 'card' ? '' : 'hidden'}`} />
          {/* The recorded welcome and sign-offs. */}
          <video ref={videoRef} src={SHOW_CLIPS.intro.src} playsInline preload="metadata" onTimeUpdate={onClipTime} onEnded={onClipEnd}
            className={`absolute inset-0 h-full w-full object-cover ${at.kind === 'clip' ? '' : 'hidden'}`} />
          <audio ref={audioRef} onTimeUpdate={onAudioTime} onEnded={onAudioEnd} className="hidden" />
          {paused && <div className="absolute inset-0 flex items-center justify-center bg-black/40 text-sm font-bold">Paused</div>}
          <div className="absolute right-2 top-2 flex gap-2">
            {(at.kind === 'clip' || at.kind === 'block') && (
              <button type="button" onClick={toggle} className="rounded-lg bg-black/60 px-3 py-1.5 text-xs font-bold hover:bg-black/80">{paused ? 'Resume' : 'Pause'}</button>
            )}
            <button type="button" onClick={stop} className="rounded-lg bg-black/60 px-3 py-1.5 text-xs font-bold hover:bg-black/80">Close</button>
          </div>
        </div>
        {/* Who is talking, and what he is saying. Under the picture, so a long line never covers it. */}
        <div className="mx-auto flex min-h-[5.5rem] w-full max-w-3xl items-start gap-3 px-4 py-3 text-white">
          {speaker && caption ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={AVATAR_SRC[speaker]} alt="" className="h-10 w-10 shrink-0 rounded-full object-cover" />
              <div className="min-w-0">
                <div className="text-xs font-black uppercase tracking-wide text-amber-400">{HOSTS[speaker].name} <span className="font-medium normal-case text-slate-400">{HOSTS[speaker].title}</span></div>
                <p className="mt-0.5 text-sm leading-snug">{caption}</p>
              </div>
            </>
          ) : at.kind === 'end' ? (
            <button type="button" onClick={stop} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-bold hover:bg-blue-700">Back to the Dashboard</button>
          ) : null}
        </div>
      </div>

      {!open && (
        <div className="flex flex-col sm:flex-row">
          <div className="relative aspect-video w-full shrink-0 bg-slate-950 sm:w-72">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={TWO_SHOT_SRC} alt="Marcus Cole and Tony Blaze on the Team Spotlight set" className="absolute inset-0 h-full w-full object-cover" />
            <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/80 to-transparent px-3 pb-2 pt-6 text-[10px] font-black uppercase tracking-[0.2em] text-amber-400">Team Spotlight</div>
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-2 p-4 sm:p-5">
            <div>
              <h3 className="text-lg font-bold text-[var(--text)]">Team Spotlight: {label}</h3>
              <p className="text-xs text-[var(--text-sec)]">Marcus Cole and Tony Blaze on {shown.school}.</p>
            </div>
            <ul className="space-y-0.5 text-sm">
              {shown.topics.map(t => <li key={t.headline} className="truncate"><span aria-hidden="true">{t.icon}</span> {t.headline}</li>)}
            </ul>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-2">
              {loading ? (
                <span className="text-xs text-[var(--text-sec)]">Checking your account…</span>
              ) : !user ? (
                <>
                  <Link href="/login?mode=up" className="inline-flex items-center rounded-lg bg-blue-600 px-4 py-2 text-sm font-bold text-white hover:bg-blue-700">Sign in to watch</Link>
                  <span className="text-xs text-[var(--text-sec)]">The show is for Premium members.</span>
                </>
              ) : !premium ? (
                <span className="rounded-lg bg-[var(--surface-2)] px-3 py-2 text-xs text-[var(--text-sec)]">🔒 The show is for Premium members. A Premium membership from BS Football or BS Hoops works here too.</span>
              ) : (
                <>
                  <button type="button" onClick={watch} className="inline-flex items-center rounded-lg bg-blue-600 px-4 py-2 text-sm font-bold text-white shadow-lg shadow-blue-600/20 hover:bg-blue-700 active:scale-[0.98]">▶ Watch Show</button>
                  {left !== null && <span className="text-xs text-[var(--text-sec)]">{left === 0 ? 'No new episodes left this month. Episodes you have watched still replay.' : `${left} new ${left === 1 ? 'episode' : 'episodes'} left this month`}</span>}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
