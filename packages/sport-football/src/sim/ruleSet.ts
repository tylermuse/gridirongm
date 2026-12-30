/**
 * RuleSet: the numbers that differ between leagues playing the same game.
 *
 * NFL_RULES reproduces BS Football exactly: every value below was a constant
 * inside the engine, lifted out unchanged. The seeded snapshot
 * (tests/unit/simSnapshot.test.ts) holds that. Pass nothing and you get it.
 *
 * COLLEGE_RULES is BS College Football's set. Its values were tuned against
 * tests/college/ruleSetCalibration.test.ts; change them there first.
 *
 * Only the quick sim (simulateGame) reads a RuleSet so far. The live engines
 * (simulatePlayByPlay, the Live Coach engine) still play by NFL rules.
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
}

export interface RuleSet {
  id: string;
  quickSim: QuickSimRules;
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
  },
};

/**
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
  },
};

/** The chance a team's scoring drive is wiped out, given its points and lead before the drive. */
export function scoringStallChance(tiers: ScoringStallTier[], points: number, lead: number): number {
  for (const t of tiers) {
    if (points >= t.minPoints && (t.minLead === undefined || lead >= t.minLead)) return t.chance;
  }
  return 0;
}
