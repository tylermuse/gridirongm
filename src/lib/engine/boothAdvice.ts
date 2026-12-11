/**
 * Ask the Booth: Marcus Cole and Tony Blaze advise the user's call during Live Coach.
 *
 * Each host recommends one of the buttons the menu is already showing, with one line in his voice:
 *   Marcus 🤓 reads the situation like an analyst: down and distance, the clock, the score, and what the defense
 *          (or the offense's set) is showing, scored with the same LOOK_TABLE the engine resolves plays with.
 *   Tony 🔥  starts from the same read but leans aggressive: the deep shot, the fourth-down try, the blitz.
 * They often disagree, which is the point. They sometimes agree, and say so.
 *
 * Pure and template-driven: no LLM call, no randomness except the `seed` that picks a line, so the advice is instant,
 * free, and stable for one snap. Nothing here changes how a play resolves.
 */

import {
  LOOK_INFO, LOOK_TABLE, SET_GIVEN_PLAY, SET_INFO, DEFENSIVE_LOOKS,
  type CpuPlay, type DefensiveLook, type LookModifier, type LookPlay, type OffensiveSet,
} from './defensiveLooks';
import type { PlayCallType } from '@bs/sport-football/sim/playCall';

export type BoothHost = 'marcus' | 'tony';

export const BOOTH_HOSTS: Record<BoothHost, { name: string; avatar: string }> = {
  marcus: { name: 'Marcus', avatar: '🤓' },
  tony: { name: 'Tony', avatar: '🔥' },
};

/** The game from the user's sideline. */
export interface BoothSituation {
  quarter: number;
  timeSecs: number;
  down: number;
  yardsToGo: number;
  /** Yards from the OFFENSE's own end zone (the user's on offense, the CPU's on defense) */
  fieldPos: number;
  /** User score minus opponent score */
  userLead: number;
  /** The user's timeouts left this half */
  timeoutsLeft: number;
}

export type BoothMode =
  | { kind: 'offense'; look?: DefensiveLook | null; isFourthDown: boolean; fgInRange: boolean; fgYards: number; canKneel: boolean }
  | { kind: 'two_point'; look?: DefensiveLook | null }
  | { kind: 'xp' }
  | { kind: 'kickoff' }
  | { kind: 'defense'; offSet: OffensiveSet };

export type BoothCall = PlayCallType | DefensiveLook;

export interface BoothTake {
  host: BoothHost;
  call: BoothCall;
  /** Short name of the call for the button ("Deep Shot", "Go for it: Run", "Blitz") */
  label: string;
  line: string;
}

export interface BoothAdvice {
  marcus: BoothTake;
  tony: BoothTake;
  agree: boolean;
}

// ── Labels ──

export const PLAY_LABEL: Record<LookPlay, string> = {
  run: 'Run', pass_short: 'Short Pass', pass_deep: 'Deep Shot', qb_run: 'QB Scramble', screen: 'Screen', play_action: 'Play Action',
};
const CALL_LABEL: Partial<Record<PlayCallType, string>> = {
  ...PLAY_LABEL,
  punt: 'Punt', field_goal: 'Field Goal', kneel: 'Kneel', extra_point: 'Extra Point', two_point: 'Go for 2',
  onside_kick: 'Onside Kick', regular_kick: 'Regular Kickoff',
};
export function boothCallLabel(call: BoothCall): string {
  if ((DEFENSIVE_LOOKS as string[]).includes(call)) return LOOK_INFO[call as DefensiveLook].label;
  return CALL_LABEL[call as PlayCallType] ?? call;
}

// ── Reading the situation ──

const isLateHalf = (s: BoothSituation, secs: number) => (s.quarter === 2 || s.quarter >= 4) && s.timeSecs <= secs;
const isFourthQ = (s: BoothSituation) => s.quarter >= 4;
/** Trailing in the last two minutes of the game: every second matters. */
const twoMinuteDrill = (s: BoothSituation) => isFourthQ(s) && s.timeSecs <= 120 && s.userLead < 0;
/** Ahead late: bleed the clock. */
const protectingLead = (s: BoothSituation) => isFourthQ(s) && s.timeSecs <= 300 && s.userLead > 0;

