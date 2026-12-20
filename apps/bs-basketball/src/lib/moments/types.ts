/**
 * Big Moments for BS Hoops: the things worth stopping a sim for, for the
 * user's team only. Detection is in ./detect.ts, the per-sim limits in
 * ./limit.ts, the card in components/moments/MomentQueue.tsx.
 */

export type HoopsMomentKind = 'champion' | 'clinch' | 'seriesWin' | 'streak' | 'summary';

/** Lowest to highest. A top seed is also a playoff spot, which is also a play-in spot. */
export type ClinchLevel = 'playIn' | 'playoff' | 'topSeed';

/** How much was simmed in one action: a day, about a week, or a long stretch. */
export type SimScope = 'day' | 'week' | 'long';

export interface HoopsMoment {
  /**
   * Stable for what happened, so a save remembers it: `clinch-playoff-2027`,
   * `streak-7-2027-d61`, `series-E-R1-2-2027`, `champion-2027`.
   */
  id: string;
  kind: HoopsMomentKind;
  season: number;
  /** Day of the season it happened on. Playoff moments sort after every regular-season day. */
  day: number;
  /** Series wins and titles. The per-sim limits never drop these. */
  playoff: boolean;
  /** The user's team, for the card's colour strip and icon. */
  teamId: string;
  /** Short kind name for the card's strip: "Clinched", "Win streak". */
  label: string;
  headline: string;
  detail: string;
  /** Optional second line: the record, the next opponent. */
  note?: string;
  /** One line for the long-sim summary card: "Clinched a playoff spot". */
  short: string;
  clinchLevel?: ClinchLevel;
  /** Wins in a row, for 'streak'. */
  streak?: number;
  /** For 'summary': one line per milestone reached. */
  lines?: string[];
  confetti?: boolean;
}
