/**
 * RuleSet: the numbers that differ between leagues playing the same game.
 *
 * NFL_RULES is BS Football: the values below were constants inside the engine,
 * lifted out unchanged (passRush has been retuned since). The seeded snapshot
 * (tests/unit/simSnapshot.test.ts) holds that. Pass nothing and you get it.
 *
 * COLLEGE_RULES is BS College Football's set. Its values were tuned against
 * tests/college/ruleSetCalibration.test.ts; change them there first.
 *
 * `quickSim` is read by simulateGame. `live` is read by the two live engines
 * (simulatePlayByPlay and the Live Coach engine).
 */

/** Once a team has this many points (and, if set, this big a lead), each later scoring drive is wiped out with this chance. */
export interface ScoringStallTier {
  minPoints: number;
  minLead?: number;
  chance: number;
}

export interface QuickSimRules {
  /** Drives each team gets in regulation. */
  possessionsPerTeam: number;
  /** Rating points added to every rating of every home player for the game. 0 = no home-field edge. */
  homeFieldRatingBonus: number;
  /** How much the gap between better and worse players counts. Every rating is moved away from the average OVR of the
   *  players in the game by this factor: 1 leaves ratings as they are, 1.3 makes a 10-point gap play like 13. */
  ratingGapScale: number;
  /** Added to that average before stretching. Stretching alone lifts scoring (good offenses gain more than bad ones lose);
   *  a pivot above the average pulls everyone down a little to cancel it. Ignored when the scale is 1. */
  ratingGapPivotShift: number;
  /** Chance a game tied after regulation stays a tie. 0 = overtime always produces a winner. */
  regulationTieChance: number;
  /** Ties can only stand through this week (playoff weeks come after it). */
  tiesThroughWeek: number;
  /** Fourth-quarter rest: when a team leads by `lead`, players on either side rated `minOverall` or better
   *  count for `overallScale` of their OVR when the sim picks who made a play, so backups take the
   *  garbage-time stats. It does not change the score. null = starters play to the end. */
  blowoutRest: { lead: number; minOverall: number; overallScale: number } | null;
  /** Checked in order; the first tier a team meets applies. Empty = teams keep scoring. */
  scoringStall: ScoringStallTier[];
  passRush: PassRushRules;
}

/** How often the quick sim's quarterback is sacked, and who gets credit. */
export interface PassRushRules {
  /** Sack chance per dropback when the lines are even, before the blitz slider. */
  base: number;
  /** Floor and ceiling of the sack chance after the matchup and the blitz slider. */
  min: number;
  max: number;
  /** How likely a linebacker is to get the sack, next to 4.0 for a defensive lineman and 0.4 for a defensive back. */
  lbWeight: number;
  /** Exponent on passRush / 70 when picking the sacker. Higher hands more of the sacks to the best rusher. */
  ratingCurve: number;
}

/** Rules the live engines (play-by-play and Live Coach) read. */
export interface LiveRules {
  /** As in the quick sim: rating points added to every rating of every home player. 0 = no home-field edge. */
  homeFieldRatingBonus: number;
  /** As in the quick sim: 1 leaves ratings as they are. */
  ratingGapScale: number;
  ratingGapPivotShift: number;
  /**
   * 'nfl': a timed period that the first score ends (play-by-play) or both teams get the ball in (Live Coach); a
   * regular-season game still tied when it runs out is a tie.
   * 'college': no clock and no kickoff. Each period both teams get the ball at the opponent's 25. A touchdown in the
   * second period must be followed by a two-point try. From the third period on, each team runs one two-point play
   * from the 3. It goes on until a period ends with one team ahead, so there are no ties.
   */
  overtime: 'nfl' | 'college';
  /** A first down stops the clock while this many seconds or fewer remain in a half. 0 = never (NFL). */
  firstDownStopsClockInside: number;
  /** Seconds a first down gives back when it stops the clock: the time the clock would have run while the ball was spotted. */
  firstDownStopSecs: number;
  /** Pace of the play-by-play engine only: the seconds each play takes off the clock are multiplied by this. 1 = NFL
   *  pace. Below 1 the teams snap the ball sooner, so a game has more plays and more points. The Live Coach engine
   *  does not read it: on its own it already scores about 30 a team on the college test league, at any setting here. */
  clockRunoffScale: number;
}

export interface RuleSet {
  id: string;
  quickSim: QuickSimRules;
  live: LiveRules;
}

/** Yard line (from the offense's own goal) a college overtime possession starts at: the opponent's 25. */
export const COLLEGE_OT_START = 75;
/** From this overtime period on, college teams trade single two-point plays. */
export const COLLEGE_OT_SHOOTOUT_PERIOD = 3;

interface Rated { ratings: { overall: number } }
/**
 * The two rating rules, applied to both rosters before a game: the gap stretch (every rating moved away from the
 * average OVR of the players in the game) and then the home lift. With a scale of 1 and a bonus of 0 (the NFL set) it
 * returns the arrays it was given, untouched.
 */