/** One number for how good a look makes a play for the offense (yards-ish). */
export function lookValue(mod: LookModifier, play: LookPlay): number {
  const passy = play !== 'run' && play !== 'qb_run';
  return mod.yards + (passy ? mod.comp * 30 : 0) - (mod.sackMult - 1) * 3 - (mod.intMult - 1) * 5 + (mod.bigPlayMult - 1) * 2;
}

/** What down, distance, field and clock say about each play, before any look. */
function situationScore(s: BoothSituation, play: LookPlay): number {
  const ytg = s.yardsToGo;
  const late3rd = s.down >= 3;
  let v = 0;
  if (ytg <= 2) v += { run: 3, qb_run: 2, play_action: 1, pass_short: 0.5, screen: -1, pass_deep: -2 }[play];
  else if (ytg <= 6) v += { run: late3rd ? -0.5 : 1, qb_run: 0, play_action: 1, pass_short: 2, screen: 1, pass_deep: -0.5 }[play];
  else if (late3rd) v += { run: -3, qb_run: -1, play_action: -0.5, pass_short: ytg <= 9 ? 2 : 0.5, screen: ytg >= 12 ? 1 : 0, pass_deep: ytg >= 10 ? 2 : 0.5 }[play];
  else v += { run: 0, qb_run: -0.5, play_action: 1, pass_short: 1.5, screen: 0.5, pass_deep: 0.5 }[play];
  if (s.down === 1) v += { run: 1, play_action: 1.5, pass_short: 0, screen: 0, qb_run: -0.5, pass_deep: 0.3 }[play];

  if (twoMinuteDrill(s)) {
    v += { run: s.timeoutsLeft >= 2 ? -1.5 : -3, qb_run: -2, screen: -1, play_action: -1, pass_short: 2, pass_deep: (s.userLead < -8 || s.timeSecs <= 40) && s.fieldPos < 80 ? 2 : 0.5 }[play];
  } else if (protectingLead(s)) {
    v += { run: 3, qb_run: 1, screen: 0, play_action: -0.5, pass_short: -0.5, pass_deep: -2.5 }[play];
  }

  if (s.fieldPos >= 90) v += { pass_deep: -3, play_action: 1, qb_run: 1, run: 0.5, screen: -1, pass_short: 0 }[play];
  else if (s.fieldPos >= 80) v += play === 'pass_deep' ? -1 : 0;
  if (s.fieldPos <= 10) v += { pass_deep: -1, play_action: -1.5, run: 1, qb_run: -0.5, screen: 0, pass_short: 0.5 }[play];
  return v;
}

const TONY_LEAN: Record<LookPlay, number> = { pass_deep: 3.5, qb_run: 1.5, play_action: 1.5, run: 0.5, pass_short: -1, screen: -1.5 };

function pickPlay(s: BoothSituation, look: DefensiveLook | null | undefined, host: BoothHost): { play: LookPlay; lookEdge: -1 | 0 | 1 } {
  const plays: LookPlay[] = ['run', 'pass_short', 'pass_deep', 'qb_run', 'screen', 'play_action'];
  let best: LookPlay = 'pass_short';
  let bestV = -Infinity;
  for (const p of plays) {
    const lv = look ? lookValue(LOOK_TABLE[p][look], p) : 0;
    const v = host === 'marcus'
      ? situationScore(s, p) + lv
      : situationScore(s, p) * 0.6 + lv * 0.4 + TONY_LEAN[p];
    if (v > bestV) { bestV = v; best = p; }
  }
  return { play: best, lookEdge: look ? LOOK_TABLE[best][look].edge : 0 };
}

// ── Lines ──

/** Pick a line by seed so one snap always shows the same words. */
function pick<T>(list: T[], seed: number, salt: number): T {
  const i = Math.abs(Math.imul(seed + salt * 7919, 2654435761) | 0) % list.length;
  return list[i];
}

