'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useSubscription } from '@/components/providers/SubscriptionProvider';
import { EPISODE_PACK } from '@bs/core/billing';
import { SPOTLIGHT_HOSTS, type SpotlightEpisode } from '@/lib/show/spotlight';
import type { PodcastSpeaker } from '@/lib/show/podcastScript';
import {
  buildChapters, buildShowAudioRequest, cachedShowAudio, chapterIndexForLine, chapterStarts, computeLineTimings,
  estimatedGenProgress, fallbackNote, forgetShowAudio, formatClock, lineIndexAt, objectUrlFor, requestShowAudio, scriptFor, showAudioKey,
  type FallbackReason, type LineTiming, type ShowAudioRequestBody,
} from '@/lib/show/showAudio';
import { trackFeature } from '@bs/core/analytics/feature';
import { pricingHref } from '@bs/core/analytics/paywall';

const trackedEpisodes = new Set<string>();

/** `unavailable`: the studio audio could not be played. The player is silent
 *  and shows a note, a Retry where one can help, and the transcript. */
type Phase = 'idle' | 'generating' | 'ready' | 'playing' | 'paused' | 'ended' | 'unavailable';

const SPEEDS = [1, 1.25, 1.5] as const;

const HOST: Record<PodcastSpeaker, { name: string; avatar: string; voice: 'analyst' | 'take'; color: string; tint: string }> = {
  marcus: { name: SPOTLIGHT_HOSTS.analyst.name, avatar: SPOTLIGHT_HOSTS.analyst.avatar, voice: 'analyst', color: '#2563eb', tint: '#dbeafe' },
  tony: { name: SPOTLIGHT_HOSTS.take.name, avatar: SPOTLIGHT_HOSTS.take.avatar, voice: 'take', color: '#dc2626', tint: '#fee2e2' },
};

function formatReset(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/**
 * The Show audio player — studio two-voice audio from /api/spotlight-audio,
 * with chapters, scrub, speed and a synced transcript. Studio audio is the
 * only voice: when it can't be played (not configured / signed out / not
 * Premium / out of credits / error / timeout) the player stays silent, says
 * why, offers Retry where one can help, and leaves the transcript to read.
 * There is no browser text-to-speech fallback.
 *
 * `compact` is the dashboard flavour (shorter transcript); `autoStart` begins
 * as soon as it mounts (the dashboard "Listen" pill mounts it on click).
 */
interface PlayerProps {
  episode: SpotlightEpisode;
  teamName: string;
  compact?: boolean;
  autoStart?: boolean;
  onClose?: () => void;
}

export function ShowAudioPlayer(props: PlayerProps) {
  const body = useMemo(() => buildShowAudioRequest(props.episode, props.teamName), [props.episode, props.teamName]);
  const key = useMemo(() => showAudioKey(body), [body]);
  const { user, hasFeature, loading } = useSubscription();
  // Listening is Premium. Free and signed-out users get the upsell and the
  // written episode below. Nobody gets a browser voice, Premium included.
  if (!loading && (!user || !hasFeature('podcast_credits'))) {
    return <PremiumUpsell signedIn={!!user} onClose={props.onClose} />;
  }
  // A new episode (sim advanced) remounts the player fresh; the previous
  // episode's audio stays in the in-memory cache for a replay.
  return <PlayerInner key={key} {...props} body={body} audioKey={key} />;
}

function PremiumUpsell({ signedIn, onClose }: { signedIn: boolean; onClose?: () => void }) {
  return (
    <div className="rounded-xl border p-3 flex items-center gap-3" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }} data-testid="show-audio-upsell">
      <div className="shrink-0 h-11 w-11 rounded-full grid place-items-center text-lg text-white" style={{ background: 'var(--accent)' }} aria-hidden>🔒</div>
      <div className="min-w-0 flex-1">
        <div className="text-[10px] font-bold uppercase tracking-wide text-[var(--text-sec)]">Hoops Tonight · Studio audio</div>
        <div className="text-sm font-semibold leading-snug">Hear Marcus &amp; Tony call your week — Premium</div>
        <p className="text-xs text-[var(--text-sec)] mt-0.5">Two studio voices, your stats, every episode. The written show is free below.</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <Link href={pricingHref('show_audio')} className="inline-flex items-center min-h-9 px-3 rounded-lg text-xs font-bold text-white" style={{ background: 'var(--accent)' }}>Go Premium</Link>
          {!signedIn && (
            <Link href="/login?next=/show" className="inline-flex items-center min-h-9 px-3 rounded-lg border text-xs font-semibold hover:bg-[var(--surface-2)]" style={{ borderColor: 'var(--border)' }}>Sign in</Link>
          )}
        </div>
      </div>
      {onClose && (
        <button onClick={onClose} aria-label="Close" className="shrink-0 h-8 w-8 rounded-full grid place-items-center text-[var(--text-sec)] hover:bg-[var(--surface-2)]">✕</button>
      )}
    </div>
  );
}

