/**
 * Live 3D sim — maps a PlayEvent to the outcome the standalone chase-cam sim
 * (public/chase-cam/index.html, driven over postMessage in embed mode) should
 * picture. The 2D field and the engines stay the source of truth: the sim only
 * animates what already happened, with the real score / down / spot.
 *
 * Works with both engines (see gameplayClips.ts for the same split):
 *  - playByPlay.ts: TDs arrive as type 'touchdown'; rush vs pass only in the text.
 *  - liveCoachEngine.ts: TDs arrive as 'run' / 'pass_complete' with isScoring.
 * down / yardsToGo / fieldPos are PRE-snap; homeScore / awayScore are POST-play.
 */
import type { PlayEvent } from '../sim/playByPlay';
import type { DefensiveLook, OffensiveSet } from '../sim/defensiveLooks';
import { portraitFileFor } from './portraits/portraitPool';
import portraitSkin from './portraits/portraitSkin.json';

export interface SimPlayResult {
  kind: 'run' | 'complete' | 'incomplete' | 'sack' | 'int' | 'fg' | 'punt' | 'kickoff';
  yards?: number;
  depth?: 'short' | 'deep';
  good?: boolean;
  /** 'scramble': the QB drops, the pocket collapses and he takes off; 'screen': the back takes a soft throw behind the line with blockers out front;
   *  'play_action' (complete / incomplete / int / sack): the QB fakes the handoff to the back, the linebackers step up on it,
   *  then he sets and throws (or is sacked) */
  style?: 'scramble' | 'screen' | 'play_action';
  /** the play ends in a lost fumble (the engine logs it as the next event): a run or a catch stripped at the tackle, or a
   *  strip-sack — the ball squirts loose and the defense falls on it */
  fumble?: boolean;
  /** with fumble: the defense ran it back (the fumble line says "Returned N yards …"); td: a scoop-and-score */
  fumbleRet?: { yards: number; td?: boolean };
  /** with fumble: the OFFENSE fell on it (told in the play's own line, "… FUMBLE! … falls on it. Offense keeps it.") — no turnover */
  kept?: boolean;
  /** kickoff: the receiving team's yard line where the return ended / a touchback / a return touchdown */
  ret?: number;
  /** extra point (kind 'fg'): worth 1, called an extra point, no change of possession */
  xp?: boolean;
  /** punt: the receiving team's yard line where the returner fields it, and where he's brought down (= catchAt on a fair catch).
   *  int: catchAt is the intercepting team's yard line where the ball is picked off, endAt where the return ends (both the
   *  engine's: returns.ts). td: the engine scored the return — the sim never scores a pick-six on its own */
  catchAt?: number;
  endAt?: number;
  touchback?: boolean;
  td?: boolean;
  /** incomplete / int: the play-by-play says the ball was batted down or tipped at the line. A lineman gets a hand on it,
   *  it pops up, and a backer leaps for it (catches it on a tipped pick). Always a short throw. */
  batted?: boolean;
  /** run / complete: the engine ended the play with the carrier out of bounds (PlayEvent.outOfBounds, outOfBounds.ts) —
   *  he turns up the sideline and steps out (run) or the man in coverage shoves him out (catch). toSimPlay sends false
   *  on every other run and catch, so the sim never runs a man out of bounds the engine (and its clock) didn't. */
  oob?: boolean;
}

/** How the offense lines up for a scrimmage snap (Tyler 11/20: "players aren't always lined up in the shotgun — sometimes there's
 *  I formation or others"). The sim's eleven bodies take these spots:
 *  - shotgun:    QB five yards deep, the back offset beside him, three receivers and a tight end (the sim's original look)
 *  - spread:     shotgun with four wide (the tight end splits out to the slot)
 *  - singleback: QB under center, one back seven yards deep, three receivers and a tight end
 *  - iform:      QB under center, a fullback (the RB2) in front of the tailback, two receivers and a tight end
 *  - heavy:      the I with a second tight end in place of the other receiver (two tight ends and a fullback) */
export type SimFormation = 'shotgun' | 'spread' | 'singleback' | 'iform' | 'heavy';
export const SIM_FORMATIONS: SimFormation[] = ['shotgun', 'spread', 'singleback', 'iform', 'heavy'];