const PLAY_WHY_MARCUS: Record<LookPlay, string[]> = {
  run: ['Hand it off and stay on schedule.', 'Run it. Keep the down and distance manageable.', 'The run is the efficient call here.'],
  pass_short: ['Take the easy completion and move the chains.', 'Short pass. High percentage, low risk.', 'Get the ball out quick and let him run after the catch.'],
  pass_deep: ['The numbers say take the shot here.', 'This is the down to push it downfield.', 'Expected value favors the deep ball right now.'],
  qb_run: ['Let the quarterback pick up what the defense gives him.', 'A designed QB run steals yards here.', 'Use the quarterback\'s legs.'],
  screen: ['Screen. Let them rush and throw it over their heads.', 'Slow it down with a screen.', 'The screen is the percentage play.'],
  play_action: ['Sell the run, then throw behind it.', 'Play action. Make the linebackers bite.', 'Use the fake. They have to respect the run.'],
};
const PLAY_WHY_TONY: Record<LookPlay, string[]> = {
  run: ['POUND THE ROCK! Line up and punch them in the mouth!', 'Run the ball and make them tackle you all day!', 'Give it to your horse and get out of the way!'],
  pass_short: ['Fine, dink it, but make it SNAPPY!', 'Quick throw, YAC, let your playmaker eat!', 'Get it out and let the receiver go to WORK!'],
  pass_deep: ['THROW IT DEEP! You don\'t win games playing scared!', 'Let it FLY! Go win the game!', 'Take the SHOT! This is what you pay receivers for!'],
  qb_run: ['Put the game in your quarterback\'s HANDS and FEET!', 'Let your QB go make a PLAY!', 'QB keeper! Make somebody miss!'],
  screen: ['Screen it and watch the big boys rumble downfield!', 'Let them pin their ears back, then SCREEN!', 'Screen! Get your guys out in space!'],
  play_action: ['Fake it, take it! They\'re biting on EVERYTHING!', 'Play action and go for the JUGULAR!', 'Sell the run and go OVER the top!'],
};

/** Why the look matters, in Marcus's words. */
function lookReason(look: DefensiveLook, play: LookPlay, edge: -1 | 0 | 1): string | null {
  const name = LOOK_INFO[look].label;
  if (edge > 0) {
    const why: Partial<Record<DefensiveLook, string>> = {
      blitz: 'they\'re bringing extra rushers, so get rid of it fast',
      stacked_box: 'eight in the box leaves one safety deep',
      two_high: 'two safeties deep means a light box',
      man_press: 'the corners have their backs to the quarterback',
      soft_zone: 'they\'re giving up the short stuff',
    };
    return `${name}: ${why[look]}.`;
  }
  if (edge < 0) return `Yes, the ${name} is built for the ${PLAY_LABEL[play].toLowerCase()}, but the situation calls for it anyway.`;
  return null;
}

function fmtClock(secs: number): string {
  return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
}

function offenseContext(s: BoothSituation): string | null {
  if (twoMinuteDrill(s)) return `Down ${-s.userLead}, ${fmtClock(s.timeSecs)} left, ${s.timeoutsLeft} timeout${s.timeoutsLeft === 1 ? '' : 's'}.`;
  if (protectingLead(s)) return `Up ${s.userLead} with ${fmtClock(s.timeSecs)} to go, the clock is on your side.`;
  if (s.fieldPos >= 90) return 'Inside the ten, the field is tight.';
  if (s.down >= 3 && s.yardsToGo >= 7) return `${s.down === 3 ? 'Third' : 'Fourth'} and ${s.yardsToGo}.`;
  if (s.yardsToGo <= 2 && s.down >= 2) return `${s.down === 2 ? 'Second' : s.down === 3 ? 'Third' : 'Fourth'} and short.`;
  return null;
}

function marcusPlayLine(s: BoothSituation, look: DefensiveLook | null | undefined, play: LookPlay, edge: -1 | 0 | 1, seed: number): string {
  const parts = [offenseContext(s), look ? lookReason(look, play, edge) : null, pick(PLAY_WHY_MARCUS[play], seed, 1)];
  return parts.filter(Boolean).join(' ');
}

function tonyPlayLine(s: BoothSituation, play: LookPlay, seed: number): string {
  const opener = twoMinuteDrill(s) ? 'Clock\'s ticking, coach!' : protectingLead(s) ? 'Close this thing OUT!' : s.fieldPos >= 90 ? 'We\'re knocking on the door!' : null;
  return [opener, pick(PLAY_WHY_TONY[play], seed, 2)].filter(Boolean).join(' ');
}

// ── Decisions ──