function PlayerInner({ episode, compact = false, autoStart = false, onClose, body, audioKey: key }: PlayerProps & { body: ShowAudioRequestBody; audioKey: string }) {
  const { podcastCredits, refreshPodcastCredits, tier } = useSubscription();
  // Episode packs (BS Football parity): Premium users out of the month's
  // studio episodes can buy more. Hidden until the Stripe price is configured.
  const [buying, setBuying] = useState<'idle' | 'loading' | 'error'>('idle');
  const canBuyPack = tier === 'premium' && !!EPISODE_PACK.priceId;
  const buyPack = useCallback(async () => {
    setBuying('loading');
    try {
      const res = await fetch('/api/stripe/checkout', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ product: 'episode_pack' }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.url) throw new Error(json.error ?? String(res.status));
      window.location.href = json.url;
    } catch {
      setBuying('error');
    }
  }, []);
  const lines = useMemo(() => scriptFor(body), [body]);
  const chapters = useMemo(() => buildChapters(lines, body.topics), [lines, body]);

  const [phase, setPhase] = useState<Phase>('idle');
  const [reason, setReason] = useState<FallbackReason | null>(null);
  const [rate, setRate] = useState<number>(1);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [timings, setTimings] = useState<LineTiming[]>([]);
  const [genProgress, setGenProgress] = useState(0);
  const [showTranscript, setShowTranscript] = useState(!compact);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const rateRef = useRef(rate);
  const transcriptRef = useRef<HTMLOListElement | null>(null);

  const currentLine = timings.length ? lineIndexAt(timings, time) : -1;
  const currentChapter = currentLine >= 0 ? chapterIndexForLine(chapters, currentLine) : 0;
  const starts = useMemo(() => chapterStarts(chapters, timings), [chapters, timings]);

  // Studio audio can't be played: go quiet and hand over to the transcript.
  // (No other voice takes over. See fallbackNote for the note and Retry.)
  const failStudio = useCallback((why: FallbackReason) => {
    audioRef.current?.pause();
    audioRef.current = null;
    setReason(why);
    setTimings([]);
    setDuration(0);
    setTime(0);
    setPhase('unavailable');
  }, []);

  // ── Studio engine ────────────────────────────────────────────────────
  const attachStudio = useCallback((url: string, lineBytes: number[] | null, autoplay: boolean) => {
    audioRef.current?.pause();
    const a = new Audio(url);
    a.preload = 'auto';
    a.playbackRate = rateRef.current;
    audioRef.current = a;
    a.addEventListener('loadedmetadata', () => {
      const d = Number.isFinite(a.duration) ? a.duration : 0;
      setDuration(d);
      setTimings(computeLineTimings(lines, d, lineBytes));
    });
    const live = () => audioRef.current === a; // ignore a detached element
    a.addEventListener('timeupdate', () => { if (live()) setTime(a.currentTime); });
    a.addEventListener('play', () => {
      if (!live()) return;
      setPhase('playing');
      // Count each episode once per page load, not every resume.
      if (!trackedEpisodes.has(key)) { trackedEpisodes.add(key); trackFeature('spotlight_audio'); }
    });
    a.addEventListener('pause', () => { if (live()) setPhase(p => (p === 'ended' ? p : 'paused')); });
    a.addEventListener('ended', () => { if (live()) setPhase('ended'); });
    a.addEventListener('error', () => {
      // Decoding failed. Drop the cached bytes so Retry fetches them again.
      if (audioRef.current !== a) return;
      forgetShowAudio(key);
      failStudio('error');
    });
    setReason(null);
    setPhase('ready');
    if (autoplay) a.play().catch(() => setPhase('ready')); // autoplay blocked → wait for a tap
  }, [failStudio, key, lines]);

  const load = useCallback(async () => {
    const hit = cachedShowAudio(key);
    if (hit) { attachStudio(objectUrlFor(hit), hit.lineBytes, true); return; }
    setReason(null);
    setPhase('generating');
    setGenProgress(0);
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const t0 = performance.now();
    const tick = window.setInterval(() => setGenProgress(estimatedGenProgress(performance.now() - t0, lines.length)), 250);
    const res = await requestShowAudio(body, { signal: ctrl.signal });
    window.clearInterval(tick);
    if (ctrl.signal.aborted) return; // superseded or unmounted
    if (res.ok) {
      void refreshPodcastCredits(); // a cache miss spent a credit
      attachStudio(objectUrlFor(res), res.lineBytes, true);
    } else {
      if (res.reason === 'out_of_credits') void refreshPodcastCredits();
      failStudio(res.reason);
    }
  }, [attachStudio, body, failStudio, key, lines.length, refreshPodcastCredits]);

  // ── Controls ─────────────────────────────────────────────────────────
  // Play doubles as "ask the studio" (first tap) and as Retry (after a
  // failure): with no audio attached there is nothing else it could start.
  function play() {
    if (phase === 'generating') return;
    const a = audioRef.current;
    if (!a) { void load(); return; }
    if (phase === 'ended') a.currentTime = 0;
    a.play().catch(() => {});
  }

  function pause() {
    audioRef.current?.pause();
  }

  function seekTo(t: number) {
    const a = audioRef.current;
    if (!a || !timings.length) return;
    const clamped = Math.max(0, Math.min(t, duration));
    a.currentTime = clamped;
    setTime(clamped);
    if (phase === 'ended') setPhase('paused');
  }

  const seekLine = (i: number) => timings[i] && seekTo(timings[i].start + 0.01);
  const jumpChapter = (delta: number) => {
    const target = Math.max(0, Math.min(chapters.length - 1, currentChapter + delta));
    seekLine(chapters[target].startLine);
  };

  function cycleSpeed() {
    const next = SPEEDS[(SPEEDS.indexOf(rate as (typeof SPEEDS)[number]) + 1) % SPEEDS.length];
    setRate(next);
    rateRef.current = next;
    if (audioRef.current) audioRef.current.playbackRate = next;
  }

  // Auto-start once (dashboard "Listen").
  // Via a ref so a changing `load` identity never restarts generation; the
  // cleanup resets the guard so a StrictMode/dev remount (whose teardown
  // aborted the first request) starts again.
  const loadRef = useRef(load);
  useEffect(() => { loadRef.current = load; }, [load]);
  const autoStarted = useRef(false);
  useEffect(() => {
    if (!autoStart || autoStarted.current) return;
    autoStarted.current = true;
    void loadRef.current();
    return () => { autoStarted.current = false; };
  }, [autoStart]);

  // Teardown.
  useEffect(() => () => {
    abortRef.current?.abort();
    audioRef.current?.pause();
    audioRef.current = null;
  }, []);

  // Keep the active transcript line in view (inside the transcript box only).
  useEffect(() => {
    const box = transcriptRef.current;
    if (!box || currentLine < 0 || (phase !== 'playing' && phase !== 'paused')) return;
    const el = box.querySelector<HTMLElement>(`[data-line="${currentLine}"]`);
    if (el) box.scrollTo({ top: el.offsetTop - box.clientHeight / 2 + el.clientHeight / 2, behavior: 'smooth' });
  }, [currentLine, phase]);

  // ── Render ───────────────────────────────────────────────────────────
  const unavailable = phase === 'unavailable';
  const hasAudio = phase === 'ready' || phase === 'playing' || phase === 'paused' || phase === 'ended';
  const note = unavailable && reason ? fallbackNote(reason, formatReset(podcastCredits.resetAt)) : null;
  const canRetry = !!note?.retry;
  const isPlaying = phase === 'playing';
  const pct = duration > 0 ? (time / duration) * 100 : 0;
  const chapter = chapters[currentChapter];
  const transcriptMax = compact ? 'max-h-48' : 'max-h-[26rem]';

  return (
    <div className="rounded-xl border" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }} data-testid="show-audio-player" data-mode={hasAudio ? 'studio' : 'none'} data-phase={phase}>
      {/* Header row: big play button + episode / chapter info */}
      <div className="flex items-center gap-3 p-3">
        <button
          onClick={isPlaying ? pause : play}
          disabled={phase === 'generating' || (unavailable && !canRetry)}
          aria-label={isPlaying ? 'Pause' : unavailable ? (canRetry ? 'Retry studio audio' : 'Studio audio unavailable') : 'Play'}
          className="shrink-0 h-11 w-11 rounded-full grid place-items-center text-lg text-white shadow-sm transition-opacity disabled:opacity-60 hover:opacity-90"
          style={{ background: 'var(--accent)' }}
        >
          {phase === 'generating' ? <span className="h-4 w-4 rounded-full border-2 border-white/60 border-t-transparent animate-spin" aria-hidden /> : isPlaying ? '❚❚' : phase === 'ended' || (unavailable && canRetry) ? '↺' : '▶'}
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-[var(--text-sec)]">
            <span>{episode.title}</span>
            {hasAudio && (
              <span className="rounded-full px-1.5 py-px normal-case tracking-normal font-semibold" style={{ background: 'var(--muted)', color: 'var(--text-sec)' }}>
                🎙️ Studio audio
              </span>
            )}
          </div>
          <div className="text-sm font-semibold leading-snug truncate" title={chapter?.title}>
            {phase === 'idle' ? 'Listen to this week’s episode' : phase === 'generating' ? 'Recording the studio episode…' : unavailable ? 'Studio audio unavailable' : chapter?.title}
          </div>
          {phase === 'generating' && (
            <div className="mt-1.5 h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--surface-2)' }}>
              <div className="h-full rounded-full transition-[width] duration-200" style={{ width: `${Math.round(genProgress * 100)}%`, background: 'var(--accent)' }} />
            </div>
          )}
        </div>
        {onClose && (
          <button onClick={onClose} aria-label="Close player" className="shrink-0 h-8 w-8 rounded-full grid place-items-center text-[var(--text-sec)] hover:bg-[var(--surface-2)]">✕</button>
        )}
      </div>

      {note && (
        <div className="mx-3 mb-2 rounded-lg px-3 py-1.5 text-xs flex flex-wrap items-center gap-x-2 gap-y-1" style={{ background: 'var(--muted)', color: 'var(--text-sec)' }} role="status" data-testid="show-audio-note">
          <span>{note.text}</span>
          {canRetry && (
            <button onClick={() => void load()} className="font-bold hover:underline" style={{ color: 'var(--accent)' }} data-testid="show-audio-retry">Retry</button>
          )}
          {note.cta && <Link href={note.cta.href} className="font-bold hover:underline" style={{ color: 'var(--accent)' }}>{note.cta.label} →</Link>}
          {reason === 'out_of_credits' && canBuyPack && (
            <button
              onClick={() => void buyPack()}
              disabled={buying === 'loading'}
              className="font-bold hover:underline disabled:opacity-60"
              style={{ color: 'var(--accent)' }}
            >
              {buying === 'loading' ? 'Opening checkout…' : `Get ${EPISODE_PACK.credits} more episodes · ${EPISODE_PACK.priceLabel} →`}
            </button>
          )}
          {buying === 'error' && <span className="text-red-600">Couldn&apos;t open checkout. Try again.</span>}
        </div>
      )}

      {hasAudio && (
        <>
          {/* Scrub bar with chapter ticks */}
          <div className="px-3">
            <div className="relative h-5 flex items-center">
              <div className="absolute inset-x-0 h-1.5 rounded-full" style={{ background: 'var(--surface-2)' }} />
              <div className="absolute left-0 h-1.5 rounded-full" style={{ width: `${pct}%`, background: 'var(--accent)' }} />
              {duration > 0 && starts.slice(1).map((s, i) => (
                <span key={i} className="absolute h-2.5 w-0.5 rounded" style={{ left: `${(s / duration) * 100}%`, background: 'var(--border)' }} aria-hidden />
              ))}
              <input
                type="range" min={0} max={duration || 0} step={0.1} value={Math.min(time, duration || 0)}
                onChange={e => seekTo(Number(e.target.value))}
                aria-label="Seek"
                className="absolute inset-0 w-full opacity-0 cursor-pointer"
              />
              <span className="absolute h-3.5 w-3.5 rounded-full border-2 bg-white pointer-events-none -translate-x-1/2 shadow-sm" style={{ left: `${pct}%`, borderColor: 'var(--accent)' }} aria-hidden />
            </div>
            <div className="flex items-center gap-2 text-[11px] tabular-nums text-[var(--text-sec)]">
              <span>{formatClock(time)}</span>
              <span className="flex-1" />
              <span>{formatClock(duration)}</span>
            </div>
          </div>

          {/* Transport */}
          <div className="flex items-center gap-1.5 px-3 pb-2 pt-1 flex-wrap">
            <button onClick={() => jumpChapter(-1)} disabled={currentChapter === 0} className="rounded-md px-2 py-1 text-xs font-semibold border disabled:opacity-40 hover:bg-[var(--surface-2)]" style={{ borderColor: 'var(--border)' }} aria-label="Previous segment">⏮ Prev</button>
            <button onClick={() => jumpChapter(1)} disabled={currentChapter >= chapters.length - 1} className="rounded-md px-2 py-1 text-xs font-semibold border disabled:opacity-40 hover:bg-[var(--surface-2)]" style={{ borderColor: 'var(--border)' }} aria-label="Next segment">Next ⏭</button>
            <button onClick={cycleSpeed} className="rounded-md px-2 py-1 text-xs font-bold border tabular-nums hover:bg-[var(--surface-2)]" style={{ borderColor: 'var(--border)' }} aria-label="Playback speed">{rate}x</button>
            <span className="flex-1" />
            <button onClick={() => setShowTranscript(v => !v)} className="text-xs font-semibold hover:underline" style={{ color: 'var(--accent)' }}>{showTranscript ? 'Hide transcript' : 'Show transcript'}</button>
          </div>

          {/* Chapters */}
          <div className="flex gap-1.5 overflow-x-auto px-3 pb-2" role="tablist" aria-label="Segments">
            {chapters.map((c, i) => (
              <button
                key={i}
                role="tab"
                aria-selected={i === currentChapter}
                onClick={() => seekLine(c.startLine)}
                className="shrink-0 max-w-[13rem] truncate rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors"
                style={i === currentChapter
                  ? { borderColor: 'var(--accent)', background: 'color-mix(in srgb, var(--accent) 12%, var(--surface))', color: 'var(--foreground)' }
                  : { borderColor: 'var(--border)', background: 'var(--surface)', color: 'var(--text-sec)' }}
                title={c.title}
              >
                <span className="tabular-nums opacity-70 mr-1">{formatClock(starts[i] ?? 0)}</span>{c.title}
              </button>
            ))}
          </div>
        </>
      )}

      {/* Transcript: synced and tappable while studio audio is loaded; a
          plain read-along (always open) when the studio is unavailable. */}
      {((hasAudio && showTranscript) || unavailable) && (
        <ol ref={transcriptRef} className={`relative ${transcriptMax} overflow-y-auto border-t px-3 py-2 space-y-1`} style={{ borderColor: 'var(--border)' }} data-testid="show-transcript">
          {lines.map((l, i) => {
            const h = HOST[l.speaker];
            const active = hasAudio && i === currentLine && phase !== 'ready';
            const chapterHead = chapters.find(c => c.startLine === i);
            const bubble = (
              <>
                <span className="shrink-0 h-7 w-7 rounded-full grid place-items-center text-sm" style={{ background: h.tint }} aria-hidden>{h.avatar}</span>
                <span className="min-w-0">
                  <span className="block text-[10px] font-bold uppercase tracking-wide" style={{ color: h.color }}>{h.name}</span>
                  <span className={`block text-sm leading-snug ${active || unavailable ? 'text-[var(--foreground)]' : 'text-[var(--text-sec)]'}`}>{l.text}</span>
                </span>
              </>
            );
            return (
              <li key={i} data-line={i}>
                {chapterHead && i > 0 && <div className="pt-2 pb-1 text-[10px] font-bold uppercase tracking-wide text-[var(--text-sec)] truncate">{chapterHead.title}</div>}
                {hasAudio ? (
                  <button
                    onClick={() => seekLine(i)}
                    aria-current={active ? 'true' : undefined}
                    className="w-full flex items-start gap-2 rounded-lg px-2 py-1.5 text-left transition-colors"
                    style={active ? { background: 'color-mix(in srgb, var(--accent) 10%, var(--surface))', boxShadow: 'inset 3px 0 0 var(--accent)' } : undefined}
                  >
                    {bubble}
                  </button>
                ) : (
                  <div className="flex items-start gap-2 px-2 py-1.5">{bubble}</div>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