export interface SimPlayMessage {
  type: 'bsgm:play';
  id: number;
  possession: 'home' | 'away';
  pre: { fieldPos: number; down: number; toGo: number; quarter: number; clock: number; homeScore: number; awayScore: number };
  res: SimPlayResult;
  /** scrimmage snaps: how the offense lines up (simFormation) */
  formation?: SimFormation;
  /** who has the ball / makes the sack or pick, by number + skin (see whoMadeThePlay) */
  who?: SimWho;
  /** Live Coach: the look the defense is in for this snap (the CPU's on the user's call, or the one the user called) */
  look?: DefensiveLook;
}

/** Pre-snap situation for the idle sim (no play running): it re-forms at this spot with this scorebug. */
export interface SimStateMessage {
  type: 'bsgm:state';
  possession: 'home' | 'away';
  /** 'xp': a touchdown was just scored and the try is next — the sim lines up the kick unit at the 15 */
  form?: 'xp' | 'kickoff' | 'punt' | 'fg';
  pre: { fieldPos: number; down: number; toGo: number; quarter: number; clock: number; homeScore: number; awayScore: number };
  /** Live Coach: the look the defense is showing for the snap being set up */
  look?: DefensiveLook;
  /** how the offense lines up while it waits for the snap (none: the shotgun) */
  formation?: SimFormation;
}

/** One man on the field: jersey number + skin tone (hex). */
export interface SimMan { n: number; s: string }
/** Starters by slot, depth-chart order (wr[0] = WR1 …). Missing slots fall back to the sim's defaults. */
export interface SimLineup {
  qb?: SimMan; rb?: SimMan; te?: SimMan; k?: SimMan; p?: SimMan;
  /** the I formation's fullback (the RB2: the game has no fullback position) and the heavy set's second tight end */
  fb?: SimMan; te2?: SimMan;
  wr: SimMan[]; ol: SimMan[]; dl: SimMan[]; lb: SimMan[]; cb: SimMan[]; s: SimMan[];
}
export interface SimTeam { id: string; name: string; jersey: string; num: string; pants: string; helmet: string; stripe: string; lineup?: SimLineup }

const RUSH_TD_RE = /punches it in|crosses the goal line|-yard rush|stretches across|pylon|runs it in/i;
/* The live-coach engine prefixes a user-called pass with its call ("🚀 Deep Shot — …", "🎯 Short Pass — …"), so the
   sim pictures the play that was CALLED, not one guessed from the yardage: a 16-yard deep ball used to animate as a short
   catch, and a short pass that broke for 25 animated as a bomb (Tyler 10/27). "fires deep" is the engine's own wording
   for a 20+ yard completion on an uncalled (CPU) play. */
const DEEP_CALL_RE = /deep shot/i;
const SHORT_CALL_RE = /short pass/i;
function passDepth(desc: string, y: number): 'short' | 'deep' {
  if (DEEP_CALL_RE.test(desc)) return 'deep';
  if (SHORT_CALL_RE.test(desc)) return 'short';
  return /fires deep/i.test(desc) || y >= 20 ? 'deep' : 'short';
}
const SCRAMBLE_RE = /scramble/i;
const SCREEN_RE = /screen/i;
/** liveCoachEngine.ts prefixes a called play action "🎭 Play Action — …"; playByPlay.ts writes "Play-action works perfectly. …".
 *  Either way the sim shows the fake handoff before the throw. Thrown over the backers who bit, so 16+ yards is pictured deep
 *  and a miss is a shot downfield. */
const PLAY_ACTION_RE = /play[- ]action/i;
const PA = { style: 'play_action' as const };
/** playByPlay.ts: "intended for X but it's batted down" / "Tipped at the line! X comes down with the pick!" */
const BATTED_RE = /batted|tipped at the line|knocked down at the line/i;
/** A fumble the offense recovered is told in the play's own line (the engines log a LOST fumble as its own 'fumble' event). */
const KEPT_FUMBLE_RE = /FUMBLE!|Ball is out!/;
const TWO_POINT_RE = /^2-PT|two-point/i;
const KNEEL_RE = /takes a knee|kneels|victory formation/i;
const FAKE_RE = /FAKE PUNT|ONSIDE/i;
const NON_PLAY_RE = /timeout called|turnover on downs|^⏱/i;   // engine bookkeeping that rides on the 'run' type: no snap happened

/** "12:34" -> seconds; anything unparseable -> 900. */
export function clockSeconds(timeStr: string): number {
  const m = /^(\d{1,2}):(\d{2})/.exec(timeStr ?? '');
  if (!m) return 900;
  return Math.max(0, Math.min(900, parseInt(m[1], 10) * 60 + parseInt(m[2], 10)));
}

