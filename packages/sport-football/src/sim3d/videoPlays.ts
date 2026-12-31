/**
 * Video plays (test): which filmed play, if any, can show the result the engine already decided.
 *
 * The 3D sim (public/chase-cam) draws every play. The video page (public/video-plays-app) can also lay filmed players over
 * the same stadium, but there are only 16 films, so this module is the honest gate between them: it returns a film only when
 * that film can end at the engine's spot with the engine's result, and otherwise says in plain words why the play stays in 3D.
 * Nothing here changes a result. Film names are the keys of PLAYS in public/video-plays-app/clip-play.js.
 */
import type { SimPlayMessage } from './liveSim3d';

export const VIDEO_PLAYS = ['short', 'short_inc', 'deep', 'deep_td', 'deep_inc', 'int', 'int_short', 'run_short', 'run', 'run_td',
  'fumble', 'sack', 'scramble', 'fg', 'punt', 'kickoff'] as const;
export type VideoPlayKey = typeof VIDEO_PLAYS[number];

export const VIDEO_PLAY_NAMES: Record<VideoPlayKey, string> = {
  short: 'Short catch', short_inc: 'Pass broken up', deep: 'Deep catch', deep_td: 'Deep touchdown catch', deep_inc: 'Deep ball, overthrown',
  int: 'Interception, deep', int_short: 'Interception, short', run_short: 'Run, 3 yards or less', run: 'Run, 4 to 12 yards', run_td: 'Breakaway touchdown run',
  fumble: 'Fumble, lost', sack: 'Sack', scramble: 'Quarterback scramble', fg: 'Field goal or extra point', punt: 'Punt', kickoff: 'Kickoff',
};

/** What the page needs to stage the film at this play's real numbers. */
export interface VideoClip {
  key: VideoPlayKey;
  /** yards past the line where the man goes down (a touchdown: past the goal line); a kick: its distance; an interception: where it's caught */
  yards: number;
  /** yards from the line to the goal line, so nobody runs out through the back of the end zone */
  goal: number;
  td?: boolean;
  miss?: boolean;
  /** the catch is made by the sideline and the hit carries him out */
  oob?: boolean;
  /** kicks: yards past the line where it's fielded, and where the return ends */
  land?: number;
  tk?: number;
  /** kicks: nobody runs it back (touchback, fair catch) — the film stops at the catch */
  dead?: boolean;
}
export type VideoPick = { clip: VideoClip; why?: undefined } | { clip?: undefined; why: string };

const no = (why: string): VideoPick => ({ why });

