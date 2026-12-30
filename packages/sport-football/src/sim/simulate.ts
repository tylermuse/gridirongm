import { DEEP_PICK_SHARE, rollPickAirYards, rollReturn } from './returns';
import type { SimPlayer as Player, PlayerStats, GameResult, ScoringPlay, BettingLine } from '../types';
import { pushSimTelemetryRecord, meanStarterOvr } from './simTelemetry';
import { NFL_RULES, scoringStallChance, type RuleSet } from './ruleSet';

// ---------------------------------------------------------------------------
// Injury / play-through helpers
// ---------------------------------------------------------------------------

/** True when a player can take the field: healthy, or injured but opted-in to
 *  play through their injury. */
export function playerAvailable(p: Player): boolean {
  return !p.injury || p.injury.weeksLeft <= 0 || !!p.playingThroughInjury;
}

// ---------------------------------------------------------------------------
// Lost-fumble odds outside the run game (shared by all three engines)
// ---------------------------------------------------------------------------
// NFL baselines (2019–24): ~12% of sacks knock the ball loose and the defense
// recovers about half → ~6% of sacks are lost strip-sack fumbles; about 1 in
// 200 completions ends with the receiver losing the ball. Together with run
// fumbles that keeps lost fumbles near the NFL's ~0.5 per team per game.
// Ball security (carrying) moves each rate about ±25%.

/** Chance a sack ends in a lost fumble (strip-sack recovered by the defense). */
export function stripSackLossChance(qb: Player | null | undefined): number {
  const carrying = qb?.ratings.carrying ?? 60;
  return clamp(0.08 - (carrying / 100) * 0.035, 0.04, 0.08);
}

/** Chance a (non-scoring) completion ends with the receiver losing a fumble. */
export function catchFumbleLossChance(receiver: Player | null | undefined): number {
  const carrying = receiver?.ratings.carrying ?? 60;
  return clamp(0.0075 - (carrying / 100) * 0.004, 0.003, 0.0075);
}

/** OVR drop applied to a player who is playing through an active injury.
 *  Scales by how many weeks remain on the injury timeline. */
export function injuryOvrPenalty(p: Player): number {
  if (!p.playingThroughInjury || !p.injury || p.injury.weeksLeft <= 0) return 0;
  const w = p.injury.weeksLeft;
  if (w >= 3) return 20;
  if (w === 2) return 12;
  return 5;
}

/** Returns a copy of the player with ratings scaled down for the play-through
 *  penalty. Leaves the injury object intact so downstream code (re-injury
 *  rolls, UI, etc.) can still see the underlying injury. */
function scaleForPlayThrough(p: Player): Player {
  const penalty = injuryOvrPenalty(p);
  if (penalty === 0) return p;
  const r = p.ratings;
  const clamp = (v: number) => Math.max(30, v - penalty);
  return {
    ...p,
    ratings: {
      ...r,
      overall: clamp(r.overall),
      speed: clamp(r.speed),
      strength: clamp(r.strength),
      agility: clamp(r.agility),
      awareness: clamp(r.awareness),
      throwing: clamp(r.throwing),
      catching: clamp(r.catching),
      carrying: clamp(r.carrying),
      tackling: clamp(r.tackling),
      blocking: clamp(r.blocking),
      coverage: clamp(r.coverage),
      passRush: clamp(r.passRush),
      kicking: clamp(r.kicking),
      stamina: clamp(r.stamina),
    },
  };
}

/** Re-injury chance (per game) for a player playing through an injury. */
export function reInjuryChance(p: Player): number {
  if (!p.playingThroughInjury || !p.injury || p.injury.weeksLeft <= 0) return 0;
  const w = p.injury.weeksLeft;
  if (w >= 3) return 0.25;
  if (w === 2) return 0.15;
  return 0.08;
}

/**
 * Computes an aggregate offensive and defensive power rating for a roster.
 * Returns a value roughly in 50-100 range for typical pro teams.
 */
export function teamPower(roster: Player[]): { offense: number; defense: number } {
  let offSum = 0, offCount = 0;
  let defSum = 0, defCount = 0;

  for (const p of roster) {
    if (!playerAvailable(p)) continue;
    const r = p.ratings;
    switch (p.position) {
      case 'QB':
        offSum += r.throwing * 2 + r.awareness + r.speed * 0.5;
        offCount += 3.5;
        break;
      case 'RB':
        offSum += r.carrying * 1.5 + r.speed + r.agility * 0.5;
        offCount += 3;
        break;
      case 'WR':
        offSum += r.catching * 1.5 + r.speed;
        offCount += 2.5;
        break;
      case 'TE':
        offSum += r.catching + r.blocking + r.strength * 0.5;
        offCount += 2.5;
        break;
      case 'OL':
        offSum += r.blocking * 1.5 + r.strength;
        offCount += 2.5;
        break;
      case 'DL':
        defSum += r.passRush * 1.5 + r.strength + r.tackling * 0.5;
        defCount += 3;
        break;
      case 'LB':
        defSum += r.tackling * 1.5 + r.coverage * 0.5 + r.speed * 0.5;
        defCount += 2.5;
        break;
      case 'CB':
        defSum += r.coverage * 2 + r.speed * 0.5;
        defCount += 2.5;
        break;
      case 'S':
        defSum += r.coverage + r.tackling + r.speed * 0.5;
        defCount += 2.5;
        break;
    }
  }

  return {
    offense: offCount > 0 ? offSum / offCount : 50,
    defense: defCount > 0 ? defSum / defCount : 50,
  };
}

/**
 * Returns predicted home/away win probabilities for an upcoming matchup.
 * Uses teamPower diff + 3-point home advantage fed through a logistic
 * curve calibrated against NFL spread→WP norms (~5.5 points = 75% WP).
 * Probabilities sum to 1; ties are folded into the larger side.
 */
export function getMatchupWinProbability(
  homeRoster: Player[],
  awayRoster: Player[],
  homeCoachBonus: number = 0,
  awayCoachBonus: number = 0,
): { home: number; away: number } {
  const homePow = teamPower(homeRoster);
  const awayPow = teamPower(awayRoster);
  const homeTotal = homePow.offense + homePow.defense + homeCoachBonus;
  const awayTotal = awayPow.offense + awayPow.defense + awayCoachBonus;
  const spread = (awayTotal - homeTotal) * 0.35 - 3;
  const homeWP = 1 / (1 + Math.exp(spread / 5.5));
  return { home: homeWP, away: 1 - homeWP };
}

/**
 * Generates a betting line (spread, O/U, moneylines) for a matchup.
 * spread < 0 means home team is favored.
 */