/** Outcome the sim should animate, or null for plays it has no choreography for
 *  (kickoffs, fumbles, penalties, kneels, XPs, timeouts, quarter breaks, fakes). */
export function toSimResult(e: PlayEvent): SimPlayResult | null {
  const res = baseSimResult(e);
  // a play-action pass (or a sack off the fake) starts with the run fake; a screen is never play action
  if (res && !res.style && (res.kind === 'complete' || res.kind === 'incomplete' || res.kind === 'int' || res.kind === 'sack')
    && PLAY_ACTION_RE.test(e.description)) res.style = 'play_action';
  return res;
}

function baseSimResult(e: PlayEvent): SimPlayResult | null {
  if (FAKE_RE.test(e.description)) return null;
  const y = e.yardsGained ?? 0;
  const toGoal = 100 - e.fieldPos;
  const td = (yards: number) => Math.max(yards, toGoal);   // the sim scores when yards >= yards-to-goal
  const oob = e.outOfBounds && !e.isScoring ? { oob: true } : {};
  switch (e.type) {
    case 'run':
      if (KNEEL_RE.test(e.description) || NON_PLAY_RE.test(e.description)) return null;
      return { kind: 'run', yards: e.isScoring ? td(y) : y, ...(SCRAMBLE_RE.test(e.description) ? { style: 'scramble' as const } : {}), ...oob };
    case 'pass_complete':
      if (PLAY_ACTION_RE.test(e.description)) return { kind: 'complete', depth: y >= 16 ? 'deep' : 'short', yards: e.isScoring ? td(y) : y, ...PA, ...oob };
      return { kind: 'complete', depth: SCREEN_RE.test(e.description) ? 'short' : passDepth(e.description, y), yards: e.isScoring ? td(y) : y, ...(SCREEN_RE.test(e.description) ? { style: 'screen' as const } : {}), ...oob };
    case 'pass_incomplete':
      if (PLAY_ACTION_RE.test(e.description)) return { kind: 'incomplete', depth: 'deep', ...PA };
      if (BATTED_RE.test(e.description) && !SCREEN_RE.test(e.description)) return { kind: 'incomplete', depth: 'short', batted: true };
      return { kind: 'incomplete', depth: SCREEN_RE.test(e.description) ? 'short' : DEEP_CALL_RE.test(e.description) || (!SHORT_CALL_RE.test(e.description) && /deep|bomb|downfield|long/i.test(e.description)) ? 'deep' : 'short', ...(SCREEN_RE.test(e.description) ? { style: 'screen' as const } : {}) };
    case 'touchdown':
      return RUSH_TD_RE.test(e.description)
        ? { kind: 'run', yards: td(y) }
        : SCREEN_RE.test(e.description)
          ? { kind: 'complete', depth: 'short', yards: td(y), style: 'screen' as const }   // a screen that scores is still a screen (goal line)
          : { kind: 'complete', depth: Math.max(y, toGoal) >= 20 ? 'deep' : 'short', yards: td(y) };   // a screen that scores is still a screen (goal line)
    case 'sack':
      return { kind: 'sack', yards: y };
    case 'interception': {
      // the engine already spotted the catch and the end of the return: the sim throws the pick there and runs the return to that spot
      const yl = (n: number) => Math.max(1, Math.min(99, Math.round(n)));
      const from = e.returnFrom;
      const touchback = from != null && e.returnYards === 0 && e.returnTo !== from;   // downed in the end zone: no return to run
      const pickSix = e.isScoring && e.returnTo === 100;
      const end = {
        ...(from != null ? { catchAt: yl(from) } : {}),
        ...(e.returnTo != null ? { endAt: touchback ? yl(from!) : yl(e.returnTo) } : {}),
        ...(pickSix ? { td: true } : {}),
      };
      if (BATTED_RE.test(e.description)) return { kind: 'int', depth: 'short', batted: true, ...end };
      // a called screen that was picked: the throw to the back in the flat is jumped (Tyler: "I called a screen, but he threw a short pass and it was picked")
      if (SCREEN_RE.test(e.description)) return { kind: 'int', depth: 'short', style: 'screen', ...end };
      // deep or short from where the engine says it was caught (older events: from the words)
      const deep = from != null ? toGoal - from >= 15 : /deep|downfield|long/i.test(e.description);
      return { kind: 'int', depth: deep ? 'deep' : 'short', ...(PLAY_ACTION_RE.test(e.description) ? PA : {}), ...end };
    }
    case 'field_goal_good':
      return { kind: 'fg', good: true };
    case 'field_goal_miss':
      return { kind: 'fg', good: false };
    case 'punt': {
      // muffs have no choreography yet: the 2D field shows them
      if (/muff/i.test(e.description)) return null;
      // run all the way back: fielded where the engine says (older events: where the punt came down) and taken to the house.
      // With no picture for it the 3D sim skipped the play: the game went from the punt call straight to the next kickoff.
      if (isReturnTouchdown(e) || /touchdown/i.test(e.description)) {
        const at = e.returnFrom != null && e.returnFrom > 0 ? e.returnFrom : 100 - e.fieldPos - (e.yardsGained ?? 0);
        return { kind: 'punt', catchAt: Math.max(1, Math.min(99, Math.round(at))), endAt: 100, td: true };
      }
      // the engine's own catch spot and end of the return (returns.ts); a touchback has nothing to field
      if (e.returnFrom != null && e.returnTo != null) {
        if (e.returnFrom <= 0) return null;
        return { kind: 'punt', catchAt: e.returnFrom, endAt: Math.max(e.returnFrom, Math.min(99, e.returnTo)) };
      }
      // Live Coach: "fields at their own 5, returns to the 9" / ", fair catch". playByPlay only logs net yards.
      const f = /fields at their own (\d{1,2})/i.exec(e.description);
      const r = /returns to the (\d{1,2})/i.exec(e.description);
      const net = Math.max(1, Math.min(99, 100 - e.fieldPos - (e.yardsGained ?? 0)));
      const catchAt = f ? parseInt(f[1], 10) : net;
      const endAt = r ? parseInt(r[1], 10) : f ? catchAt : net;
      return { kind: 'punt', catchAt, endAt: Math.max(catchAt, endAt) };
    }
    case 'kickoff': {
      // onside kicks have no choreography yet: the 2D field shows them
      if (/onside/i.test(e.description)) return null;
      if (e.isScoring || /return touchdown/i.test(e.description)) return { kind: 'kickoff', td: true };
      if (/touchback/i.test(e.description)) return { kind: 'kickoff', touchback: true };
      const m = /(?:returned|fielded)\s+(?:to|at)\s+the\s+(\d{1,2})/i.exec(e.description);
      return { kind: 'kickoff', ret: m ? parseInt(m[1], 10) : 25 };
    }
    case 'extra_point':
      // an XP is a 33-yard kick from the 15; the result of a two-point try is already pictured by the play itself
      if (TWO_POINT_RE.test(e.description)) return null;
      return { kind: 'fg', xp: true, good: /GOOD/.test(e.description) && !/no good/i.test(e.description) };
    default:
      return null;
  }
}

