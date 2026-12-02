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
 * 27.0 points per team, home side +2.8, no ties, favorites by 7 / 14 / 21 winning 69 / 82 / 95%,
 * 2.4% of team scores at 50 or more and none at 60.
 * Known shortfall: the best five programs beat the worst twenty by 27 on average (target near 35) and
 * lose 11% of their games against mid-table programs (target: a few a decade). Nothing in a RuleSet moves
 * that; it needs the sim to reward rating gaps more, which is a balance change of its own.
 */
export const COLLEGE_RULES: RuleSet = {
  id: 'college',
  quickSim: {
    // 11 gave 29.6 points per team on the same league, over the 26-29 target.
    possessionsPerTeam: 10,
    homeFieldRatingBonus: 1.75,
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