export function applyRatingRules<P extends Rated>(
  home: P[], away: P[], rule: Pick<LiveRules, 'homeFieldRatingBonus' | 'ratingGapScale' | 'ratingGapPivotShift'>,
): { home: P[]; away: P[] } {
  const { homeFieldRatingBonus: edge, ratingGapScale: scale } = rule;
  if (scale === 1 && !edge) return { home, away };
  let sum = 0, count = 0;
  for (const p of home) { sum += p.ratings.overall; count++; }
  for (const p of away) { sum += p.ratings.overall; count++; }
  const pivot = (count ? sum / count : 0) + rule.ratingGapPivotShift;
  const adjust = (p: P, lift: number): P => {
    const r = { ...p.ratings } as Record<string, number>;
    for (const k of Object.keys(r)) {
      if (scale !== 1) r[k] = Math.max(1, Math.min(99, pivot + (r[k] - pivot) * scale));
      if (lift) r[k] = Math.min(99, r[k] + lift);
    }
    return { ...p, ratings: r };
  };
  return { home: home.map(p => adjust(p, edge)), away: away.map(p => adjust(p, 0)) };
}

export const NFL_RULES: RuleSet = {
  id: 'nfl',
  quickSim: {
    possessionsPerTeam: 9,
    homeFieldRatingBonus: 0,
    ratingGapScale: 1,
    ratingGapPivotShift: 0,
    regulationTieChance: 0.15,
    tiesThroughWeek: 18,
    blowoutRest: { lead: 21, minOverall: 70, overallScale: 0.65 },
    scoringStall: [
      { minPoints: 42, chance: 0.7 },
      { minPoints: 35, chance: 0.35 },
      { minPoints: 28, minLead: 21, chance: 0.2 },
    ],
    // Raised Dec 30 2026 (was 21-26 sacks a team, 10-14% of them by LBs). Over 16 simmed seasons: 36-39 sacks per
    // team per 17 games (NFL about 40), LBs 24-29%, the leading DL usually at 15-22 and the leading LB at 8-13.
    // A steeper curve gives the top DL 25+ at this rate.
    passRush: { base: 0.064, min: 0.02, max: 0.13, lbWeight: 3.8, ratingCurve: 1.25 },
  },
  // Every value here is "off": the live engines play exactly as they did before they read a RuleSet.
  live: {
    homeFieldRatingBonus: 0,
    ratingGapScale: 1,
    ratingGapPivotShift: 0,
    overtime: 'nfl',
    firstDownStopsClockInside: 0,
    firstDownStopSecs: 0,
    clockRunoffScale: 1,
  },
};

/**
 * The `live` half is held by tests/college/liveRules.test.ts.
 *
 * Measured on the seeded league in tests/college (138 programs, starting-22 OVR about 55 to 75, 49 dressed):
 * about 27 points per team (nearer 28 on the real rosters), home side +2.5 to 3, no ties, favorites by 7 / 14 / 21 winning 72 / 86 / 92%.
 * The best five programs beat the worst twenty by about 37 and lose 3 to 6% of games against mid-table programs.
 */
export const COLLEGE_RULES: RuleSet = {
  id: 'college',
  quickSim: {
    // 11 gave 29.6 points per team on the same league, over the 26-29 target.
    possessionsPerTeam: 10,
    homeFieldRatingBonus: 2,
    // College rosters differ far more than pro ones, and the best teams should win like it. At 1 the best five
    // beat the worst twenty by 26 and lost 11% to mid-table teams; the target is about 35 and a few percent.
    ratingGapScale: 1.6,
    // Without this the stretch alone lifted scoring to 30 a team.
    ratingGapPivotShift: 16,
    regulationTieChance: 0,
    tiesThroughWeek: 0,
    // Not tuned for college: it moves who gets garbage-time stats, and has no effect on the score.
    blowoutRest: { lead: 21, minOverall: 70, overallScale: 0.65 },
    // The NFL tiers start at 28 points and all but rule out a 50-point game. College teams run it up.
    scoringStall: [
      { minPoints: 56, chance: 0.5 },
      { minPoints: 49, chance: 0.25 },
    ],
    // The values college was calibrated with; the NFL set's Dec 30 2026 raise was not applied here.
    passRush: { base: 0.04, min: 0.015, max: 0.10, lbWeight: 2, ratingCurve: 2 },
  },
  live: {
    homeFieldRatingBonus: 2,
    ratingGapScale: 1.6,
    ratingGapPivotShift: 16,
    overtime: 'college',
    firstDownStopsClockInside: 120,
    firstDownStopSecs: 8,
    // At 1 the play-by-play engine scored 22.2 a team on the college test league against the quick sim's 27, whatever
    // the rating rules were set to; it is tuned to NFL pace. 0.82 gives 26.6 and about a fifth more plays.
    clockRunoffScale: 0.82,
  },
};

/** The chance a team's scoring drive is wiped out, given its points and lead before the drive. */
export function scoringStallChance(tiers: ScoringStallTier[], points: number, lead: number): number {
  for (const t of tiers) {
    if (points >= t.minPoints && (t.minLead === undefined || lead >= t.minLead)) return t.chance;
  }
  return 0;
}