/** A return the engine scored (returns.ts): 7 to the team that did NOT have the ball (6 when the try is its own event
 *  after it: returnPoints), already in the event's score. */
const isReturnTouchdown = (e: PlayEvent) => e.isScoring && e.returnTo === 100;

/** Points this event put on the board for the team in possession, so the sim can show the pre-snap score. */
function pointsScored(e: PlayEvent): number {
  if (isReturnTouchdown(e)) return 0;   // the other team's points: see toSimPlay
  if (e.type === 'field_goal_good') return 3;
  if (e.type === 'kickoff' || e.type === 'punt') return 0;   // older events: a return TD was credited to the other team after the event was logged
  if (e.type === 'extra_point') {
    const good = /GOOD/.test(e.description) && !/no good/i.test(e.description);
    return good ? (TWO_POINT_RE.test(e.description) ? 2 : 1) : 0;   // "Two-point conversion is GOOD!" is an extra_point event too
  }
  if (TWO_POINT_RE.test(e.description) && e.isScoring) return 2;
  if (e.type === 'touchdown' || e.isScoring) return 6;   // the XP is its own event
  return 0;
}

/** The score on the board while the try (XP / two-point) lines up: the try event's score minus whatever the try added.
 *  The engines differ on whether a touchdown event's own score already includes its 6, so the try event is the reliable anchor. */
export function scoreBeforeTry(tryEv: PlayEvent): { homeScore: number; awayScore: number } {
  const pts = pointsScored(tryEv);
  return { homeScore: tryEv.homeScore - (tryEv.possession === 'home' ? pts : 0), awayScore: tryEv.awayScore - (tryEv.possession === 'away' ? pts : 0) };
}

/** The formation the CPU's shown set is (the defense menu's read: "Two tight ends and a fullback", "Four wide in the shotgun"…). */
export function formationForSet(set: OffensiveSet): SimFormation {
  return set === 'heavy' ? 'heavy' : set === 'spread' ? 'spread' : set === 'max_protect' ? 'iform' : 'singleback';
}