function fourthDownChoice(s: BoothSituation, m: Extract<BoothMode, { kind: 'offense' }>, host: BoothHost): 'go' | 'field_goal' | 'punt' {
  const fp = s.fieldPos;
  const ytg = s.yardsToGo;
  const lateTrail = isFourthQ(s) && s.timeSecs <= 240 && s.userLead < 0;
  if (host === 'marcus') {
    if (lateTrail) return m.fgInRange && s.userLead >= -3 && m.fgYards <= 52 ? 'field_goal' : 'go';
    if (protectingLead(s)) return m.fgInRange && m.fgYards <= 50 ? 'field_goal' : ytg <= 1 && fp >= 50 ? 'go' : 'punt';
    if (ytg <= 1 && fp >= 30) return 'go';
    if (ytg <= 2 && fp >= 50) return 'go';
    if (m.fgInRange && m.fgYards <= 48) return 'field_goal';
    if (ytg <= 4 && fp >= 55) return 'go';
    return m.fgInRange && m.fgYards <= 53 ? 'field_goal' : 'punt';
  }
  // Tony
  if (lateTrail || (s.quarter >= 3 && s.userLead < 0 && fp >= 45 && ytg <= 5)) return 'go';
  if (ytg <= 4 && fp >= 35) return 'go';
  if (ytg <= 8 && fp >= 55 && !(m.fgInRange && m.fgYards <= 40)) return 'go';
  if (m.fgInRange && m.fgYards <= 52) return 'field_goal';
  return 'punt';
}

function shouldKneel(s: BoothSituation): boolean {
  // Ahead in the 4th and the kneels can run out the clock (about 40s a snap with the opponent out of timeouts).
  return isFourthQ(s) && s.userLead > 0 && s.timeSecs <= (5 - s.down) * 40;
}

function offenseTake(s: BoothSituation, m: Extract<BoothMode, { kind: 'offense' }>, host: BoothHost, seed: number): BoothTake {
  if (m.canKneel && shouldKneel(s)) {
    return host === 'marcus'
      ? { host, call: 'kneel', label: 'Kneel', line: 'Victory formation. There\'s no play that beats taking a knee here.' }
      : { host, call: 'kneel', label: 'Kneel', line: 'TAKE A KNEE! Shake hands, we\'re going HOME!' };
  }
  // Last snap of a half with a kick in range: kick it (any down).
  if (!m.isFourthDown && m.fgInRange && isLateHalf(s, 8) && (s.quarter === 2 || (s.userLead <= 0 && s.userLead >= -3))) {
    return host === 'marcus'
      ? { host, call: 'field_goal', label: `Field Goal (${m.fgYards} yds)`, line: `${s.timeSecs} seconds left. Take the ${m.fgYards}-yarder, you won't get another snap.` }
      : { host, call: 'field_goal', label: `Field Goal (${m.fgYards} yds)`, line: 'Send out the kicker! Ice in his veins, let\'s GO!' };
  }
  if (m.isFourthDown) {
    const choice = fourthDownChoice(s, m, host);
    if (choice === 'field_goal') {
      const line = host === 'marcus'
        ? pick([`Take the points. ${m.fgYards} yards is a makeable kick.`, `Fourth and ${s.yardsToGo} is too long to gamble. Kick it.`], seed, 3)
        : pick(['Fine, KICK IT! But I\'m not happy about it!', 'Points are points! Get the leg out there!'], seed, 4);
      return { host, call: 'field_goal', label: `Field Goal (${m.fgYards} yds)`, line };
    }
    if (choice === 'punt') {
      const line = host === 'marcus'
        ? pick(['Punt. Flip the field and trust the defense.', `Fourth and ${s.yardsToGo} at your own ${s.fieldPos <= 50 ? s.fieldPos : 100 - s.fieldPos}? The math says punt.`], seed, 5)
        : pick(['Even I can\'t go for it here. Punt it and pin them deep!', 'Ugh. PUNT. And somebody go make a tackle!'], seed, 6);
      return { host, call: 'punt', label: 'Punt', line };
    }
    const { play, lookEdge } = pickPlay({ ...s, down: 3 }, m.look, host);
    const goWhy = host === 'marcus'
      ? (isFourthQ(s) && s.userLead < 0 ? 'You have to go for it, a punt ends the game.' : `Fourth and ${s.yardsToGo}: the expected points say go for it.`)
      : pick(['GO FOR IT! Fortune favors the bold!', 'You did NOT come here to punt! Go for it!'], seed, 7);
    const how = host === 'marcus'
      ? (m.look ? lookReason(m.look, play, lookEdge) : null) ?? `Call the ${PLAY_LABEL[play].toLowerCase()}.`
      : pick(PLAY_WHY_TONY[play], seed, 8);
    return { host, call: play, label: `Go for it: ${PLAY_LABEL[play]}`, line: `${goWhy} ${how}` };
  }
  const { play, lookEdge } = pickPlay(s, m.look, host);
  return {
    host, call: play, label: PLAY_LABEL[play],
    line: host === 'marcus' ? marcusPlayLine(s, m.look, play, lookEdge, seed) : tonyPlayLine(s, play, seed),
  };
}