export function generateBettingLine(
  homeRoster: Player[],
  awayRoster: Player[],
  homeCoachBonus: number = 0,
  awayCoachBonus: number = 0,
): BettingLine {
  const homePow = teamPower(homeRoster);
  const awayPow = teamPower(awayRoster);
  const homeTotal = homePow.offense + homePow.defense + homeCoachBonus;
  const awayTotal = awayPow.offense + awayPow.defense + awayCoachBonus;

  // Spread: power diff scaled to points + 3pt home field advantage
  const rawSpread = (awayTotal - homeTotal) * 0.35 - 3;
  const spread = Math.round(rawSpread * 2) / 2; // nearest 0.5

  // O/U: based on combined offensive strength
  const combinedOff = (homePow.offense + awayPow.offense) / 2;
  const rawOU = 38 + (combinedOff - 50) * 0.4;
  const overUnder = Math.round(rawOU * 2) / 2;

  // Moneyline from spread
  const absSpread = Math.abs(spread);
  let homeML: number, awayML: number;
  if (absSpread <= 1) {
    homeML = spread <= 0 ? -115 : -105;
    awayML = spread <= 0 ? -105 : -115;
  } else {
    const favML = Math.round(-100 - absSpread * 20);
    const dogML = Math.round(100 + absSpread * 18);
    homeML = spread <= 0 ? favML : dogML;
    awayML = spread <= 0 ? dogML : favML;
  }

  return { spread, overUnder, homeML, awayML };
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

// League-average (kicking 76) make rate by distance, NFL benchmarks:
// <30 ≈ 99%, 30-39 ≈ 92%, 40-49 ≈ 78%, 50-54 ≈ 65%, 55-59 ≈ 50%, 60+ drops off a cliff.
// The curve extends past 60 and keeps declining toward 0 — there is no artificial
// floor, so 65+ yard attempts are near-impossible rather than the old de-facto 35%
// (which let even weak kickers hit physically-impossible long FGs).
const FG_BASE_CURVE: [number, number][] = [
  [18, 0.995], [25, 0.985], [30, 0.96], [35, 0.91], [40, 0.85],
  [45, 0.77], [50, 0.67], [55, 0.55], [60, 0.38], [63, 0.22], [66, 0.08], [70, 0.02],
];

/** FG make probability. Kicking rating shifts the base curve in logit space
 *  (≈65 → 78%, 76 → 86%, 85 → 92% over a typical attempt mix). Shared by the
 *  season sim, the play-by-play viewer and live coach mode. Beyond the longest
 *  benchmarked distance the base keeps falling off the final segment's slope
 *  toward 0 instead of flattening at a floor, and genuinely out-of-range kicks
 *  (<3% base) bypass the short-kick floor so they can approach 0%. */
export function fieldGoalMakeProbability(distanceYards: number, kicking: number): number {
  const last = FG_BASE_CURVE.length - 1;
  let base: number;
  if (distanceYards <= FG_BASE_CURVE[0][0]) {
    base = FG_BASE_CURVE[0][1];
  } else if (distanceYards >= FG_BASE_CURVE[last][0]) {
    // Extrapolate the final segment's (downward) slope toward zero.
    const [dA, pA] = FG_BASE_CURVE[last - 1];
    const [dB, pB] = FG_BASE_CURVE[last];
    const slope = (pB - pA) / (dB - dA);
    base = Math.max(0, pB + slope * (distanceYards - dB));
  } else {
    base = FG_BASE_CURVE[last][1];
    for (let i = 1; i < FG_BASE_CURVE.length; i++) {
      const [d0, p0] = FG_BASE_CURVE[i - 1];
      const [d1, p1] = FG_BASE_CURVE[i];
      if (distanceYards <= d1) { base = p0 + (p1 - p0) * (distanceYards - d0) / (d1 - d0); break; }
    }
  }
  if (base <= 0) return 0;
  // Out-of-range: at most a few percent even for a huge leg, and no floor.
  if (base < 0.03) return clamp(base * (1 + Math.max(0, kicking - 76) * 0.02), 0, 0.05);
  const logit = Math.log(base / (1 - base)) + (kicking - 76) * 0.07;
  return clamp(1 / (1 + Math.exp(-logit)), 0.01, 0.995);
}

/** Weighted random pick — higher weight = higher chance */
function weightedPick<T>(items: T[], weights: number[]): T {
  const total = weights.reduce((s, w) => s + w, 0);
  let r = Math.random() * total;
  for (let i = 0; i < items.length; i++) {
    r -= weights[i];
    if (r <= 0) return items[i];
  }
  return items[items.length - 1];
}

// ── Game Plan ────────────────────────────────────────────────────────────────
// User-controlled tendencies that the engine respects when simulating the
// user team's offensive plays. AI teams ignore this and use baseline behavior.

export interface GamePlan {
  /** 0-100 — pass rate. 50 = balanced (current default ~57%). 80 = pass heavy. 30 = run heavy. */
  passRate: number;
  /** Risk tolerance: conservative reduces deep shots and 4th-down go-for-its; aggressive increases both. */
  aggressiveness: 'conservative' | 'balanced' | 'aggressive';
  /** Red zone (inside the 20) play style override.
   *  'run' = pound it in (favor rushing inside the 20),
   *  'pass' = go for the throw (favor passing inside the 20),
   *  'balanced' = no override. */
  redZoneStrategy: 'run' | 'balanced' | 'pass';
  /** 0-100 — defensive blitz rate. Higher → more sacks, also more big plays
   *  surrendered (broken coverage). 50 = league-average (~30% blitz). */
  blitzRate?: number;
  /** Coverage preference. 'man' → better against short routes, worse against
   *  speed. 'zone' → gives up YAC but prevents big plays. 'balanced' = mix. */
  coverage?: 'man' | 'zone' | 'balanced';
  /** Offensive tempo. 'fast' = more plays per drive + less huddle; 'slow' =
   *  clock-milking; 'normal' = league average. Affects possession count. */
  tempo?: 'fast' | 'normal' | 'slow';
}

// ── Play types ──────────────────────────────────────────────────────────────

type PlayResult = {
  type: 'pass' | 'rush' | 'sack' | 'interception' | 'fieldGoal' | 'punt';
  yards: number;
  touchdown: boolean;
  turnover: boolean;
  /** the ball came out but the offense fell on it: a fumble in the box score, no change of possession */
  fumbleKept?: boolean;
  /** a turnover: yards the defense returned it, and whether the return scored (returns.ts) */
  returnYards?: number;
  returnTouchdown?: boolean;
  passer?: Player;
  rusher?: Player;
  receiver?: Player;
  tackler?: Player;
  sacker?: Player;
  interceptor?: Player;
  kicker?: Player;
  fieldGoalMade?: boolean;
  passDefender?: Player; // CB/S who broke up an incomplete pass
  punter?: Player;       // P who punted the ball
  puntYards?: number;    // yards of the punt
  tackleForLoss?: boolean; // rush play went for negative yards
};

// ── Play-by-play simulation ─────────────────────────────────────────────────

/**
 * Simulates a single offensive play.
 * Starters (index 0 in roster order) get heavily favored via weighting.
 */
function simulatePlay(
  offense: Player[],
  defense: Player[],
  down: number,
  yardsToGo: number,
  fieldPosition: number, // yards from own end zone (0-100)
  rivalryIntensity: number = 0,
  gamePlan?: GamePlan,
  defGamePlan?: GamePlan,
): PlayResult {
  const qbs = offense.filter(p => p.position === 'QB' && playerAvailable(p));
  const rbs = offense.filter(p => p.position === 'RB' && playerAvailable(p));
  const wrs = offense.filter(p => p.position === 'WR' && playerAvailable(p));
  const tes = offense.filter(p => p.position === 'TE' && playerAvailable(p));
  const ols = offense.filter(p => p.position === 'OL' && playerAvailable(p));
  const dls = defense.filter(p => p.position === 'DL' && playerAvailable(p));
  const lbs = defense.filter(p => p.position === 'LB' && playerAvailable(p));
  const cbs = defense.filter(p => p.position === 'CB' && playerAvailable(p));
  const safeties = defense.filter(p => p.position === 'S' && playerAvailable(p));
  const allDefenders = [...dls, ...lbs, ...cbs, ...safeties];

  const qb = qbs[0]; // starter QB
  const receivers = [...wrs, ...tes];

  // OL blocking power
  const olPower = ols.length > 0
    ? ols.reduce((s, p) => s + p.ratings.blocking * 1.2 + p.ratings.strength, 0) / ols.length
    : 50;
  // DL rush power
  const dlPower = dls.length > 0
    ? dls.reduce((s, p) => s + p.ratings.passRush * 1.2 + p.ratings.strength, 0) / dls.length
    : 50;

  // Decide pass vs rush — NFL avg ~58% pass
  // If a game plan is provided, use it as the baseline pass rate, but still
  // respect situational adjustments (3rd & long always passes more, etc.)
  let passChance: number;
  if (gamePlan) {
    const baseFromPlan = gamePlan.passRate / 100;
    // Apply situational shifts on top of the user's baseline
    passChance = down >= 3 && yardsToGo > 5 ? clamp(baseFromPlan + 0.23, 0.4, 0.95) :
                 down >= 3 ? clamp(baseFromPlan + 0.05, 0.3, 0.9) :
                 down === 1 ? clamp(baseFromPlan - 0.05, 0.1, 0.85) :
                 baseFromPlan;
    // Red zone override (inside the 20)
    if (fieldPosition >= 80) {
      if (gamePlan.redZoneStrategy === 'run') passChance = clamp(passChance - 0.20, 0.1, 0.7);
      else if (gamePlan.redZoneStrategy === 'pass') passChance = clamp(passChance + 0.20, 0.3, 0.95);
    }
  } else {
    passChance = down >= 3 && yardsToGo > 5 ? 0.82 :
                 down >= 3 ? 0.65 :
                 down === 1 ? 0.58 : 0.62;
  }

  // ── QB designed run check ──
  // Fast QBs (speed >= 70) get designed runs; scales with speed
  const qbSpeed = qb?.ratings.speed ?? 0;
  const qbDesignedRunChance = qbSpeed >= 80 ? 0.20 :
                              qbSpeed >= 70 ? 0.15 :
                              0;
  if (qb && qbDesignedRunChance > 0 && Math.random() < qbDesignedRunChance) {
    const defRushPower = [...dls, ...lbs].length > 0
      ? [...dls, ...lbs].reduce((s, p) => s + p.ratings.tackling + p.ratings.strength * 0.5, 0) / [...dls, ...lbs].length
      : 50;
    const rushSkill = qb.ratings.speed * 0.5 + qb.ratings.agility * 0.3 + qb.ratings.carrying * 0.2;
    // olPower is avg(blocking*1.2 + strength) — typically 130–175, not 60–100.
    // Scaled to 1.8 to match actual olPower range.
    const olBonus = (olPower - 60) / 100 * 1.8;
    const rushRedZoneBonus = fieldPosition >= 80 ? 0.5 : 0;
    let yards = Math.round(
      (rushSkill - defRushPower) / 42 + 2.8 + (Math.random() * 2.4 - 0.7) + olBonus + rushRedZoneBonus,
    );
    if (Math.random() < 0.007 + (qb.ratings.speed / 100) * 0.012) {
      yards += 7 + Math.floor(Math.random() * 10);
    }
    if (Math.random() < 0.15) yards = -(1 + Math.floor(Math.random() * 3));

    const fumbleChance = clamp(0.018 - (qb.ratings.carrying / 100) * 0.006 + rivalryIntensity / 5000, 0.005, 0.03);
    // About half of NFL fumbles are recovered by the offense: same odds again for one it keeps.
    const qbKept = Math.random() < fumbleChance;
    if (Math.random() < fumbleChance) {
      const tackler = allDefenders.length > 0
        ? weightedPick(allDefenders, allDefenders.map(d => {
            const posWeight = d.position === 'LB' ? 3.5 : d.position === 'DL' ? 1.2 : d.position === 'S' ? 1.5 : 1.0;
            const ovrFactor = Math.max(0.1, d.ratings.overall / 80);
            return posWeight * (d.ratings.tackling / 70) * ovrFactor;
          }))
        : null;
      return {
        type: 'rush', yards: Math.max(0, yards), touchdown: false, turnover: true,
        rusher: qb, tackler: tackler ?? undefined,
      };
    }

    if (fieldPosition >= 90 && fieldPosition < 95 && Math.random() < 0.25) yards = 100 - fieldPosition;
    if (fieldPosition >= 95 && Math.random() < 0.50) yards = 100 - fieldPosition;
    if (fieldPosition >= 90 && yards > 0) yards = Math.max(yards, Math.round(1 + Math.random() * 3));

    const newPos = fieldPosition + yards;
    const td = newPos >= 100;
    if (td) yards = 100 - fieldPosition;
    const tackler = allDefenders.length > 0
      ? weightedPick(allDefenders, allDefenders.map(d => {
          const posWeight = d.position === 'LB' ? 3.5 : d.position === 'DL' ? 1.2 : d.position === 'S' ? 1.5 : 1.0;
          const ovrFactor = Math.max(0.1, d.ratings.overall / 80);
          return posWeight * (d.ratings.tackling / 70) * ovrFactor;
        }))
      : null;
    return {
      type: 'rush', yards, touchdown: td, turnover: false, fumbleKept: !td && qbKept,
      rusher: qb, tackler: tackler ?? undefined,
    };
  }

  const isPass = Math.random() < passChance;

  if (isPass && qb && receivers.length > 0) {
    // ── QB scramble on pass plays ──
    // Fast QBs scramble instead of throwing: speed 80+ = 12%, 70-79 = 10%, 60-69 = 8%
    const scrambleChance = qbSpeed >= 80 ? 0.12 :
                           qbSpeed >= 70 ? 0.10 :
                           qbSpeed >= 60 ? 0.08 :
                           0.02;
    if (Math.random() < scrambleChance) {
      const defRushPower = [...dls, ...lbs].length > 0
        ? [...dls, ...lbs].reduce((s, p) => s + p.ratings.tackling + p.ratings.strength * 0.5, 0) / [...dls, ...lbs].length
        : 50;
      const rushSkill = qb.ratings.speed * 0.5 + qb.ratings.agility * 0.3 + qb.ratings.carrying * 0.2;
      let yards = Math.round(
        (rushSkill - defRushPower) / 35 + 2.0 + (Math.random() * 2.0 - 0.5),
      );
      if (Math.random() < 0.01 + (qb.ratings.speed / 100) * 0.02) {
        yards += 6 + Math.floor(Math.random() * 10);
      }
      if (Math.random() < 0.20) yards = -(1 + Math.floor(Math.random() * 3));
      if (fieldPosition >= 90 && fieldPosition < 95 && Math.random() < 0.25) yards = 100 - fieldPosition;
      if (fieldPosition >= 95 && Math.random() < 0.50) yards = 100 - fieldPosition;

      const newPos = fieldPosition + yards;
      const td = newPos >= 100;
      if (td) yards = 100 - fieldPosition;
      const tackler = allDefenders.length > 0
        ? weightedPick(allDefenders, allDefenders.map(d => {
            const posWeight = d.position === 'LB' ? 3.5 : d.position === 'DL' ? 1.2 : d.position === 'S' ? 1.5 : 1.0;
            const ovrFactor = Math.max(0.1, d.ratings.overall / 80);
            return posWeight * (d.ratings.tackling / 70) * ovrFactor;
          }))
        : null;
      return {
        type: 'rush', yards, touchdown: td, turnover: false,
        rusher: qb, tackler: tackler ?? undefined,
      };
    }

    // ── Sack check ──
    // NFL avg ~6.3% of dropbacks result in sack. Elite rusher ~10-16 sacks/season, avg DL 3-7.
    // Reduced base and tighter scaling so 60-rated DL doesn't approach 10 sacks.
    // Defensive blitz slider: 0 → 0.7x sack rate (rarely blitz), 100 → 1.4x.
    const blitzMult = defGamePlan?.blitzRate !== undefined
      ? 0.7 + (defGamePlan.blitzRate / 100) * 0.7
      : 0.85; // AI defenses shouldn't behave as if max-blitzing every play
    const sackChance = clamp(((dlPower - olPower) / 600 + 0.04) * blitzMult, 0.015, 0.10);
    if (Math.random() < sackChance) {
      const sackYards = -(3 + Math.floor(Math.random() * 6));
      // Sack distribution: EDGE/DE ~55%, DT ~15%, LB ~25%, DB ~5%
      // Rating-gated: low passRush players rarely get sacks
      const sackerPool = [...dls.slice(0, 4), ...lbs.slice(0, 3), ...cbs.slice(0, 1), ...safeties.slice(0, 1)];
      const sacker = sackerPool.length > 0
        ? weightedPick(sackerPool, sackerPool.map(p => {
            const posWeight = p.position === 'DL' ? 4.0 : p.position === 'LB' ? 2.0 : 0.4;
            // Steeper rating curve: 60-rated gets ~0.73x, 80-rated gets ~1.14x, 90-rated gets ~1.65x
            const ratingFactor = Math.pow(p.ratings.passRush / 70, 2);
            return posWeight * ratingFactor;
          }))
        : allDefenders[0];
      // Strip-sack: the ball comes loose and the defense falls on it.
      const stripped = Math.random() < stripSackLossChance(qb);
      const kept = !stripped && Math.random() < stripSackLossChance(qb);   // the ball comes out but the offense falls on it
      return { type: 'sack', yards: sackYards, touchdown: false, turnover: stripped, fumbleKept: kept, passer: qb, sacker };
    }

    // ── Pick receiver with position-based target shares ──
    // Includes backup WRs so every rostered receiver gets some stats
    const eligibleReceivers: { player: Player; baseShare: number }[] = [];
    if (wrs[0]) eligibleReceivers.push({ player: wrs[0], baseShare: 0.25 }); // was 0.28 — WR1 receptions topped the real record (149)
    if (wrs[1]) eligibleReceivers.push({ player: wrs[1], baseShare: 0.19 }); // was 0.21 (proportional trim)
    if (wrs[2]) eligibleReceivers.push({ player: wrs[2], baseShare: 0.14 });
    if (wrs[3]) eligibleReceivers.push({ player: wrs[3], baseShare: 0.05 });
    if (wrs[4]) eligibleReceivers.push({ player: wrs[4], baseShare: 0.02 });
    if (tes[0]) eligibleReceivers.push({ player: tes[0], baseShare: 0.18 });
    if (tes[1]) eligibleReceivers.push({ player: tes[1], baseShare: 0.06 });
    if (rbs[0]) eligibleReceivers.push({ player: rbs[0], baseShare: 0.12 });
    if (rbs[1]) eligibleReceivers.push({ player: rbs[1], baseShare: 0.03 });
    const recWeights = eligibleReceivers.map(r => r.baseShare * (r.player.ratings.catching / 70));
    const target = weightedPick(eligibleReceivers.map(r => r.player), recWeights);

    // ── Coverage matchup ──
    // Match CB or S to receiver — safeties cover TEs, RBs, and zone coverage
    const coveragePool = [...cbs, ...safeties];
    const coverageDefender = coveragePool.length > 0
      ? weightedPick(coveragePool, coveragePool.map((db, i) => {
          // CBs get more coverage snaps, but safeties contribute ~25%
          if (db.position === 'CB') {
            const cbIdx = cbs.indexOf(db);
            const snapShare = cbIdx === 0 ? 4 : cbIdx === 1 ? 3 : cbIdx === 2 ? 2 : 1;
            return snapShare * (db.ratings.coverage / 70);
          }
          // Safeties: S1 gets ~15% of coverage, S2 ~10%
          const sIdx = safeties.indexOf(db);
          const snapShare = sIdx === 0 ? 2 : 1;
          return snapShare * (db.ratings.coverage / 70);
        }))
      : allDefenders.length > 0 ? allDefenders[0] : null;
    const coverageRating = coverageDefender
      ? coverageDefender.ratings.coverage
      : 50;

    // ── Interception check ──
    // Elite QBs (80+ OVR) = 8-14 INTs/season, Average (65-79) = 14-20, Bad (<65) = 20+.
    // Factor in QB throwing + awareness heavily to differentiate elite from bad.
    // Aggressive game plan increases INT risk; conservative reduces it.
    const qbIntRating = (qb.ratings.throwing + qb.ratings.awareness) / 2;
    const baseIntRate = 0.018; // was 0.022 — trims mid-tier INT volume
    const intAggressivenessMult = gamePlan?.aggressiveness === 'aggressive' ? 1.4 :
                                   gamePlan?.aggressiveness === 'conservative' ? 0.75 : 1.0;
    // Man coverage → more INTs but also more big plays surrendered (below).
    // Zone coverage → fewer INTs but tighter YAC.
    const manIntMult = defGamePlan?.coverage === 'man' ? 1.2 :
                       defGamePlan?.coverage === 'zone' ? 0.85 : 1.0;
    const intChance = clamp(
      (baseIntRate * (1.3 - qbIntRating / 100) + (coverageRating - qb.ratings.throwing) / 900) * intAggressivenessMult * manIntMult,
      // Upper bound 0.05→0.028: lowering the base rate alone left the INT LEADER
      // at ~22/yr (he's a high-volume, pick-prone QB, not base-rate-bound), so we
      // cap the per-attempt INT probability to pull the leader toward ~15-18.
      0.006, 0.028,
    );
    if (Math.random() < intChance) {
      const interceptor = coverageDefender ?? (cbs[0] || safeties[0] || allDefenders[0]);
      return {
        type: 'interception', yards: 0, touchdown: false, turnover: true,
        passer: qb, receiver: target, interceptor,
      };
    }

    // ── Completion check ──
    // NFL avg comp% ~65%, elite QBs ~70%, bad QBs ~57%
    const compBase = 0.52 + (qb.ratings.throwing / 100) * 0.18 + (target.ratings.catching / 100) * 0.10;
    // Red zone boost: shorter field compresses coverage, boosting completion rates
    const redZoneBonus = fieldPosition >= 80 ? 0.06 : 0;
    const compRate = clamp(compBase - (coverageRating / 100) * 0.12 + redZoneBonus, 0.42, 0.72);

    if (Math.random() < compRate) {
      // Completed pass — tuned for NFL realism (~10-11 yards per completion average)
      // Top QBs: ~4,200-5,000 yds, ~30-35 TDs per season
      // Rating multiplier: elite players produce more, bad players less
      const recRatingMult = 0.65 + (target.ratings.catching / 100) * 0.7; // 50=1.0, 80=1.21
      const qbRatingMult = 0.65 + (qb.ratings.throwing / 100) * 0.7;
      const baseYards = 3 + Math.random() * 9; // 3-12 base (avg 7.5)
      const bonusYards = (qb.ratings.throwing / 100) * 1.8 + (target.ratings.speed / 100) * 1.1;
      let yards = Math.round((baseYards + bonusYards * Math.random()) * ((qbRatingMult + recRatingMult) / 2));

      // Big play chance (~2-3% of completions go 20+) — explosive plays
      // Aggressiveness: aggressive ×1.5, conservative ×0.6
      const aggressivenessMult = gamePlan?.aggressiveness === 'aggressive' ? 1.5 :
                                  gamePlan?.aggressiveness === 'conservative' ? 0.6 : 1.0;
      const bigPlayChance = (0.013 + (target.ratings.speed / 100) * 0.013) * aggressivenessMult;
      if (Math.random() < bigPlayChance) {
        yards += 9 + Math.floor(Math.random() * 12);
      }

      // Red zone TD boost: inside the 20, completions gain extra ground
      if (fieldPosition >= 80) {
        yards = Math.max(yards, Math.round(4 + Math.random() * 12)); // floor at 4-16 in red zone
      }
      // Inside the 20: chance of house call on any completion
      if (fieldPosition >= 80 && fieldPosition < 90 && Math.random() < 0.15) {
        yards = 100 - fieldPosition;
      }
      // Inside the 10: high TD chance on completions (bumped 0.45→0.52 to offset
      // the 10→9 possession cut, which had pushed pass-TD leaders down to ~31)
      if (fieldPosition >= 90 && fieldPosition < 95 && Math.random() < 0.52) {
        yards = 100 - fieldPosition;
      }
      // Goal line boost: inside the 5, very high chance of scoring (0.65→0.72)
      if (fieldPosition >= 95 && Math.random() < 0.72) {
        yards = 100 - fieldPosition; // score!
      }

      const newPos = fieldPosition + yards;
      const td = newPos >= 100;
      if (td) yards = 100 - fieldPosition;

      const tackler = allDefenders.length > 0
        ? weightedPick(allDefenders, allDefenders.map(d => {
            // Position-based tackle distribution: LB ~40%, S ~20%, CB ~20%, DL ~20%
            const posWeight = d.position === 'LB' ? 2.2 : d.position === 'S' ? 1.8 : d.position === 'CB' ? 1.4 : 1.0;
            const ovrFactor = Math.max(0.1, d.ratings.overall / 80); // low-OVR players rarely make tackles
            return posWeight * (d.ratings.tackling / 70) * ovrFactor;
          }))
        : null;

      // Fumble after the catch — the tackler punches it out.
      const fumbled = !td && Math.random() < catchFumbleLossChance(target);
      const kept = !td && !fumbled && Math.random() < catchFumbleLossChance(target);
      return {
        type: 'pass', yards, touchdown: td, turnover: fumbled, fumbleKept: kept,
        passer: qb, receiver: target, tackler: tackler ?? undefined,
      };
    } else {
      // Incomplete pass — defender gets a pass deflection ~40% of the time
      const pd = coverageDefender && Math.random() < 0.40 ? coverageDefender : undefined;
      return {
        type: 'pass', yards: 0, touchdown: false, turnover: false,
        passer: qb, receiver: target, passDefender: pd,
      };
    }
  } else if (rbs.length > 0) {
    // ── Rush play ──
    // ~10% of rush plays are QB scrambles/designed runs (NFL avg ~3-5 QB carries/game)
    const qbScramble = qb && Math.random() < 0.10;
    const rushPool = qbScramble ? [qb, ...rbs] : rbs;
    // RB rotation tuned to NFL workhorse distribution: RB1 ~62%, RB2 ~22%,
    // RB3 ~11%, RB4+ ~5%. The old weights (3.5/2.0/1.0/0.5) capped even an
    // elite back at ~50% of his team's carries, compressing the league-wide
    // rushing leaderboard ~40% below NFL reality. Bumped RB1 weight to 5.5
    // so true workhorses (Henry, CMC, Saquon, Taylor) can lead a team in
    // carries at NFL volume. QB scramble pool weight dropped from 3 to 1.5
    // — the old weight was over-representing QB scrambles vs the intended
    // ~10% scramble rate, double-counting against RB volume.
    const rushWeights = rushPool.map((r, i) => {
      if (qbScramble && i === 0) return 1.5 * (r.ratings.speed / 70);
      const rbIdx = qbScramble ? i - 1 : i;
      const starterBonus = rbIdx === 0 ? 4.5 : rbIdx === 1 ? 2.0 : rbIdx === 2 ? 1.0 : 0.5;
      return starterBonus * (r.ratings.carrying / 70);
    });
    const rusher = weightedPick(rushPool, rushWeights);

    const defRushPower = [...dls, ...lbs].length > 0
      ? [...dls, ...lbs].reduce((s, p) => s + p.ratings.tackling + p.ratings.strength * 0.5, 0) / [...dls, ...lbs].length
      : 50;
    const rushSkill = rusher.ratings.carrying * 0.5 + rusher.ratings.speed * 0.3 + rusher.ratings.agility * 0.2;
    // olPower is avg(blocking*1.2 + strength) — typically 130–175, not 60–100.
    // Scaled to 1.8 to match actual olPower range. At 2.2 this was adding ~2.1 yds/carry
    // for avg teams (should be ~1.4). Combined with possessions revert and RB1 weight
    // cut this brings season leaders from ~2,250 yds down to ~1,450-1,650 (PR #347).
    const olBonus = (olPower - 60) / 100 * 1.8;

    // Tuned for NFL realism: avg ~4.0-4.3 yds/carry, top RB ~1,200-1,400 yds
    // Compressed rushRatingMult (0.9-1.17) vs original (0.7-1.4) to keep
    // the gap between elite and average backs reasonable.
    const rushRatingMult = 0.9 + (rusher.ratings.carrying / 100) * 0.3;
    const rushRedZoneBonus = fieldPosition >= 80 ? 0.5 : 0;
    let yards = Math.round(
      ((rushSkill - defRushPower) / 42 + 3.2 + (Math.random() * 2.4 - 0.7) + olBonus + rushRedZoneBonus) * rushRatingMult,
    );

    // Big rush chance (~1.5%) — breakaway runs
    if (Math.random() < 0.007 + (rusher.ratings.speed / 100) * 0.010) {
      yards += 7 + Math.floor(Math.random() * 10);
    }

    // Negative play chance (~12% of rushes go for loss). Tuned down from 17%
    // — users felt the run game was too punishing (#football-strategy, #general).
    const isNegative = Math.random() < 0.12;
    if (isNegative) {
      yards = -(1 + Math.floor(Math.random() * 4));
    }

    // Fumble check — rivalry games are more physical
    const fumbleChance = clamp(0.015 - (rusher.ratings.carrying / 100) * 0.008 + rivalryIntensity / 5000, 0.003, 0.025);
    const rbKept = Math.random() < fumbleChance;   // ...and one the offense falls on
    if (Math.random() < fumbleChance) {
      const tackler = allDefenders.length > 0
        ? weightedPick(allDefenders, allDefenders.map(d => {
            const posWeight = d.position === 'LB' ? 3.5 : d.position === 'DL' ? 1.2 : d.position === 'S' ? 1.5 : 1.0;
            const ovrFactor = Math.max(0.1, d.ratings.overall / 80);
            return posWeight * (d.ratings.tackling / 70) * ovrFactor;
          }))
        : null;
      return {
        type: 'rush', yards: Math.max(0, yards), touchdown: false, turnover: true,
        rusher, tackler: tackler ?? undefined,
      };
    }

    // Inside the 20: chance of breaking one to the house
    if (fieldPosition >= 80 && fieldPosition < 90 && yards >= 4 && Math.random() < 0.12) {
      yards = 100 - fieldPosition;
    }
    // Inside the 10: strong TD chance on positive runs
    if (fieldPosition >= 90 && fieldPosition < 95 && yards > 0 && Math.random() < 0.40) {
      yards = 100 - fieldPosition;
    }
    // Goal line rush boost: inside the 5, rushing TDs are very common
    if (fieldPosition >= 95 && Math.random() < 0.65) {
      yards = 100 - fieldPosition;
    }
    // Inside the 10: short yardage rushing is more effective
    if (fieldPosition >= 90 && yards > 0) {
      yards = Math.max(yards, Math.round(2 + Math.random() * 4));
    }

    const newPos = fieldPosition + yards;
    const td = newPos >= 100;
    if (td) yards = 100 - fieldPosition;

    const tackler = allDefenders.length > 0
      ? weightedPick(allDefenders, allDefenders.map(d => {
          // Rush tackles: LB ~40%, DL ~25%, S ~20%, CB ~15%
          const posWeight = d.position === 'LB' ? 2.0 : d.position === 'DL' ? 1.6 : d.position === 'S' ? 1.5 : 1.0;
          const ovrFactor = Math.max(0.1, d.ratings.overall / 80); // low-OVR players rarely make tackles
          return posWeight * (d.ratings.tackling / 70) * ovrFactor;
        }))
      : null;

    return {
      type: 'rush', yards: Math.max(-10, yards), touchdown: td, turnover: false, fumbleKept: !td && rbKept,
      rusher, tackler: tackler ?? undefined,
      tackleForLoss: isNegative || yards < 0,
    };
  }

  // Fallback (no eligible players)
  return { type: 'rush', yards: 0, touchdown: false, turnover: false };
}

// ── Drive simulation ────────────────────────────────────────────────────────

interface DriveResult {
  points: number;
  plays: PlayResult[];
  /** True when the offense was tackled/pinned in their own end zone — the
   *  DEFENSE scores 2, not the offense. `points` stays 0 for the offense. */
  safety?: boolean;
  /** True when the drive ended in a turnover the DEFENSE ran back for a touchdown (pick-six, scoop-and-score): the
   *  defense scores 7 (the try is taken as good, like the live engines' return TDs) and a kickoff follows. */
  returnTouchdown?: boolean;
  /** Field position (yards from the offense's own end zone, 0-100) when the
   *  drive ended. The game loop uses this to start the next team's drive from
   *  the spot of a non-punt change of possession (turnover, missed FG, loss on
   *  downs) as `100 - finalFieldPosition`, instead of a fresh ~own 27. */
  finalFieldPosition: number;
}

function simulateDrive(
  offense: Player[],
  defense: Player[],
  mcafeeMode: boolean = false,
  rivalryIntensity: number = 0,
  gamePlan?: GamePlan,
  defGamePlan?: GamePlan,
  /** When provided, the drive starts from this spot (yards from own end zone)
   *  instead of the NFL-average fresh start — used to carry field position over
   *  after a non-punt change of possession. */
  startFieldPosition?: number,
  /** Running score margin (offense − defense) and quarter at the start of the
   *  drive. Used for the late-game 2-point-conversion decision after a TD. */
  scoringContext?: { margin: number; quarter: number },
): DriveResult {
  const plays: PlayResult[] = [];
  let fieldPosition = startFieldPosition !== undefined
    ? Math.max(1, Math.min(99, Math.round(startFieldPosition)))
    : 25 + Math.floor(Math.random() * 12); // NFL avg start ~own 27-30
  let down = 1;
  let yardsToGo = 10;
  const kicker = offense.find(p => p.position === 'K' && playerAvailable(p));

  // Cap at 10 plays — NFL drives average ~5.5 plays, sustained drives ~8-10.
  // Combined with the 25-37 starting field position, drives that sustain to
  // play 10 reach the red zone and can score via the goal-line boost.
  for (let playNum = 0; playNum < 10; playNum++) {
    const play = simulatePlay(offense, defense, down, yardsToGo, fieldPosition, rivalryIntensity, gamePlan, defGamePlan);
    plays.push(play);

    if (play.touchdown) {
      // Late-game 2-point conversion: when the TD leaves the scoring team down
      // by 2 or 5 (any time), or down 8+ in Q4/OT, go for two instead of the
      // automatic PAT — mirrors the goFor2 logic already live in
      // liveCoachEngine.ts + playByPlay.ts. (fishyboi0707, Oct 30: the CPU kept
      // kicking the PAT while trailing by 8 late instead of going for two.)
      if (scoringContext) {
        const diffAfterTd = scoringContext.margin + 6;
        const goFor2 = diffAfterTd === -2 || diffAfterTd === -5 ||
          (diffAfterTd <= -8 && scoringContext.quarter >= 4);
        if (goFor2) {
          const twoPtGood = Math.random() < 0.48; // NFL average ~48%
          return { points: twoPtGood ? 8 : 6, plays, finalFieldPosition: 100 };
        }
      }
      // Extra point
      if (kicker) {
        // Kicker rating now meaningfully moves the XP: a 50-rated kicker sits
        // at the ~94% league baseline, elite legs (99) reach ~99%, weak legs
        // (40) dip toward ~93%. (Previously (kicking/100)*0.04 gave only a
        // ~2pp spread across the whole rating range — rating barely mattered.)
        const xpMade = Math.random() < 0.94 + ((kicker.ratings.kicking - 50) / 50) * 0.05;
        plays.push({
          type: 'fieldGoal', yards: 0, touchdown: false, turnover: false,
          kicker, fieldGoalMade: xpMade,
        });
        return { points: xpMade ? 7 : 6, plays, finalFieldPosition: 100 };
      }
      return { points: 7, plays, finalFieldPosition: 100 };
    }

    if (play.turnover) {
      // A strip-sack or a fumble after the catch changes hands where the ball
      // came out, after the sack loss / the catch-and-run.
      // A pick changes hands where the pass came down (line of scrimmage + air yards).
      const at = play.type === 'interception'
        ? fieldPosition + rollPickAirYards(Math.random() < DEEP_PICK_SHARE ? 'deep' : 'short', 100 - fieldPosition)
        : play.type === 'sack' || play.type === 'pass'
          ? clamp(fieldPosition + play.yards, 1, 99) : fieldPosition;
      // ...and the next drive starts where the RETURN ended (returns.ts, shared with the live engines), not at the spot
      // of the turnover: the return yards used to be dropped, and a pick-six could never be scored.
      const ret = rollReturn(play.type === 'interception' ? 'interception' : 'fumble', at);
      play.returnYards = ret.returnYards;
      if (ret.result === 'touchdown') {
        play.returnTouchdown = true;
        return { points: 0, plays, returnTouchdown: true, finalFieldPosition: 0 };
      }
      return { points: 0, plays, finalFieldPosition: 100 - ret.fieldPos };
    }

    if (play.type === 'sack') {
      fieldPosition = Math.max(1, fieldPosition + play.yards);
      yardsToGo -= play.yards; // sack yards are negative, so this adds
      down++;
    } else {
      fieldPosition = Math.max(1, fieldPosition + play.yards);
      yardsToGo -= play.yards;
    }

    // First down
    if (yardsToGo <= 0) {
      down = 1;
      yardsToGo = Math.min(10, 100 - fieldPosition); // goal-to-go if inside 10
    } else {
      down++;
    }

    // Fourth down decision
    if (down > 4) {
      // Field goal range?
      const fgDistance = 100 - fieldPosition + 17;
      if (fgDistance <= 52 && kicker) {
        const made = Math.random() < fieldGoalMakeProbability(fgDistance, kicker.ratings.kicking);
        plays.push({
          type: 'fieldGoal', yards: fgDistance, touchdown: false, turnover: false,
          kicker, fieldGoalMade: made,
        });
        return { points: made ? 3 : 0, plays, finalFieldPosition: fieldPosition };
      }
      // Punt
      const punter = offense.find(p => p.position === 'P' && playerAvailable(p));
      const pRating = punter?.ratings.kicking ?? 60;
      const puntDist = mcafeeMode && punter
        ? Math.max(25, Math.min(65, Math.round(38 + (pRating - 50) * 0.2 + (Math.random() * 14 - 4))))
        : 35 + Math.floor(Math.random() * 20); // 35-55 yards
      if (punter) {
        plays.push({ type: 'punt', yards: puntDist, touchdown: false, turnover: false, punter, puntYards: puntDist });
      }
      return { points: 0, plays, finalFieldPosition: fieldPosition };
    }

    // Safety — offense tackled/pinned in their own end zone. Previously this
    // just ended the drive with 0 points for everyone, silently dropping the
    // 2 points the DEFENSE should score — the game could never produce a
    // safety, which left every score a sum of only {3,6,7}: no real low/odd
    // totals (2, 5, 8, 9, 11, ...) could ever occur (Tyler report: scores
    // look "weird" / too formulaic).
    if (fieldPosition <= 0) {
      return { points: 0, plays, safety: true, finalFieldPosition: fieldPosition };
    }
  }

  // Ran out of plays (20-play safety valve) — try field goal if in range
  if (kicker) {
    const fgDistance = 100 - fieldPosition + 17;
    if (fgDistance <= 55) {
      const made = Math.random() < fieldGoalMakeProbability(fgDistance, kicker.ratings.kicking);
      plays.push({
        type: 'fieldGoal', yards: fgDistance, touchdown: false, turnover: false,
        kicker, fieldGoalMade: made,
      });
      return { points: made ? 3 : 0, plays, finalFieldPosition: fieldPosition };
    }
  }

  return { points: 0, plays, finalFieldPosition: fieldPosition };
}

// ── Stats helper ────────────────────────────────────────────────────────────

function ensure(
  stats: Record<string, Partial<PlayerStats>>,
  id: string,
): Partial<PlayerStats> {
  if (!stats[id]) stats[id] = { gamesPlayed: 1 };
  return stats[id];
}

// ── Main simulation entry point ─────────────────────────────────────────────

/**
 * Simulates a full game between two teams using play-by-play simulation.
 * Each team gets ~11 possessions. Stats are accumulated from individual plays,
 * so starters naturally dominate stats through weighted play selection.
 *
 * Tuned for realistic pro scores: average ~20-24 points per team.
 * QB season averages: ~3,200-4,200 pass yards, ~25-35 TDs.
 */
export function simulateGame(
  game: GameResult,
  homeRoster: Player[],
  awayRoster: Player[],
  homeCoachBonus: number = 0,
  awayCoachBonus: number = 0,
  rivalryIntensity: number = 0,
  bsMode: boolean = false,
  mcafeeMode: boolean = false,
  /** Optional game plan applied only to the side specified by `userTeamSide`. */
  userGamePlan?: { plan: GamePlan; userTeamSide: 'home' | 'away' },
  /** Optional depth charts so simulatePlay's per-position filters return the
   *  user's intended starter at index 0 instead of whoever was created
   *  first. Without this RB1 vs RB2 carries depend on creation order. */
  homeDepthChart?: Record<string, string[]>,
  awayDepthChart?: Record<string, string[]>,
  /** League rules for the quick sim. Defaults to the NFL set, which is BS Football's behavior unchanged. */
  rules: RuleSet = NFL_RULES,
): GameResult {
  let homeScore = 0;
  let awayScore = 0;
  // 9 possessions per team per game. Reverted from 10 (commit 1b2453d) which
  // compounded with the RB1 weight bump (3.5→5.5, now 4.5) and the olBonus
  // scale fix (2.2→1.8) to produce season rushing leaders ~2,250 yds (yo46363
  // report, July 12). At 9 possessions + 4.5 RB1 weight + 1.8 olBonus the
  // model targets top RB ~1,450-1,650 yds, top QB ~5,200-5,600 yds (PR #347).
  const rule = rules.quickSim;
  const possessions = rule.possessionsPerTeam;

  // BS Mode: Irrational Confidence variance
  const applyIC = (roster: Player[]) => {
    if (!bsMode) return roster;
    return roster.map(p => {
      if (p.personality !== 'irrational_confidence') return p;
      const roll = Math.random();
      let mod = 0;
      if (roll < 0.15) mod = 10; // hero game
      else if (roll < 0.25) mod = -8; // disaster game
      else mod = Math.round((Math.random() - 0.5) * 12); // wider variance
      return { ...p, ratings: { ...p.ratings, overall: Math.max(30, Math.min(99, p.ratings.overall + mod)) } };
    });
  };
  // Scale down players who are "playing through" an injury so every rating
  // read downstream sees the diminished version.
  // Home field (RuleSet): a flat lift to every rating of the home side. 0 leaves the roster untouched.
  const homeEdge = rule.homeFieldRatingBonus;
  const withHomeEdge = (p: Player): Player => {
    if (!homeEdge) return p;
    const r = { ...p.ratings };
    for (const k of Object.keys(r) as (keyof typeof r)[]) r[k] = Math.min(99, r[k] + homeEdge);
    return { ...p, ratings: r };
  };
  // Rating gap (RuleSet): stretch every rating away from the average OVR of the players in this game. 1 leaves the
  // rosters untouched, which is the NFL set.
  const gapScale = rule.ratingGapScale;
  let gapPivot = 0;
  if (gapScale !== 1) {
    let sum = 0, count = 0;
    for (const p of homeRoster) { sum += p.ratings.overall; count++; }
    for (const p of awayRoster) { sum += p.ratings.overall; count++; }
    gapPivot = (count ? sum / count : 0) + rule.ratingGapPivotShift;
  }
  const withGap = (p: Player): Player => {
    if (gapScale === 1) return p;
    const r = { ...p.ratings };
    for (const k of Object.keys(r) as (keyof typeof r)[]) r[k] = Math.max(1, Math.min(99, gapPivot + (r[k] - gapPivot) * gapScale));
    return { ...p, ratings: r };
  };
  const homeScaled = homeRoster.map(scaleForPlayThrough).map(withGap).map(withHomeEdge);
  const awayScaled = awayRoster.map(scaleForPlayThrough).map(withGap);
  // Sort the roster arrays by depth chart per position before any internal
  // filter() runs — that way `filter(p => p.position === 'RB')[0]` returns
  // the user's RB1 rather than whoever happened to be created first. Players
  // not present in the depth chart are appended at the end.
  const orderByDepth = (roster: Player[], dc?: Record<string, string[]>): Player[] => {
    if (!dc) return roster;
    const orderIndex = (p: Player): number => {
      const list = dc[p.position];
      if (!list) return Number.MAX_SAFE_INTEGER;
      const idx = list.indexOf(p.id);
      return idx >= 0 ? idx : Number.MAX_SAFE_INTEGER;
    };
    return [...roster].sort((a, b) => {
      if (a.position !== b.position) return 0; // preserve original cross-position order
      return orderIndex(a) - orderIndex(b);
    });
  };
  const effectiveHomeRoster = orderByDepth(applyIC(homeScaled), homeDepthChart);
  const effectiveAwayRoster = orderByDepth(applyIC(awayScaled), awayDepthChart);

  const allHomePlays: PlayResult[] = [];
  const allAwayPlays: PlayResult[] = [];
  const scoringPlays: ScoringPlay[] = [];

  // Track scoring play index per quarter for timestamp generation
  const quarterScoringIndex: Record<number, number> = {};

  // Helper to build scoring play descriptions
  function describeScoring(drive: DriveResult, offenseTeamId: string, quarter: number, runningAway: number, runningHome: number): { away: number; home: number } {
    if (drive.points === 0) return { away: runningAway, home: runningHome };

    const plays = drive.plays;
    // Find the scoring play
    const tdPlay = plays.find(p => p.touchdown);
    const fgPlay = plays.find(p => p.type === 'fieldGoal' && p.fieldGoalMade && !plays.find(pp => pp.touchdown && plays.indexOf(pp) < plays.indexOf(p)));

    const isHome = offenseTeamId === game.homeTeamId;
    let desc = '';
    let pts = drive.points;

    if (tdPlay) {
      if (tdPlay.type === 'pass' && tdPlay.passer && tdPlay.receiver) {
        desc = `${tdPlay.passer.firstName[0]}. ${tdPlay.passer.lastName} ${tdPlay.yards} yd pass to ${tdPlay.receiver.firstName[0]}. ${tdPlay.receiver.lastName}`;
      } else if (tdPlay.type === 'rush' && tdPlay.rusher) {
        desc = `${tdPlay.rusher.firstName[0]}. ${tdPlay.rusher.lastName} ${tdPlay.yards} yd rush`;
      } else {
        desc = `${tdPlay.yards} yd touchdown`;
      }
      desc += ` (${pts === 8 ? '2-PT good' : pts === 7 ? 'XP good' : 'XP missed'})`;
    } else if (fgPlay && fgPlay.kicker) {
      desc = fgPlay.yards > 0
        ? `${fgPlay.kicker.firstName[0]}. ${fgPlay.kicker.lastName} ${fgPlay.yards}-yard field goal`
        : `${fgPlay.kicker.firstName[0]}. ${fgPlay.kicker.lastName} field goal`;
      pts = 3;
    } else {
      desc = `${pts} points`;
    }

    if (isHome) {
      runningHome += pts;
    } else {
      runningAway += pts;
    }

    // Generate timestamp: distribute scoring plays within the quarter
    // Each quarter has 15:00 of game time. Scoring plays happen at roughly random times.
    quarterScoringIndex[quarter] = (quarterScoringIndex[quarter] ?? 0) + 1;
    const idx = quarterScoringIndex[quarter];
    const minutesBase = quarter <= 4 ? 15 : 10; // OT is 10 min
    const minutesLeft = Math.max(0, minutesBase - Math.floor(idx * (minutesBase / 5) + Math.random() * 3));
    const secondsLeft = Math.floor(Math.random() * 60);
    const timeLeft = `${minutesLeft}:${secondsLeft.toString().padStart(2, '0')}`;

    scoringPlays.push({
      quarter,
      timeLeft,
      teamId: offenseTeamId,
      points: pts,
      description: desc,
      score: [runningAway, runningHome],
    });

    return { away: runningAway, home: runningHome };
  }

  /** Record a safety — 2 points to the team on DEFENSE (i.e. NOT the team
   *  that was pinned in its own end zone). */
  function recordSafety(defenseTeamId: string, quarter: number, runningAway: number, runningHome: number, points = 2, description = 'Safety'): { away: number; home: number } {
    const isHomeDefense = defenseTeamId === game.homeTeamId;
    const runAway = isHomeDefense ? runningAway : runningAway + points;
    const runHome = isHomeDefense ? runningHome + points : runningHome;

    quarterScoringIndex[quarter] = (quarterScoringIndex[quarter] ?? 0) + 1;
    const idx = quarterScoringIndex[quarter];
    const minutesBase = quarter <= 4 ? 15 : 10;
    const minutesLeft = Math.max(0, minutesBase - Math.floor(idx * (minutesBase / 5) + Math.random() * 3));
    const secondsLeft = Math.floor(Math.random() * 60);
    const timeLeft = `${minutesLeft}:${secondsLeft.toString().padStart(2, '0')}`;

    scoringPlays.push({
      quarter,
      timeLeft,
      teamId: defenseTeamId,
      points,
      description,
      score: [runAway, runHome],
    });

    return { away: runAway, home: runHome };
  }

  /** The scoring-summary line for a turnover the defense ran back (the drive's last play). */
  function describeReturnTouchdown(drive: DriveResult): string {
    const play = drive.plays[drive.plays.length - 1];
    const yds = play?.returnYards ?? 0;
    const by = play?.type === 'interception' && play.interceptor ? `${play.interceptor.firstName[0]}. ${play.interceptor.lastName} ` : '';
    return `${by}${yds} yd ${play?.type === 'interception' ? 'interception' : 'fumble'} return (XP good)`;
  }

  let runAway = 0;
  let runHome = 0;

  // Field position carried to the next team's drive after a non-punt change of
  // possession (turnover, missed FG, loss on downs): the next offense starts at
  // `100 - finalFieldPosition` (the spot of the stop) instead of a fresh ~own 27.
  // A scoring drive (kickoff follows), a safety (free kick), or a punt (net
  // return ≈ the fresh start) all reset to undefined => NFL-average fresh start.
  let nextStart: number | undefined = undefined;
  const carryOver = (drive: DriveResult): number | undefined => {
    if (drive.points !== 0 || drive.safety || drive.returnTouchdown) return undefined;
    const last = drive.plays[drive.plays.length - 1];
    if (last && last.type === 'punt') return undefined;
    return Math.max(1, Math.min(99, 100 - drive.finalFieldPosition));
  };

  for (let i = 0; i < possessions; i++) {
    // Quarter assignment: distribute possessions across 4 quarters
    const quarter = Math.min(4, Math.floor(i / (possessions / 4)) + 1);

    // Blowout auto-rest: in Q4 (last ~2 possessions), if a team leads by 21+,
    // rest their starters by reducing OVR (simulates backups playing).
    // This reduces injury risk to key players in garbage time.
    const isLateGame = quarter === 4;
    const rest = rule.blowoutRest;
    const homeBlowout = isLateGame && !!rest && (homeScore - awayScore) >= rest.lead;
    const awayBlowout = isLateGame && !!rest && (awayScore - homeScore) >= rest.lead;
    const restStarters = (roster: Player[], isBlowout: boolean) => {
      if (!isBlowout) return roster;
      return roster.map(p => {
        // Top players (OVR 70+) get benched — reduce their effective OVR
        // This simulates backups playing, which naturally produces fewer stats for starters
        if (rest && p.ratings.overall >= rest.minOverall) {
          return { ...p, ratings: { ...p.ratings, overall: Math.round(p.ratings.overall * rest.overallScale) } };
        }
        return p;
      });
    };

    // Home offense drives — scoring fatigue: teams with big leads run the clock.
    // The user's gameplan applies to both sides of the ball — their offense
    // uses the offensive sliders, their defense uses the defensive sliders.
    const homePlan = userGamePlan?.userTeamSide === 'home' ? userGamePlan.plan : undefined;
    const awayDefPlan = userGamePlan?.userTeamSide === 'away' ? userGamePlan.plan : undefined;
    const homeDrive = simulateDrive(restStarters(effectiveHomeRoster, homeBlowout), restStarters(effectiveAwayRoster, awayBlowout), mcafeeMode, rivalryIntensity, homePlan, awayDefPlan, nextStart, { margin: homeScore - awayScore, quarter });
    nextStart = carryOver(homeDrive);
    const homeStall = scoringStallChance(rule.scoringStall, homeScore, homeScore - awayScore);
    const homePoints = homeStall > 0 && Math.random() < homeStall ? 0 : homeDrive.points;
    homeScore += homePoints;
    allHomePlays.push(...homeDrive.plays);
    if (homeDrive.safety) {
      awayScore += 2;
      const afterSafety = recordSafety(game.awayTeamId, quarter, runAway, runHome);
      runAway = afterSafety.away;
      runHome = afterSafety.home;
    } else if (homeDrive.returnTouchdown) {
      // Pick-six / scoop-and-score: the DEFENSE scores, then kicks off.
      awayScore += 7;
      const afterReturn = recordSafety(game.awayTeamId, quarter, runAway, runHome, 7, describeReturnTouchdown(homeDrive));
      runAway = afterReturn.away;
      runHome = afterReturn.home;
    } else {
      const afterHome = describeScoring({ ...homeDrive, points: homePoints }, game.homeTeamId, quarter, runAway, runHome);
      runAway = afterHome.away;
      runHome = afterHome.home;
    }

    // Away offense drives — same scoring fatigue
    const awayPlan = userGamePlan?.userTeamSide === 'away' ? userGamePlan.plan : undefined;
    const homeDefPlan = userGamePlan?.userTeamSide === 'home' ? userGamePlan.plan : undefined;
    const awayDrive = simulateDrive(restStarters(effectiveAwayRoster, awayBlowout), restStarters(effectiveHomeRoster, homeBlowout), mcafeeMode, rivalryIntensity, awayPlan, homeDefPlan, nextStart, { margin: awayScore - homeScore, quarter });
    nextStart = carryOver(awayDrive);
    const awayStall = scoringStallChance(rule.scoringStall, awayScore, awayScore - homeScore);
    const awayPoints = awayStall > 0 && Math.random() < awayStall ? 0 : awayDrive.points;
    awayScore += awayPoints;
    allAwayPlays.push(...awayDrive.plays);
    if (awayDrive.safety) {
      homeScore += 2;
      const afterSafety = recordSafety(game.homeTeamId, quarter, runAway, runHome);
      runAway = afterSafety.away;
      runHome = afterSafety.home;
    } else if (awayDrive.returnTouchdown) {
      // Pick-six / scoop-and-score: the DEFENSE scores, then kicks off.
      homeScore += 7;
      const afterReturn = recordSafety(game.homeTeamId, quarter, runAway, runHome, 7, describeReturnTouchdown(awayDrive));
      runAway = afterReturn.away;
      runHome = afterReturn.home;
    } else {
      const afterAway = describeScoring({ ...awayDrive, points: awayPoints }, game.awayTeamId, quarter, runAway, runHome);
      runAway = afterAway.away;
      runHome = afterAway.home;
    }
  }

  // Break ties with OT — rare chance of a tie (~1.5% of all games, ~15% of games that go to OT)
  if (homeScore === awayScore) {
    const tieRoll = Math.random();
    if (tieRoll < rule.regulationTieChance && game.week <= rule.tiesThroughWeek) {
      // Regular season tie — OT expires with no score
      scoringPlays.push({
        quarter: 5,
        timeLeft: '0:00',
        teamId: game.homeTeamId,
        points: 0,
        description: 'OT ends in a tie',
        score: [runAway, runHome],
      });
    } else {
      // OT winner
      const homeWinsOT = Math.random() < 0.55;
      if (homeWinsOT) {
        homeScore += 3;
        runHome += 3;
      } else {
        awayScore += 3;
        runAway += 3;
      }
      const otMinutes = Math.floor(Math.random() * 8) + 1;
      const otSeconds = Math.floor(Math.random() * 60);
      const otWinnerRoster = homeWinsOT ? effectiveHomeRoster : effectiveAwayRoster;
      const otKicker = otWinnerRoster.find(p => p.position === 'K' && playerAvailable(p));
      const otFgDist = 20 + Math.floor(Math.random() * 30); // 20-49 yard FG
      const otKickerName = otKicker ? `${otKicker.firstName[0]}. ${otKicker.lastName}` : 'Kicker';
      scoringPlays.push({
        quarter: 5,
        timeLeft: `${otMinutes}:${otSeconds.toString().padStart(2, '0')}`,
        teamId: homeWinsOT ? game.homeTeamId : game.awayTeamId,
        points: 3,
        description: `${otKickerName} ${otFgDist}-yard field goal`,
        score: [runAway, runHome],
      });
    }
  }

  // Accumulate stats — one pass per team over their relevant plays.
  // Home offense plays: home players get offensive stats, away players get defensive stats.
  // Away offense plays: away players get offensive stats, home players get defensive stats.
  const homeIds = new Set(homeRoster.map(p => p.id));
  const awayIds = new Set(awayRoster.map(p => p.id));
  const playerStats: Record<string, Partial<PlayerStats>> = {};

  function addPlayStats(plays: PlayResult[], rosterIds: Set<string>, rosterList: Player[]) {
    // Process play-by-play, only counting stats for players on this roster
    for (const play of plays) {
      if (play.type === 'pass') {
        if (play.passer && rosterIds.has(play.passer.id)) {
          const s = ensure(playerStats, play.passer.id);
          s.passAttempts = (s.passAttempts ?? 0) + 1;
          if (play.yards > 0 || play.touchdown) {
            s.passCompletions = (s.passCompletions ?? 0) + 1;
            s.passYards = (s.passYards ?? 0) + play.yards;
            if (play.touchdown) s.passTDs = (s.passTDs ?? 0) + 1;
          }
          // Track pass blocks for OL
          for (const p of rosterList) {
            if (p.position === 'OL' && playerAvailable(p)) {
              ensure(playerStats, p.id).passBlocks = (ensure(playerStats, p.id).passBlocks ?? 0) + 1;
            }
          }
        }
        if (play.receiver && rosterIds.has(play.receiver.id) && (play.yards > 0 || play.touchdown)) {
          const s = ensure(playerStats, play.receiver.id);
          s.targets = (s.targets ?? 0) + 1;
          s.receptions = (s.receptions ?? 0) + 1;
          s.receivingYards = (s.receivingYards ?? 0) + play.yards;
          if (play.touchdown) s.receivingTDs = (s.receivingTDs ?? 0) + 1;
          if (play.turnover || play.fumbleKept) s.fumbles = (s.fumbles ?? 0) + 1;
        } else if (play.receiver && rosterIds.has(play.receiver.id)) {
          const s = ensure(playerStats, play.receiver.id);
          s.targets = (s.targets ?? 0) + 1;
        }
        if (play.tackler && rosterIds.has(play.tackler.id) && Math.random() > 0.20) {
          // ~65% of tackles are credited as solo (rest are assisted / team tackles)
          const s = ensure(playerStats, play.tackler.id);
          s.tackles = (s.tackles ?? 0) + 1;
        }
        if (play.turnover && play.tackler && rosterIds.has(play.tackler.id)) {
          const s = ensure(playerStats, play.tackler.id);
          s.forcedFumbles = (s.forcedFumbles ?? 0) + 1;
        }
        // Pass deflection on incomplete pass
        if (play.passDefender && rosterIds.has(play.passDefender.id)) {
          const s = ensure(playerStats, play.passDefender.id);
          s.passDeflections = (s.passDeflections ?? 0) + 1;
        }
      }
      if (play.type === 'rush') {
        if (play.rusher && rosterIds.has(play.rusher.id)) {
          const s = ensure(playerStats, play.rusher.id);
          s.rushAttempts = (s.rushAttempts ?? 0) + 1;
          s.rushYards = (s.rushYards ?? 0) + play.yards;
          if (play.touchdown) s.rushTDs = (s.rushTDs ?? 0) + 1;
          if (play.turnover || play.fumbleKept) s.fumbles = (s.fumbles ?? 0) + 1;
        }
        if (play.tackler && rosterIds.has(play.tackler.id) && Math.random() > 0.20) {
          const s = ensure(playerStats, play.tackler.id);
          s.tackles = (s.tackles ?? 0) + 1;
          if (play.tackleForLoss) s.tacklesForLoss = (s.tacklesForLoss ?? 0) + 1;
          if (play.turnover) s.forcedFumbles = (s.forcedFumbles ?? 0) + 1;
        }
      }
      if (play.type === 'sack') {
        if (play.sacker && rosterIds.has(play.sacker.id)) {
          const s = ensure(playerStats, play.sacker.id);
          s.sacks = (s.sacks ?? 0) + 1;
          s.tackles = (s.tackles ?? 0) + 1;
          s.tacklesForLoss = (s.tacklesForLoss ?? 0) + 1;
          if (play.turnover) s.forcedFumbles = (s.forcedFumbles ?? 0) + 1;
        }
        if ((play.turnover || play.fumbleKept) && play.passer && rosterIds.has(play.passer.id)) {
          const s = ensure(playerStats, play.passer.id);
          s.fumbles = (s.fumbles ?? 0) + 1;
        }
        // Charge sacksAllowed to one of the 5 starting OL (weighted by inverse blocking)
        // and passBlocks to the starting 5 OL on the passer's team
        if (play.passer && rosterIds.has(play.passer.id)) {
          const olPlayers = rosterList
            .filter(p => p.position === 'OL' && playerAvailable(p))
            .slice(0, 5); // Only the 5 starters
          if (olPlayers.length > 0) {
            // Assign sack to one starting OL (worse blockers more likely to be blamed)
            const sackWeights = olPlayers.map(p => Math.max(1, 100 - p.ratings.blocking));
            const blamed = weightedPick(olPlayers, sackWeights);
            ensure(playerStats, blamed.id).sacksAllowed = (ensure(playerStats, blamed.id).sacksAllowed ?? 0) + 1;
          }
          for (const p of olPlayers) {
            ensure(playerStats, p.id).passBlocks = (ensure(playerStats, p.id).passBlocks ?? 0) + 1;
          }
        }
      }
      if (play.type === 'interception') {
        if (play.passer && rosterIds.has(play.passer.id)) {
          const s = ensure(playerStats, play.passer.id);
          s.passAttempts = (s.passAttempts ?? 0) + 1;
          s.interceptions = (s.interceptions ?? 0) + 1;
        }
        if (play.interceptor && rosterIds.has(play.interceptor.id)) {
          const s = ensure(playerStats, play.interceptor.id);
          s.defensiveINTs = (s.defensiveINTs ?? 0) + 1;
        }
      }
      if (play.type === 'fieldGoal') {
        if (play.kicker && rosterIds.has(play.kicker.id) && play.fieldGoalMade !== undefined) {
          const s = ensure(playerStats, play.kicker.id);
          const idx = plays.indexOf(play);
          const prevPlay = idx > 0 ? plays[idx - 1] : null;
          if (prevPlay?.touchdown) {
            s.extraPointAttempts = (s.extraPointAttempts ?? 0) + 1;
            if (play.fieldGoalMade) s.extraPointsMade = (s.extraPointsMade ?? 0) + 1;
          } else {
            s.fieldGoalAttempts = (s.fieldGoalAttempts ?? 0) + 1;
            if (play.fieldGoalMade) s.fieldGoalsMade = (s.fieldGoalsMade ?? 0) + 1;
          }
        }
      }
      // Punt stats
      if (play.type === 'punt' && play.punter) {
        const s = ensure(playerStats, play.punter.id);
        s.puntAttempts = (s.puntAttempts ?? 0) + 1;
        s.puntYards = (s.puntYards ?? 0) + (play.puntYards ?? 0);
      }
    }
    // Count snaps: each play credits snaps to the key participants
    for (const play of plays) {
      const participants = [play.passer, play.rusher, play.receiver, play.tackler, play.sacker, play.interceptor, play.passDefender, play.kicker, play.punter].filter(Boolean);
      for (const p of participants) {
        if (p && rosterIds.has(p.id)) {
          ensure(playerStats, p.id).snaps = (ensure(playerStats, p.id).snaps ?? 0) + 1;
        }
      }
      // OL get a snap for every offensive play
      if (play.type === 'pass' || play.type === 'rush' || play.type === 'sack') {
        for (const p of rosterList) {
          if (p.position === 'OL' && playerAvailable(p) && rosterIds.has(p.id)) {
            ensure(playerStats, p.id).snaps = (ensure(playerStats, p.id).snaps ?? 0) + 1;
          }
        }
      }
    }
    // Mark gamesPlayed for all healthy roster players
    for (const p of rosterList) {
      if (playerAvailable(p)) {
        ensure(playerStats, p.id).gamesPlayed = 1;
      }
    }
  }

  // Home team: offensive stats from home plays + defensive stats from away plays
  addPlayStats(allHomePlays, homeIds, homeRoster);
  addPlayStats(allAwayPlays, homeIds, homeRoster);
  // Away team: offensive stats from away plays + defensive stats from home plays
  addPlayStats(allAwayPlays, awayIds, awayRoster);
  addPlayStats(allHomePlays, awayIds, awayRoster);

  // Telemetry sink: no-op unless the store has set it up (devPanels on).
  const homeOvr = meanStarterOvr(homeRoster);
  const awayOvr = meanStarterOvr(awayRoster);
  const ovrDelta = homeOvr - awayOvr;
  const scoreDelta = homeScore - awayScore;
  const homeWon = scoreDelta > 0;
  const upset = Math.abs(ovrDelta) >= 4 && ((ovrDelta > 0) !== homeWon);
  pushSimTelemetryRecord({
    gameId: game.id,
    week: game.week,
    season: game.season,
    homeTeam: game.homeTeamId,
    awayTeam: game.awayTeamId,
    homeOvr,
    awayOvr,
    ovrDelta,
    homeScore,
    awayScore,
    scoreDelta,
    simMode: 'fast',
    upset,
    createdAt: Date.now(),
  });

  return {
    ...game,
    homeScore,
    awayScore,
    played: true,
    playerStats,
    scoringPlays,
  };
}