/** A stable 0-1 draw for one snap, so the same play always lines up the same way (live, in a replay, in a clip). */
function snapDraw(e: PlayEvent): number {
  let h = 2166136261;
  for (const c of `${e.id}|${e.quarter}|${e.timeStr}|${e.fieldPos}|${e.down}|${e.yardsToGo}|${e.possession}`) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  return ((h >>> 0) % 10000) / 10000;
}
function pickFrom(r: number, mix: [SimFormation, number][]): SimFormation {
  const tot = mix.reduce((a, [, w]) => a + w, 0);
  let x = r * tot;
  for (const [f, w] of mix) { x -= w; if (x < 0) return f; }
  return mix[mix.length - 1][0];
}

/** How the offense lines up for this snap; undefined for kicks. The CPU's shown set (Live Coach, calling the defense) decides it;
 *  otherwise the play and the situation do, the way a real offense picks a personnel group:
 *  - a QB scramble and a screen come out of the shotgun (the choreography for both starts from it)
 *  - runs and play action lean under center (the I, singleback, heavy at the goal line and on short yardage)
 *  - passes lean to the shotgun, and to four wide on third and long */
export function simFormation(e: PlayEvent, res: SimPlayResult): SimFormation | undefined {
  const scrimmage = res.kind === 'run' || res.kind === 'complete' || res.kind === 'incomplete' || res.kind === 'int' || res.kind === 'sack';
  if (!scrimmage) return undefined;
  if (res.style === 'scramble' || res.style === 'screen') return 'shotgun';
  if (e.offSet) return formationForSet(e.offSet);
  const r = snapDraw(e);
  const shortYardage = e.yardsToGo <= 2 || e.fieldPos >= 95;
  const passingDown = e.down >= 3 && e.yardsToGo >= 7;
  if (res.kind === 'run') {
    return pickFrom(r, shortYardage
      ? [['heavy', 40], ['iform', 35], ['singleback', 15], ['shotgun', 10]]
      : [['iform', 30], ['singleback', 30], ['shotgun', 30], ['heavy', 10]]);
  }
  if (res.style === 'play_action') return pickFrom(r, [['iform', 40], ['singleback', 35], ['shotgun', 25]]);
  if (passingDown) return pickFrom(r, [['shotgun', 55], ['spread', 45]]);
  if (res.depth === 'deep') return pickFrom(r, [['shotgun', 40], ['singleback', 30], ['iform', 15], ['spread', 15]]);
  return pickFrom(r, [['shotgun', 45], ['singleback', 25], ['spread', 20], ['iform', 10]]);
}