/** The classic two-point chart (the lead before the try), used late. */
const GO_FOR_TWO_LEADS = [-10, -9, -5, -2, 1, 5, 12];

function xpTake(s: BoothSituation, host: BoothHost, seed: number): BoothTake {
  const lead = s.userLead;
  if (host === 'marcus') {
    const late = s.quarter >= 4 || (s.quarter === 3 && s.timeSecs <= 300);
    if (late && GO_FOR_TWO_LEADS.includes(lead)) {
      const after = lead + 2;
      const why = after === 0 ? 'Two ties it.' : `Two makes it ${after > 0 ? `a ${after}-point lead` : `a ${-after}-point game`}.`;
      return { host, call: 'two_point', label: 'Go for 2', line: `The chart says go for two here. ${why}` };
    }
    return { host, call: 'extra_point', label: 'Extra Point', line: pick(['Kick the extra point. Nothing on the board says gamble.', 'Take the point. The chart says kick here.'], seed, 9) };
  }
  if ((s.quarter >= 3 && lead < 0) || (s.quarter >= 4 && GO_FOR_TWO_LEADS.includes(lead))) {
    return { host, call: 'two_point', label: 'Go for 2', line: pick(['GO FOR TWO! Put your foot on their THROAT!', 'Two! Who wants to play for a tie? Not me!'], seed, 10) };
  }
  return { host, call: 'extra_point', label: 'Extra Point', line: 'Kick it. Even I know when to take the free point.' };
}

function kickoffTake(s: BoothSituation, host: BoothHost): BoothTake {
  const trail = -s.userLead;
  if (host === 'marcus') {
    const onside = isFourthQ(s) && trail > 0 && trail <= 16 && (s.timeSecs <= 120 || (s.timeSecs <= 180 && s.timeoutsLeft === 0));
    return onside
      ? { host, call: 'onside_kick', label: 'Onside Kick', line: `Down ${trail} with ${fmtClock(s.timeSecs)} left. You may not get the ball back otherwise. Onside.` }
      : { host, call: 'regular_kick', label: 'Regular Kickoff', line: trail > 0 ? 'Kick it deep. You have the time and timeouts to get a stop.' : 'Kick it deep. Onside kicks get recovered about 15% of the time.' };
  }
  const onside = isFourthQ(s) && trail > 0 && s.timeSecs <= 360;
  return onside
    ? { host, call: 'onside_kick', label: 'Onside Kick', line: 'ONSIDE! Steal a possession, go get the ball BACK!' }
    : { host, call: 'regular_kick', label: 'Regular Kickoff', line: 'Boom it out of the end zone and let the defense eat!' };
}

// ── Defense ──

/** How likely the CPU is to run each play here, before reading the set. */
function cpuPrior(s: BoothSituation): Record<CpuPlay, number> {
  const cpuLead = -s.userLead;
  let p: Record<CpuPlay, number> = { run: 0.45, pass_short: 0.35, pass_deep: 0.2 };
  if (s.yardsToGo <= 2) p = { run: 0.65, pass_short: 0.25, pass_deep: 0.1 };
  else if (s.down >= 3 && s.yardsToGo >= 7) p = { run: 0.15, pass_short: 0.5, pass_deep: 0.35 };
  if (isFourthQ(s) && s.timeSecs <= 120 && cpuLead < 0) p = { run: 0.1, pass_short: 0.5, pass_deep: 0.4 };
  if (isFourthQ(s) && s.timeSecs <= 300 && cpuLead > 0) p = { run: 0.7, pass_short: 0.22, pass_deep: 0.08 };
  return p;
}

/** The CPU's likely play given the situation and the set it shows (sums to 1). */
export function cpuPlayOdds(s: BoothSituation, set: OffensiveSet): Record<CpuPlay, number> {
  const prior = cpuPrior(s);
  const raw = {
    run: prior.run * SET_GIVEN_PLAY.run[set],
    pass_short: prior.pass_short * SET_GIVEN_PLAY.pass_short[set],
    pass_deep: prior.pass_deep * SET_GIVEN_PLAY.pass_deep[set],
  };
  const t = raw.run + raw.pass_short + raw.pass_deep;
  return { run: raw.run / t, pass_short: raw.pass_short / t, pass_deep: raw.pass_deep / t };
}