export function videoFor(m: Pick<SimPlayMessage, 'res' | 'pre' | 'who'>): VideoPick {
  const r = m.res, goal = 100 - m.pre.fieldPos, y = Math.round(r.yards ?? 0);
  const scramble = r.style === 'scramble' || (r.kind === 'run' && m.who?.ball?.pos === 'QB');   // the 3D sim reads a quarterback's run the same way
  const td = (r.kind === 'run' || r.kind === 'complete') && y >= goal;
  const clip = (key: VideoPlayKey, yards: number, more: Partial<VideoClip> = {}): VideoPick => ({ clip: { key, yards, goal, ...(td ? { td } : {}), ...more } });
  if (r.kept) return no('Fumble the offense got back');
  if (r.fumble) return r.kind === 'run' && !r.fumbleRet && y >= 5 && y <= 9 ? clip('fumble', 7) : no('Other fumbles');
  switch (r.kind) {
    case 'run': {
      if (r.oob) return no('Run out of bounds');
      if (td) {
        if (scramble) return goal >= 3 && goal <= 9 ? clip('scramble', goal + 1) : no('Long or goal-line scramble');
        // ends a yard past the goal line, so he is over it when he goes down
        if (goal <= 2) return clip('run_short', goal + 1);
        if (goal <= 11) return clip('run', goal + 1);
        return goal >= 32 && goal <= 44 ? clip('run_td', goal) : no('Long run');
      }
      if (scramble) return y >= 4 && y <= 10 ? clip('scramble', y) : no('Long or goal-line scramble');
      if (y < -3) return no('Run stopped far behind the line');
      if (y <= 3) return clip('run_short', y);
      return y <= 12 ? clip('run', y) : no('Long run');
    }
    case 'complete': {
      if (r.style === 'screen') return no('Screen pass');
      if (td) {
        if (goal <= 18) return goal >= 2 ? clip('short', goal + 1) : no('Touchdown catch from the 1');
        if (goal <= 27) return clip('deep', goal + 1);
        return goal <= 42 ? clip('deep_td', goal) : no('Catch of 37 yards or more');
      }
      if (y < 3) return no('Catch for under 3 yards');
      if (y <= 19) return clip('short', y, r.oob ? { oob: true } : {});
      if (r.oob) return no('Long catch out of bounds');
      return y <= 36 ? clip('deep', y) : no('Catch of 37 yards or more');
    }
    case 'incomplete':
      if (r.style === 'screen') return no('Screen pass');
      // the overthrow lands 40 yards downfield: closer in, a pass broken up tells the same story
      return r.depth === 'deep' && !r.batted && goal >= 35 ? clip('deep_inc', 0) : clip('short_inc', 6.5);
    case 'sack':
      return y >= -2 || y < -10 ? no('Sack for under 3 or over 10 yards') : clip('sack', Math.max(4, -y));
    case 'int': {
      if (r.td) return no('Pick six');
      if (r.style === 'screen') return no('Screen pass');
      if (r.batted) return no('Pass tipped at the line and picked');
      if (r.catchAt == null || r.endAt == null) return no('Interception with a return');
      if (r.endAt - r.catchAt > 6) return no('Interception with a return');   // the film has him go down where he catches it
      const z = goal - r.endAt;
      if (z >= 6 && z <= 18) return clip('int_short', z);
      return z > 18 && z <= 34 ? clip('int', z) : no('Interception close to the line');
    }
    case 'fg': {
      const d = goal + 17;
      return d >= 18 && d <= 60 ? clip('fg', d, r.good ? {} : { miss: true }) : no('Field goal over 60 yards');
    }
    case 'punt': {
      if (r.td) return no('Kick returned for a touchdown');
      if (r.catchAt == null || r.endAt == null) return no('Punt with a short or long return');
      const land = goal - r.catchAt, ret = r.endAt - r.catchAt;
      if (land < 34 || land > 58) return no('Very short or very long punt');
      if (ret <= 0) return clip('punt', 0, { land, tk: land - 16, dead: true });
      if (ret < 4 || ret > 22) return no('Punt with a short or long return');
      const tk = goal - r.endAt;
      return clip('punt', 0, { land: Math.max(land, tk + 8), tk });
    }
    case 'kickoff': {
      if (r.td) return no('Kick returned for a touchdown');
      if (r.touchback) return clip('kickoff', 0, { land: 68, tk: 41, dead: true });
      const ret = r.ret ?? 25;
      return ret >= 17 && ret <= 34 ? clip('kickoff', 0, { land: 64, tk: 65 - ret }) : no('Unusual kickoff return');
    }
  }
}

// ---------- the test copy's switch and its repeat counter ----------

const MODE_KEY = 'bsgm.videoPlays', COUNT_KEY = 'bsgm.videoPlays.counts';

/** Video plays are on in a branch preview (gridirongm-….vercel.app) unless ?videoPlays=0, and off on the live site unless ?videoPlays=1. The choice lasts for the tab. */
export function videoPlaysOn(): boolean {
  if (typeof window === 'undefined') return false;
  const q = new URLSearchParams(window.location.search).get('videoPlays');
  try {
    if (q === '1' || q === '0') window.sessionStorage.setItem(MODE_KEY, q);
    const saved = q ?? window.sessionStorage.getItem(MODE_KEY);
    if (saved === '1' || saved === '0') return saved === '1';
  } catch { if (q) return q === '1'; }
  // BS Football's own previews only: BS College Football shares this component but not the video page
  return /^gridirongm-.*\.vercel\.app$/.test(window.location.hostname);
}

export interface VideoCounts { plays: number; films: Record<string, number>; in3d: Record<string, number>; backToBack: number; last?: string }
export const emptyCounts = (): VideoCounts => ({ plays: 0, films: {}, in3d: {}, backToBack: 0 });

export function readVideoCounts(): VideoCounts {
  try { const c = JSON.parse(window.localStorage.getItem(COUNT_KEY) || 'null'); return c && c.films && c.in3d ? c : emptyCounts(); } catch { return emptyCounts(); }
}
export function saveVideoCounts(c: VideoCounts): void { try { window.localStorage.setItem(COUNT_KEY, JSON.stringify(c)); } catch { /* storage blocked */ } }

/** One more play shown: `key` is the film, or null with the reason it was drawn in 3D. */
export function countPlay(c: VideoCounts, key: string | null, why?: string): VideoCounts {
  const n: VideoCounts = { ...c, plays: c.plays + 1, films: { ...c.films }, in3d: { ...c.in3d } };
  if (key) { n.films[key] = (n.films[key] ?? 0) + 1; if (c.last === key) n.backToBack += 1; n.last = key; }
  else { const w = why || 'Other'; n.in3d[w] = (n.in3d[w] ?? 0) + 1; n.last = undefined; }
  return n;
}