export function toSimPlay(
  e: PlayEvent,
  rosters?: { home: SimNamedPlayer[]; away: SimNamedPlayer[]; photoSkins?: Record<string, string> },
  next?: PlayEvent | null,
): SimPlayMessage | null {
  const res = toSimResult(e);
  if (!res) return null;
  // Out of bounds is the engine's call (it stopped the clock for it): every other run and catch ends in bounds. Left
  // unset, the sim used to run some long runs and sideline catches out of bounds on its own while the clock kept going.
  if ((res.kind === 'run' || res.kind === 'complete') && !res.oob) res.oob = false;
  // The engine logs a lost fumble as its own event right after the run / sack / catch ("Fumble! X loses the ball — recovered
  // by Y"): picture both as one play — it ends with the strip and the defense on the ball.
  const fumbleNext = !!next && next.type === 'fumble' && (res.kind === 'run' || res.kind === 'sack' || res.kind === 'complete') && !e.isScoring;
  if (fumbleNext) {
    res.fumble = true;
    const ret = /Returned (\d+) yards?/i.exec(next!.description);
    const td = /SCOOP AND SCORE|for a TOUCHDOWN/i.test(next!.description) || !!next!.isScoring;
    if (ret || td) res.fumbleRet = { yards: ret ? parseInt(ret[1], 10) : 0, ...(td ? { td: true } : {}) };   // Tyler: a scoop-and-score was shown as a man falling on it
  }
  // …or the ball came out and the offense fell on it: same picture, but the offense recovers and keeps the ball.
  const keptAt = !fumbleNext && !e.isScoring && (res.kind === 'run' || res.kind === 'sack' || res.kind === 'complete') ? e.description.search(KEPT_FUMBLE_RE) : -1;
  if (keptAt >= 0) { res.fumble = true; res.kept = true; }
  const offense = rosters ? (e.possession === 'home' ? rosters.home : rosters.away) : [];
  const keptRec = keptAt >= 0 ? namesIn(e.description.slice(keptAt), offense).pop()?.p : undefined;
  const pts = pointsScored(e);
  const retPts = isReturnTouchdown(e) ? (e.returnPoints ?? 7) : 0;
  // A scrimmage touchdown followed by its try: anchor on the try (the precomputed engine logs the TD before adding its 6, so
  // "event score - 6" showed the offense 6 short through the TD and the XP line-up)
  const anchor = pts === 6 && next?.type === 'extra_point' && next.possession === e.possession ? scoreBeforeTry(next) : null;
  const preHome = anchor ? anchor.homeScore - (e.possession === 'home' ? 6 : 0) : e.homeScore - (e.possession === 'home' ? pts : retPts);
  const preAway = anchor ? anchor.awayScore - (e.possession === 'away' ? 6 : 0) : e.awayScore - (e.possession === 'away' ? pts : retPts);
  const formation = simFormation(e, res);
  return {
    type: 'bsgm:play',
    id: e.id,
    possession: e.possession,
    ...(formation ? { formation } : {}),
    pre: {
      fieldPos: e.type === 'extra_point' ? 85 : e.type === 'kickoff' ? 35 : e.fieldPos,   // kickoffs are from the kicking team's 35
      down: e.down,
      toGo: e.yardsToGo,
      quarter: e.quarter,
      clock: clockSeconds(e.timeStr),
      homeScore: preHome,
      awayScore: preAway,
    },
    res,
    ...(e.defLook ?? e.userDefCall ? { look: e.defLook ?? e.userDefCall } : {}),
    ...(rosters ? { who: withKeptRecoverer(withRecoverer(whoMadeThePlay(keptAt >= 0 ? { ...e, description: e.description.slice(0, keptAt) } : e,
      offense, e.possession === 'home' ? rosters.away : rosters.home, rosters.photoSkins),
      fumbleNext ? next : null, e.possession === 'home' ? rosters.away : rosters.home, rosters.photoSkins, res.kind), keptRec, rosters.photoSkins) } : {}),
  };
}