const TONY_DEF_LEAN: Record<DefensiveLook, number> = { blitz: 3, stacked_box: 1.8, man_press: 0.8, two_high: -1, soft_zone: -2.5 };

function defenseTake(s: BoothSituation, set: OffensiveSet, host: BoothHost, seed: number): BoothTake {
  const odds = cpuPlayOdds(s, set);
  const likely = (Object.keys(odds) as CpuPlay[]).reduce((a, b) => (odds[b] > odds[a] ? b : a));
  // the CPU needs a touchdown late: keep everything in front
  const prevent = isFourthQ(s) && s.timeSecs <= 120 && s.userLead > 0 && s.userLead <= 8;
  let best: DefensiveLook = 'two_high';
  let bestV = -Infinity;
  for (const look of DEFENSIVE_LOOKS) {
    // allowed value from the offense's side; the defense wants it low
    const allowed = (Object.keys(odds) as CpuPlay[]).reduce((sum, p) => sum + odds[p] * lookValue(LOOK_TABLE[p][look], p), 0);
    let v = -allowed;
    if (prevent) v += look === 'soft_zone' || look === 'two_high' ? 1.5 : look === 'blitz' ? -1.5 : 0;
    if (host === 'tony') v = v * 0.4 + TONY_DEF_LEAN[look];
    if (v > bestV) { bestV = v; best = look; }
  }
  const setName = SET_INFO[set].label;
  const pct = Math.round(odds[likely] * 100);
  const likelyName = likely === 'run' ? 'a run' : likely === 'pass_short' ? 'a quick throw' : 'a shot downfield';
  const lookLine: Record<DefensiveLook, string> = {
    blitz: 'Send pressure before they can set up.',
    stacked_box: 'Load the box and take the run away.',
    two_high: 'Keep two safeties deep and take away the big play.',
    man_press: 'Press the receivers and jam the quick game.',
    soft_zone: 'Sit back in zone, keep it in front, and tackle.',
  };
  if (host === 'marcus') {
    const pv = prevent ? ' They need a touchdown, so nothing gets behind you.' : '';
    // Does the call take away the likely play? If not, it's the best answer across all of them, and he says so.
    const covers = LOOK_TABLE[likely][best].edge < 0;
    if (covers || pct >= 70) {
      const read = `${setName} look. In this spot that's ${likelyName} about ${pct}% of the time.`;
      return { host, call: best, label: LOOK_INFO[best].label, line: `${read}${pv} ${lookLine[best]}` };
    }
    const nameOf = (p: CpuPlay) => (p === 'run' ? 'run' : p === 'pass_short' ? 'quick throw' : 'deep shot');
    const ranked = (Object.keys(odds) as CpuPlay[]).sort((a, b) => odds[b] - odds[a]);
    const mix = ranked.slice(0, 2).map(p => `${nameOf(p)} ${Math.round(odds[p] * 100)}%`).join(', ');
    return {
      host, call: best, label: LOOK_INFO[best].label,
      line: `${setName} look, so it could be anything: ${mix}.${pv} ${LOOK_INFO[best].label} holds up best against all of it. ${lookLine[best]}`,
    };
  }
  const tonyLine: Record<DefensiveLook, string[]> = {
    blitz: ['SEND EVERYBODY! Put the quarterback on his BACK!', 'Blitz! Make him throw it before he\'s READY!'],
    stacked_box: ['Eight in the box! Dare them to run it on us!', 'Stack it up and STUFF them at the line!'],
    two_high: ['Fine, play it safe deep. But somebody better HIT somebody!', 'Two deep and make them earn every yard!'],
    man_press: ['Get up in their FACE! Jam those receivers at the line!', 'Man press! Lock them up, no free releases!'],
    soft_zone: ['Sit back and rally to the ball. Then lay the BOOM!', 'Bend, don\'t break! Keep it in front!'],
  };
  return { host, call: best, label: LOOK_INFO[best].label, line: pick(tonyLine[best], seed, 11) };
}

// ── Entry point ──

