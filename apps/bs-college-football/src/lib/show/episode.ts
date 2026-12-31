/**
 * Team Spotlight: an episode as the player receives it. Client-safe (types
 * and the clips' timings only); the episode is made in lib/show/produce.ts.
 */
import type { Host } from './notes';

/** One stretch of voiced conversation: the opening line, or a whole topic. */
export interface ShowBlock {
  index: number;
  /** The topic it belongs to (index into the episode's topics); -1 for the opening line. */
  topic: number;
  /** Base64 mp3 of the whole block. */
  audio: string;
  /** Each line and where it sits in the audio (seconds). */
  lines: { speaker: Host; text: string; start: number; duration: number; /** The score this line is about (its number in the game), when the writer named one. */ play?: number }[];
}

/** A finished episode (what the cache stores and a replay returns). */
export interface ShowPayload { blocks: ShowBlock[] }

/** What a fresh episode streams, one JSON object per line. */
export type EpisodeMessage =
  | ({ type: 'block' } & ShowBlock)
  | { type: 'done' }
  | { type: 'error'; message: string };

/** How many episodes the viewer has left (GET /api/spotlight-show). -1 means no limit. */
export interface ShowCredits { signedIn: boolean; premium: boolean; remaining: number; limit: number; resetAt: string | null }

/**
 * The hosts' recorded clips, the same files BS Football's show opens and
 * closes with (public/show, copied from that app). `speech` is where the words
 * start and end inside the file, so playback can trim the silence around them.
 */
export const SHOW_CLIPS = {
  intro: { src: '/show/marcus_intro_v2.mp4', speaker: 'marcus', text: "Welcome back to Team Spotlight. I'm Marcus Cole, and as always, I've got Tony Blaze with me.", speech: { start: 0.18, end: 5.3 } },
  marcusOut: { src: '/show/marcus_outro_v2.mp4', speaker: 'marcus', text: "And that's the show. Thanks for spending some time with us on Team Spotlight. We'll see you next week.", speech: { start: 0.18, end: 5.44 } },
  tonyOut: { src: '/show/tony_outro_v2.mp4', speaker: 'tony', text: "Stay loud, keep grinding, and we'll talk to you next time. I'm Tony Blaze. We're out.", speech: { start: 0.16, end: 5.84 } },
} as const satisfies Record<string, { src: string; speaker: Host; text: string; speech: { start: number; end: number } }>;

/** The shot of a host listening, shown while the other one talks. */
export const LISTEN_SRC: Record<Host, string> = { marcus: '/show/ots/marcus_listen.mp4', tony: '/show/ots/tony_listen.mp4' };
export const TWO_SHOT_SRC = '/show/two_shot.jpg';
export const AVATAR_SRC: Record<Host, string> = { marcus: '/show/avatars/marcus.jpg', tony: '/show/avatars/tony.jpg' };
export const HOSTS: Record<Host, { name: string; title: string }> = {
  marcus: { name: 'Marcus Cole', title: 'Analyst' },
  tony: { name: 'Tony Blaze', title: 'Hot Takes' },
};

const other = (h: Host): Host => (h === 'marcus' ? 'tony' : 'marcus');
const words = (s: string) => s.split(/\s+/).length;

/**
 * What is on screen for each line of a block: the topic's card, or the other
 * host listening. A topic opens on its card, a short line never cuts, and the
 * listening shot is a cutaway of one line at a time, not the default picture.
 */
export function shotsFor(lines: { speaker: Host; text: string }[]): ('card' | Host)[] {
  const out: ('card' | Host)[] = [];
  lines.forEach((l, i) => {
    const prev = out[i - 1], n = words(l.text);
    if (i === 0) out.push('card');
    else if (prev === 'card') out.push(n >= 12 ? other(l.speaker) : 'card');
    else out.push(n < 8 ? prev : 'card');
  });
  return out;
}