function luminance(hex: string): number {
  const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

const SKIN = portraitSkin as Record<string, string>;
const SKIN_TONES = Object.values(SKIN);

/** FNV-1a: small, stable string hash. */
function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export interface SimPlayerLike { id: string; position: string; jerseyNumber?: number; photoUrl?: string; portraitSeedOverride?: string }

/** Skin tone for the 3D player: measured from the same generated headshot the
 *  rest of the game shows for him (scripts: portraitSkin.json, cheeks + nose
 *  bridge, beard/shadow/highlights dropped). Players with an imported photo get
 *  a stable tone drawn from the pool's real distribution. */
export function skinToneFor(p: SimPlayerLike, photoSkins?: Record<string, string>): string {
  const seed = p.portraitSeedOverride ?? p.id;
  if (p.photoUrl && photoSkins?.[p.photoUrl]) return photoSkins[p.photoUrl];
  if (!p.photoUrl) {
    const file = portraitFileFor(seed, p.position);
    if (file && SKIN[file]) return SKIN[file];
  }
  return SKIN_TONES.length ? SKIN_TONES[hash(seed) % SKIN_TONES.length] : '#b07a55';
}

/** A real headshot worth measuring (not the blank-face placeholder some imports carry). */
export function isRealPhoto(url: string | undefined): url is string {
  return !!url && /^https?:\/\//.test(url) && !/blank-face/i.test(url);
}

/** Skin tone read from a real headshot in the browser: cheeks + nose bridge of
 *  a centred, cut-out portrait (ESPN / NFL style); transparent, non-skin, shadow
 *  and highlight pixels dropped, median of the rest. Null when the image can't
 *  be read (no CORS, load error) — the caller keeps the fallback tone. */
export function sampleSkinFromPhoto(url: string): Promise<string | null> {
  if (typeof document === 'undefined') return Promise.resolve(null);
  return new Promise(resolve => {
    const im = new Image();
    im.crossOrigin = 'anonymous';
    im.onerror = () => resolve(null);
    im.onload = () => {
      try {
        const W = im.naturalWidth, H = im.naturalHeight;
        const c = document.createElement('canvas'); c.width = W; c.height = H;
        const g = c.getContext('2d'); if (!g) return resolve(null);
        g.drawImage(im, 0, 0);
        const d = g.getImageData(0, 0, W, H).data;
        const px: [number, number, number][] = [];
        for (const [x0, y0, x1, y1] of [[.33, .40, .42, .47], [.58, .40, .67, .47], [.46, .36, .54, .43]]) {
          for (let y = Math.floor(y0 * H); y < Math.floor(y1 * H); y++) for (let x = Math.floor(x0 * W); x < Math.floor(x1 * W); x++) {
            const i = (y * W + x) * 4; if (d[i + 3] < 200) continue; px.push([d[i], d[i + 1], d[i + 2]]);
          }
        }
        const lum = (p: [number, number, number]) => .3 * p[0] + .59 * p[1] + .11 * p[2];
        let sel = px.filter(p => p[0] >= p[1] - 4 && p[1] >= p[2] - 8 && lum(p) > 25 && lum(p) < 245);
        if (sel.length < 50) sel = px;
        if (sel.length < 20) return resolve(null);
        const ls = sel.map(lum).sort((a, b) => a - b);
        const lo = ls[Math.floor(ls.length * .05)], hi = ls[Math.floor(ls.length * .55)];   // studio key light lifts cheeks: the lower half reads truer, most of all on dark skin
        sel = sel.filter(p => lum(p) >= lo && lum(p) <= hi);
        const med = (k: 0 | 1 | 2) => { const v = sel.map(p => p[k]).sort((a, b) => a - b); return v[v.length >> 1]; };
        resolve('#' + ([0, 1, 2] as const).map(k => Math.round(med(k)).toString(16).padStart(2, '0')).join(''));
      } catch { resolve(null); }   // tainted canvas: the host doesn't allow CORS
    };
    im.src = url;
  });
}

/** Starters for the sim from a roster already in depth-chart order. */
export function toSimLineup(players: SimPlayerLike[], photoSkins?: Record<string, string>): SimLineup {
  const used = new Set<number>();
  const man = (p: SimPlayerLike | undefined): SimMan | undefined => {
    if (!p) return undefined;
    let n = Number(p.jerseyNumber ?? -1);
    if (!Number.isInteger(n)) n = -1;
    if (n < 0 || n > 99 || used.has(n)) n = -1;          // no number (or a duplicate): the sim keeps its default for that slot
    if (n >= 0) used.add(n);
    return n >= 0 ? { n, s: skinToneFor(p, photoSkins) } : undefined;
  };
  const at = (pos: string, k: number) => players.filter(p => p.position === pos).slice(0, k).map(man).filter((m): m is SimMan => !!m);
  const one = (pos: string) => man(players.find(p => p.position === pos));
  const second = (pos: string) => man(players.filter(p => p.position === pos)[1]);
  // starters first, so a backup never takes a starter's number; then the RB2 (fullback) and TE2 for the I and heavy sets
  const L: SimLineup = { qb: one('QB'), rb: one('RB'), te: one('TE'), k: one('K'), p: one('P'),
    wr: at('WR', 3), ol: at('OL', 5), dl: at('DL', 4), lb: at('LB', 3), cb: at('CB', 2), s: at('S', 2) };
  const fb = second('RB'), te2 = second('TE');
  return { ...L, ...(fb ? { fb } : {}), ...(te2 ? { te2 } : {}) };
}

/** Uniform palette for the sim from a team's two colours. Home wears its primary;
 *  away wears white with its primary as the number / helmet colour (NFL convention). */
export function toSimTeam(
  t: { abbreviation: string; name: string; primaryColor: string; secondaryColor: string },
  side: 'home' | 'away',
  players?: SimPlayerLike[],
  photoSkins?: Record<string, string>,
): SimTeam {
  const kit = simKit(t, side);
  return players && players.length ? { ...kit, lineup: toSimLineup(players, photoSkins) } : kit;
}

/** Real NFL clubs whose pants aren't just white / the default, worn home and away. Keyed by abbreviation + nickname so the
 *  fictional default-league clubs that share an abbreviation (the 'SF Fog') keep their own kit. */
const TEAM_PANTS: Record<string, string> = {
  'SF|49ers': '#b3995d',     // gold
  'DAL|Cowboys': '#8a97a4',  // metallic silver-blue
  'PIT|Steelers': '#ffb612', // gold
  'NO|Saints': '#d3bc8d',    // old gold
};

function simKit(
  t: { abbreviation: string; name: string; primaryColor: string; secondaryColor: string },
  side: 'home' | 'away',
): SimTeam {
  const p = t.primaryColor, s = t.secondaryColor;
  const light = luminance(p) > 0.6;
  const pants = TEAM_PANTS[`${t.abbreviation}|${t.name}`];
  if (side === 'home') {
    return { id: t.abbreviation, name: t.name, jersey: p, num: light ? '#1a1a1a' : '#ffffff', pants: pants ?? (light ? s : '#e6e8ec'), helmet: p, stripe: s };
  }
  return { id: t.abbreviation, name: t.name, jersey: '#f4f1ea', num: light ? s : p, pants: pants ?? '#f4f1ea', helmet: light ? s : p, stripe: light ? p : s };
}

/** The man who has the ball on the play (runner / target) and, for a sack or a
 *  pick, the defender who makes it — found by name in the play-by-play line
 *  ("J. Hurts completes to D. Smith for 11 yards."), so the 3D player making
 *  the play wears his number and skin. */
export interface SimWho { ball?: SimMan & { pos: string }; def?: SimMan & { pos: string };
  /** who falls on a fumble other than on a run: the defender on a strip-sack / catch fumble (def stays the sacker), or the
   *  offensive player on a fumble the offense keeps */
  rec?: SimMan & { pos: string } }
export interface SimNamedPlayer extends SimPlayerLike { firstName: string; lastName: string }

function namesIn(desc: string, roster: SimNamedPlayer[]): { p: SimNamedPlayer; at: number }[] {
  const out: { p: SimNamedPlayer; at: number }[] = [];
  for (const p of roster) {
    if (!p.firstName || !p.lastName) continue;
    const tag = `${p.firstName[0]}. ${p.lastName}`;
    const at = desc.indexOf(tag);
    if (at < 0) continue;
    const next = desc[at + tag.length];
    if (next && /[A-Za-z]/.test(next)) continue;            // "J. Smith" inside "J. Smithson"
    if (!out.some(o => o.at === at)) out.push({ p, at });   // two men with the same initial + name: depth chart order wins
  }
  return out.sort((a, b) => a.at - b.at);
}

export function whoMadeThePlay(
  e: PlayEvent, offense: SimNamedPlayer[], defense: SimNamedPlayer[], photoSkins?: Record<string, string>,
): SimWho | undefined {
  const man = (p: SimNamedPlayer) => {
    const n = Number(p.jerseyNumber);
    return Number.isInteger(n) && n >= 0 && n <= 99 ? { n, s: skinToneFor(p, photoSkins), pos: p.position } : undefined;
  };
  const who: SimWho = {};
  if (e.type === 'sack' || e.type === 'interception') {
    const d = namesIn(e.description, defense)[0]; if (d) who.def = man(d.p);
  }
  if (e.type !== 'sack' && e.type !== 'interception') {
    // the tackler / the man who broke up the pass is named in the line too: cut that part, or a defender who shares a
    // name with someone on the offense would be taken for the man with the ball
    const o = namesIn(e.defNote ? e.description.replace(e.defNote, '') : e.description, offense);
    // the passer is named first on a throw; the man with the ball is the last non-QB named (or the QB himself on a keeper)
    const ball = [...o].reverse().find(x => x.p.position !== 'QB') ?? (o.length === 1 ? o[0] : undefined);
    if (ball) who.ball = man(ball.p);
  }
  return who.ball || who.def ? who : undefined;
}

/** The offensive player who fell on his own team's fumble goes in who.rec. */
function withKeptRecoverer(who: SimWho | undefined, rec: SimNamedPlayer | undefined, photoSkins?: Record<string, string>): SimWho | undefined {
  const n = Number(rec?.jerseyNumber);
  if (!rec || !Number.isInteger(n)) return who;
  return { ...(who ?? {}), rec: { n, s: skinToneFor(rec, photoSkins), pos: rec.position } };
}

/** The defender who falls on a fumble (named last in the fumble line — a strip-sack names the sacker first): on a run he
 *  goes in who.def; on a strip-sack or a fumble after the catch in who.rec (who.def stays the sacker). */
function withRecoverer(who: SimWho | undefined, fumble: PlayEvent | null | undefined, defense: SimNamedPlayer[], photoSkins?: Record<string, string>, kind?: SimPlayResult['kind']): SimWho | undefined {
  if (!fumble) return who;
  const named = namesIn(fumble.description, defense);
  const rec = (kind === 'run' ? named[0] : named[named.length - 1])?.p;
  const n = Number(rec?.jerseyNumber);
  if (!rec || !Number.isInteger(n)) return who;
  const man = { n, s: skinToneFor(rec, photoSkins), pos: rec.position };
  return kind === 'run' ? { ...(who ?? {}), def: man } : { ...(who ?? {}), rec: man };
}