export function boothAdvice(s: BoothSituation, mode: BoothMode, seed = 0): BoothAdvice {
  const take = (host: BoothHost): BoothTake => {
    switch (mode.kind) {
      case 'offense': return offenseTake(s, mode, host, seed);
      case 'two_point': {
        const two: BoothSituation = { ...s, down: 1, yardsToGo: 3, fieldPos: 97 };
        const { play } = pickPlay(two, mode.look, host);
        const line = host === 'marcus'
          ? `Three yards for two points. ${mode.look ? lookReason(mode.look, play, LOOK_TABLE[play][mode.look].edge) ?? '' : ''} ${pick(PLAY_WHY_MARCUS[play], seed, 12)}`.replace(/\s+/g, ' ').trim()
          : pick(PLAY_WHY_TONY[play], seed, 13);
        return { host, call: play, label: PLAY_LABEL[play], line };
      }
      case 'xp': return xpTake(s, host, seed);
      case 'kickoff': return kickoffTake(s, host);
      case 'defense': return defenseTake(s, mode.offSet, host, seed);
    }
  };
  const marcus = take('marcus');
  let tony = take('tony');
  const agree = marcus.call === tony.call;
  if (agree) {
    tony = { ...tony, line: `${pick(['For ONCE I agree with Marcus!', 'Somebody mark the date, Marcus and I AGREE!', 'Marcus is right. Don\'t get used to hearing that!'], seed, 14)} ${tony.line}` };
  }
  return { marcus, tony, agree };
}

// ── Who was right ──

export interface BoothRecord { marcus: { right: number; wrong: number }; tony: { right: number; wrong: number } }
export const EMPTY_BOOTH_RECORD: BoothRecord = { marcus: { right: 0, wrong: 0 }, tony: { right: 0, wrong: 0 } };

/** The snap the user took a host's advice on, as it stood before the play. */
export interface BoothFollow {
  host: BoothHost;
  /** Both hosts made this call, so both get the credit (or the blame) */
  agreed?: boolean;
  side: 'offense' | 'defense' | 'special';
  call: BoothCall;
  down: number;
  yardsToGo: number;
  /** Index in the live event list where this play's events start */
  fromIdx: number;
}

/** Enough of a PlayEvent to judge it. */
export interface JudgedEvent { type: string; yardsGained: number; isScoring: boolean; possession: 'home' | 'away'; description?: string }

const SCRIMMAGE = ['run', 'pass_complete', 'pass_incomplete', 'sack', 'interception', 'fumble'];

/**
 * Did the advice work? true / false, or null when the play can't be judged yet (or isn't worth judging, like a punt).
 * Offense: a "successful play" (40% of the distance on 1st down, 60% on 2nd, all of it on 3rd/4th) or a touchdown.
 * Defense: the opposite, and any takeaway. Kicks and tries: whether they scored or were recovered.
 */
export function judgeFollow(f: BoothFollow, events: JudgedEvent[], userSide: 'home' | 'away'): boolean | null {
  const evs = events.slice(f.fromIdx);
  if (evs.length === 0) return null;
  if (f.call === 'punt' || f.call === 'kneel' || f.call === 'regular_kick' || f.call === 'extra_point') return null;
  if (f.call === 'field_goal') {
    const fg = evs.find(e => e.type === 'field_goal_good' || e.type === 'field_goal_miss');
    return fg ? fg.type === 'field_goal_good' : null;
  }
  if (f.call === 'onside_kick') {
    const k = evs.find(e => e.type === 'kickoff');
    // the event is stamped before possession changes, so read the result from its line
    return k ? /RECOVERED/.test(k.description ?? '') : null;
  }
  if (f.call === 'two_point') return null; // judged by the play the user calls next
  const snap = evs.find(e => SCRIMMAGE.includes(e.type));
  if (!snap) return null;
  // a two-point try: it worked if the user put points up
  if (f.side === 'special') return evs.some(e => e.isScoring && e.possession === userSide);

  const need = f.down === 1 ? 0.4 * f.yardsToGo : f.down === 2 ? 0.6 * f.yardsToGo : f.yardsToGo;
  const turnover = evs.some(e => e.type === 'interception' || e.type === 'fumble');
  const offenseScored = snap.isScoring && !turnover;
  const gainedEnough = (snap.type === 'run' || snap.type === 'pass_complete') && snap.yardsGained >= need;
  if (f.side === 'offense') return !turnover && (offenseScored || gainedEnough);
  return turnover || (!offenseScored && !gainedEnough);
}
