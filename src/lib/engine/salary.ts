/**
 * Shared salary estimation logic.
 * Extracted to its own module to avoid circular dependencies between store.ts and playerGen.ts.
 */
import type { Position, SubPosition } from '@/types';
import { DEFAULT_LEAGUE_SETTINGS } from '@/types';

export const LEAGUE_MINIMUM_SALARY = DEFAULT_LEAGUE_SETTINGS.leagueMinSalary;

// Position multipliers — tuned against 2025-26 NFL market. Sub-position
// overrides (EDGE/DT/OT/OG/C) take priority when available; these values
// serve as fallbacks for players without a resolved sub-position.
//   QB (~$55M) > EDGE (~$42M) > WR/DT (~$32-38M) > OT/CB (~$26-30M) >
//   TE/LB/S/iOL (~$18-22M) > RB (custom curve) > K/P (~$4M/$2.5M hard cap).
const POSITION_SALARY_MULTIPLIER: Partial<Record<Position, number>> = {
  QB: 1.15,
  WR: 0.84,
  DL: 0.78,   // fallback; EDGE/DT sub-position overrides kick in when set
  OL: 0.62,   // fallback; OT/OG/C sub-position overrides kick in when set
  CB: 0.60,   // was 0.45 — McDuffie $31M, top CBs market ~$25-32M
  TE: 0.52,   // was 0.45 — Andrews/Kittle market ~$18-20M
  LB: 0.50,   // was 0.40 — Warner $21M, top LBs ~$18-22M
  S:  0.50,   // was 0.40 — Kerby Joseph $21.5M, top Ss ~$18-22M
  RB: 0.65,
  K:  0.15,
  P:  0.12,
};

/** Sub-position multipliers for interior OL — used by the general curve for OG/C.
 *  EDGE, DT, and OT have their own custom curves and don't use this table. */
const SUB_POSITION_SALARY_MULTIPLIER: Partial<Record<SubPosition, number>> = {
  OG:   0.58,  // guards — T. Smith $24M top; starters $10-18M
  C:    0.55,  // centers — Humphrey $18M top; starters $8-14M
};

/** Hard ceilings (per-year, before cap inflation) by position. Calibrated
 *  against 2025–26 NFL top-paid AAV per Over The Cap (April 2026 research).
 *  Expressed in $M at the $300M base cap — capInflation scales them with
 *  cap growth in later seasons. */
const POSITION_SALARY_CEILING: Partial<Record<Position, number>> = {
  QB: 60,    // Dak Prescott peaked at $60M AAV
  WR: 41,    // Ja'Marr Chase $40.25M top
  DL: 46,    // EDGE top (Parsons $46.5M) — SubPosition override trims DT down
  CB: 32,    // McDuffie $31M top — was 25M (too tight, Tyler flagged)
  OL: 30,    // OT top (Slater $28.5M) — SubPosition override trims OG/C down
  TE: 20,    // Kittle $19.1M top — was 22 (slightly generous)
  LB: 23,    // Warner $21M off-ball top; real market has a big cliff
  S: 25,     // Kyle Hamilton $25.1M top
  RB: 21,    // Barkley $20.6M top
  K: 6,      // K/P handled by their existing explicit caps below
  P: 6,
};

/** Sub-position overrides that take priority over the broad position cap.
 *  Fixes the "all DL = $46M / all OL = $30M" taxonomy problem — interior DL
 *  tops at $32M, OG at $24M, OC at $18M. */
const SUB_POSITION_SALARY_CEILING: Partial<Record<SubPosition, number>> = {
  EDGE: 46,  // Parsons $46.5M
  DT: 32,    // Chris Jones $31.75M
  OT: 30,    // Slater $28.5M — slight cushion
  OG: 24,    // Tyler Smith $24M
  C: 18,     // Creed Humphrey $18M
  // LB/DB/RB sub-positions mostly align to parent position market; no override.
};

/** Resolve the salary multiplier: sub-position wins over broad position when
 *  available (e.g. EDGE uses 0.93, DT uses 0.60, OT uses 0.68). */
function resolveMultiplier(position?: Position, subPosition?: SubPosition): number {
  const subMult = subPosition ? SUB_POSITION_SALARY_MULTIPLIER[subPosition] : undefined;
  if (subMult !== undefined) return subMult;
  return position ? (POSITION_SALARY_MULTIPLIER[position] ?? 1.0) : 1.0;
}

/** Resolve the tighter of the broad Position ceiling and the SubPosition
 *  override. SubPosition wins when set (e.g. an EDGE DL uses $46M, a DT
 *  uses $32M, an OT uses $30M while a C uses $18M). */
function resolveCeiling(position?: Position, subPosition?: SubPosition): number | undefined {
  const subCap = subPosition ? SUB_POSITION_SALARY_CEILING[subPosition] : undefined;
  if (subCap !== undefined) return subCap;
  return position ? POSITION_SALARY_CEILING[position] : undefined;
}

/**
 * Pay by rank (12/30). The salary curves price a rating, and ratings do not hold still: generated draft classes
 * arrive stronger than a real one and young players gain 3-5 OVR a year, so over six seasons the 32nd-best receiver
 * goes from a 64 to a 76 and the 160th-best lineman from a 51 to a 67. Priced as ratings, every one of them is a
 * star and league payroll outruns the cap.
 *
 * So the league records the rating at a few ranks per position when it starts (`base`) and again each season
 * (`now`), and a player is priced at the rating his rank had at the start: the 32nd-best receiver asks for
 * 32nd-best-receiver money whatever the number next to his name has drifted to. With no scale set (a league
 * being created, a test), ratings are priced as they are.
 */
export interface MarketScale {
  /** Season `now` was measured in. */
  season: number;
  teamCount: number;
  /** Rating at each of MARKET_REFERENCE_RANKS when the league started, best first. */
  base: Partial<Record<Position, number[]>>;
  /** The same ranks this season. */
  now: Partial<Record<Position, number[]>>;
}

/** Ranks measured per position in a 32-team league (scaled to the league's size), all within about 1.5x the
 *  starters at the position so a deep practice squad or a thin roster doesn't move them. K and P are not scaled. */
export const MARKET_REFERENCE_RANKS: Partial<Record<Position, number[]>> = {
  QB: [3, 10, 20, 32, 48],
  RB: [3, 10, 20, 32, 64],
  WR: [5, 16, 32, 64, 96, 128],
  TE: [3, 10, 20, 32, 64],
  OL: [5, 32, 64, 112, 160, 208],
  DL: [5, 16, 32, 64, 128, 176],
  LB: [5, 16, 32, 64, 96, 128],
  CB: [5, 16, 32, 64, 96, 112],
  S: [5, 16, 32, 64, 88],
};

/** Rating at each reference rank, per position, among the players given (pass the active rosters). */
export function ratingsAtReferenceRanks(
  players: readonly { position: Position; ratings: { overall: number } }[],
  teamCount: number,
): Partial<Record<Position, number[]>> {
  const byPos = new Map<Position, number[]>();
  for (const p of players) {
    const list = byPos.get(p.position);
    if (list) list.push(p.ratings.overall); else byPos.set(p.position, [p.ratings.overall]);
  }
  const out: Partial<Record<Position, number[]>> = {};
  for (const [pos, ranks] of Object.entries(MARKET_REFERENCE_RANKS) as [Position, number[]][]) {
    const sorted = (byPos.get(pos) ?? []).sort((a, b) => b - a);
    const points: number[] = [];
    for (const rank of ranks) {
      const i = Math.max(1, Math.round((rank * teamCount) / 32)) - 1;
      if (i >= sorted.length) break;
      points.push(sorted[i]);
    }
    if (points.length >= 2) out[pos] = points;
  }
  return out;
}

let marketScale: MarketScale | null = null;
/**
 * Cap growth of the league in play (current cap / the $300M the curves were drawn for). The default for every
 * salary estimate that is not handed a cap: before 12/30 those callers (AI free-agent signings, hold-out and
 * trade-request "underpaid" checks, the franchise tag) priced players against the $300M cap for the life of the
 * league while the cap grew 7% a year. Rating drift hid it; with pay by rank, AI payrolls sank to half the cap.
 */
let leagueCapInflation = 1;

/** Set by the store whenever the league's salary cap changes. */
export function setLeagueCap(cap: number | null | undefined): void {
  leagueCapInflation = cap && cap > 0 ? cap / DEFAULT_LEAGUE_SETTINGS.salaryCap : 1;
}
const currentCapInflation = () => leagueCapInflation;

/** Set by the store whenever the league's scale changes (new league, load, season rollover). */
export function setMarketScale(scale: MarketScale | null | undefined): void {
  marketScale = scale ?? null;
}

/**
 * The rating a player is priced at: his own, moved by however far the ratings at his rank have drifted since the
 * league started. Between two measured ranks the move is interpolated; above the best and below the last it is
 * the move at that end.
 */
export function marketRating(overall: number, position?: Position): number {
  const now = position && marketScale?.now[position];
  const base = position && marketScale?.base[position];
  if (!now || !base) return overall;
  const n = Math.min(now.length, base.length);
  if (n < 2) return overall;
  if (overall >= now[0]) return overall - (now[0] - base[0]);
  if (overall <= now[n - 1]) return overall - (now[n - 1] - base[n - 1]);
  for (let i = 0; i < n - 1; i++) {
    if (overall <= now[i] && overall >= now[i + 1]) {
      if (now[i] === now[i + 1]) return base[i];
      const t = (overall - now[i + 1]) / (now[i] - now[i + 1]);
      return base[i + 1] + t * (base[i] - base[i + 1]);
    }
  }
  return overall;
}

/** Upper bound on what any player can reasonably command given their OVR,
 *  independent of the league's cap space. Prevents the exploit where a team
 *  with tons of cap space signs a 30 OVR scrub to $500M/yr (BmoreOriole
 *  Discord report). Returns the max AAV in $M (pre cap-inflation). */
export function maxReasonableAAV(overall: number, position?: Position, capInflation = currentCapInflation(), subPosition?: SubPosition): number {
  return tierCeiling(marketRating(overall, position), position, capInflation, subPosition);
}

function tierCeiling(overall: number, position?: Position, capInflation = 1.0, subPosition?: SubPosition): number {
  const ovr = Math.max(30, Math.min(99, overall));
  let cap: number;
  if (ovr < 40) cap = 2;        // camp body — never more than 2× minimum
  else if (ovr < 50) cap = 4;   // deep bench
  else if (ovr < 55) cap = 8;   // backup
  else if (ovr < 60) cap = 14;  // low-end starter
  else if (ovr < 65) cap = 20;  // solid starter
  else if (ovr < 70) cap = 26;  // good starter
  else if (ovr < 75) cap = 34;  // above-average — position ceiling starts biting
  else if (ovr < 80) cap = 42;  // Pro Bowl — position ceiling takes over
  else cap = 60;                // elite — position ceiling is the real limit

  // Apply the position hard ceiling too (the tighter of the two wins).
  const posCap = resolveCeiling(position, subPosition);
  if (posCap !== undefined) cap = Math.min(cap, posCap);

  return cap * capInflation;
}

/**
 * Market value by rating, per position: [OVR, $M a year] points, straight lines between them.
 *
 * Calibrated 12/30 against the 2026 NFL roster file by rank: the rating of the Nth-best player at a position is
 * priced at what the Nth-highest-paid player at that position really makes. The curves before this assumed a
 * starter is a 75; in the roster file the 32nd-best corner is a 65, so a starting corner (Joey Porter Jr., 65 OVR)
 * asked for $6M when the 32nd-highest-paid corner makes about $12M. Ratings are not comparable across positions
 * (the 10th-best DT is a 64, the 10th-best EDGE an 84), which is why each position has its own points.
 *
 *            rank 5      rank 16     rank 32     rank 64
 *   WR       83 / $34M   73 / $27M   64 / $17M   56 / $3.5M
 *   CB       83 / $25M   73 / $19M   65 / $12M   58 / $3.5M
 *   EDGE     88 / $40M   76 / $27M   72 / $20M   61 / $5.5M
 *   DT       67 / $23M   59 / $12M   56 / $8M    50 / $3M
 *   OL       85 / $27M   77 / $22M   68 / $18M   61 / $11M
 *   TE       71 / $13M   63 / $9M    55 / $5M    49 / $2M
 *   S        80 / $18M   71 / $13M   63 / $6M    55 / $2M
 *
 * Most points sit about 6% under those figures between 60 and 85 OVR: priced at the full figure, league payroll
 * ran about 5% higher after four simulated seasons and pushed most teams over the cap.
 *
 * CB and LB are the exception (Tyler 12/30: still under real deals). Rank alone underprices their veterans: the
 * file rates many well-paid starters in the high 50s and 60s (Quay Walker 63 / $13.5M, Patrick Queen 69 / $13.7M,
 * Carlton Davis 63 / $18M), so between 55 and 75 these two sit halfway between the rank fit and what veterans
 * (27+) at that rating are really paid: CB 57 / $8.5M, 62 / $10M, 67 / $18.6M; LB 57 / $4.2M, 67 / $10.2M.
 * Position ceilings still apply on top.
 */
type CurvePoints = readonly (readonly [number, number])[];
const MIN = LEAGUE_MINIMUM_SALARY;
const OL_CURVE: CurvePoints = [[40, MIN], [45, 1.1], [50, 1.7], [55, 4.2], [60, 9], [65, 15], [70, 18.5], [75, 20.5], [80, 23.5], [85, 26], [90, 29.5], [99, 30]];
const MARKET_CURVE: Record<string, CurvePoints> = {
  WR: [[40, MIN], [50, 1.3], [55, 2.5], [60, 6.5], [65, 15], [70, 20.5], [75, 25.5], [80, 29], [85, 33], [90, 39], [99, 41]],
  CB: [[40, MIN], [50, 1.5], [55, 3.5], [60, 7], [65, 13], [70, 17.5], [75, 20.5], [80, 23.5], [85, 27.5], [90, 31], [99, 32]],
  TE: [[40, MIN], [45, 1.1], [50, 2.2], [55, 4.5], [60, 7], [65, 10], [70, 12], [75, 14.5], [80, 16.5], [85, 18.5], [99, 20]],
  S: [[40, MIN], [50, 1.3], [55, 1.8], [60, 3.5], [65, 6.5], [70, 11], [75, 14], [80, 17], [85, 20.5], [99, 25]],
  LB: [[40, MIN], [50, 1.4], [55, 2.5], [60, 5], [65, 8.5], [70, 11.5], [75, 14], [80, 17], [85, 20], [99, 23]],
  EDGE: [[40, MIN], [50, 1.3], [55, 2.2], [60, 4.5], [65, 11.5], [70, 17], [75, 23], [80, 27.5], [85, 31], [90, 41], [95, 45], [99, 46]],
  DT: [[40, MIN], [45, 1.2], [50, 3], [55, 6], [60, 12], [65, 17.5], [70, 22], [75, 26.5], [80, 29], [99, 32]],
  // DL with no sub-position: the whole line ranked together.
  DL: [[40, MIN], [50, 1.8], [55, 3.8], [60, 8.5], [65, 13.5], [70, 19], [75, 24.5], [80, 27.5], [85, 31], [90, 41], [95, 45], [99, 46]],
  OL: OL_CURVE,
  OT: OL_CURVE,
};
/** Guards and centers follow the line-wide curve at a discount, under their own ceilings. */
const INTERIOR_OL_SCALE: Partial<Record<SubPosition, number>> = { OG: 0.9, C: 0.8 };
const QB_CURVE: CurvePoints = [[40, MIN], [50, 1.8], [55, 3.2], [60, 5], [65, 8], [70, 14], [75, 26.5], [80, 39.5], [85, 51], [90, 56], [99, 60]];

function interpolate(points: CurvePoints, ovr: number): number {
  if (ovr <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [x1, y1] = points[i];
    if (ovr <= x1) {
      const [x0, y0] = points[i - 1];
      return y0 + ((ovr - x0) / (x1 - x0)) * (y1 - y0);
    }
  }
  return points[points.length - 1][1];
}

function marketCurveFor(position?: Position, subPosition?: SubPosition): { points: CurvePoints; scale: number; ceiling?: number } | undefined {
  if (!position) return undefined;
  const ceiling = resolveCeiling(position, subPosition);
  if (position === 'DL') return { points: MARKET_CURVE[subPosition === 'EDGE' || subPosition === 'DT' ? subPosition : 'DL'], scale: 1, ceiling };
  if (position === 'OL') return { points: OL_CURVE, scale: (subPosition && INTERIOR_OL_SCALE[subPosition]) ?? 1, ceiling };
  const points = MARKET_CURVE[position];
  return points ? { points, scale: 1, ceiling } : undefined;
}

/** Younger players with their prime ahead command a premium; declining ones a discount. */
function ageFactor(age: number): number {
  if (age <= 25) return 1.15;
  if (age <= 27) return 1.05;
  if (age >= 33) return 0.65;
  if (age >= 31) return 0.80;
  if (age >= 29) return 0.90;
  return 1;
}

/**
 * What teams add for upside (potential above overall): $0.15M a point, but never more than 35% of what he is
 * worth today. Uncapped, it was most of a raw depth player's price: a 47 OVR / 65 POT corner got +$2.7M on a
 * $1M base, which is why the 150th-best player at most positions was asking $2-5M against a real $1.1M.
 */
function upsideBonus(salary: number, gap: number): number {
  return Math.min(Math.max(0, gap) * 0.15, salary * 0.35);
}

/** Base cap the salary curve was designed for */
const BASE_CAP = DEFAULT_LEAGUE_SETTINGS.salaryCap; // 300

/** Compute cap inflation factor from the current team salary cap */
export function capInflationFactor(currentCap: number): number {
  return currentCap / BASE_CAP;
}

/**
 * Estimate a player's market salary.
 * @param capInflation  Ratio of a salary cap to the base cap (e.g. 420/300 = 1.4). Defaults to the cap of the
 *                      league in play (setLeagueCap), or 1.0 when there is none.
 * @param subPosition   Optional — enables EDGE vs DT, OT vs OG vs C ceilings.
 */
export function estimateSalary(overall: number, position?: Position, age?: number, potential?: number, capInflation = currentCapInflation(), subPosition?: SubPosition): number {
  // The curve below adds an upside premium on (potential - overall), which is unbounded for raw prospects: a
  // 30 OVR / 46 POT QB priced at $20M on the 1.20 QB coefficient (Tyler 12/28 free-agency screenshot). Whatever
  // the upside, nobody pays more than the OVR tier allows.
  // Priced at the rating his rank had when the league started (marketRating); his upside moves with him.
  const rated = marketRating(overall, position);
  const ceilingRated = potential === undefined ? undefined : potential - (overall - rated);
  const curve = curveSalary(rated, position, age, ceilingRated, capInflation, subPosition);
  const tierCap = Math.round(tierCeiling(rated, position, capInflation, subPosition) * 10) / 10;
  return Math.max(LEAGUE_MINIMUM_SALARY, Math.min(curve, tierCap));
}

function curveSalary(overall: number, position?: Position, age?: number, potential?: number, capInflation = 1.0, subPosition?: SubPosition): number {
  // Piecewise salary curve tuned to pro reality:
  //   40 OVR → league min (~$0.75M)  — practice squad / camp body
  //   50 OVR → ~$2M                  — depth / backup
  //   55 OVR → ~$8M                  — low-end starter
  //   60 OVR → ~$13M                 — solid starter
  //   65 OVR → ~$18M                 — good starter
  //   70 OVR → ~$23M                 — above-average starter
  //   80 OVR → ~$32M                 — All-Pro caliber
  //   90 OVR → ~$44M                 — elite / All-Pro
  //   99 OVR → ~$55M                 — generational
  const ovr = Math.max(40, Math.min(99, overall));
  let baseSalary: number;

  // QBs have the most top-heavy market in the NFL: backups $1-6M, bridge starters $9-15M, and anyone a team
  // commits to as its starter $40M+ (the 10th-highest-paid QB makes $52M). See QB_CURVE.
  if (position === 'QB') {
    baseSalary = interpolate(QB_CURVE, ovr);

    let salary = baseSalary;

    // Age factor — QBs age more gracefully than skill positions
    if (age !== undefined) {
      if (age <= 25) salary *= 1.10;       // Young franchise QB premium
      else if (age >= 38) salary *= 0.70;  // Very late career
      else if (age >= 35) salary *= 0.85;  // Late career
    }

    // Teams pay a ceiling premium for high-upside young QBs. The QB market
    // is the most upside-sensitive in the league — teams routinely extend
    // 70-OVR-but-high-POT rookies (Lawrence, Burrow, Herbert) at $40M+/yr
    // because they're paying for the ceiling, not the snapshot. The previous
    // 0.20 coefficient priced a 71/83 rookie at ~$20M; bumping to 1.20
    // surfaces the upside premium so a 71 OVR / 83 POT rookie QB lands
    // around $30M (still below true franchise extensions, but in the right
    // postal code). Reporter: Tyler 5/4 ~01:40 UTC playtest screenshot —
    // Julian Sayin (QB, 71 OVR, POT 83) market value $20M felt super low.
    if (potential !== undefined && age !== undefined && age <= 27) {
      salary += Math.max(0, potential - overall) * 1.20;
    }

    // Apply $60M ceiling then cap inflation
    salary = Math.min(salary, POSITION_SALARY_CEILING['QB'] ?? 60);
    salary *= capInflation;
    return Math.round(Math.max(LEAGUE_MINIMUM_SALARY, salary) * 10) / 10;
  }

  // RBs have a uniquely depressed market — custom curve
  // Real pro comps: Barkley $20.6M (elite), Henry $15M, Cook $12M,
  // Javonte Williams $8M (good starter), backup ~$1-2M
  if (position === 'RB') {
    if (ovr <= 50) {
      baseSalary = LEAGUE_MINIMUM_SALARY + (ovr - 40) / 10 * 0.5; // $0.75M to $1.25M
    } else if (ovr <= 65) {
      const t = (ovr - 50) / 15;
      baseSalary = 1.25 + t * 3.75;    // $1.25M to $5M
    } else if (ovr <= 80) {
      const t = (ovr - 65) / 15;
      baseSalary = 5.0 + t * 7.0;      // $5M to $12M
    } else {
      const t = (ovr - 80) / 19;
      baseSalary = 12.0 + t * 10.0;    // $12M to $22M
    }
    // Skip position multiplier — already baked into the RB curve
    let salary = baseSalary;

    // Age factor
    if (age !== undefined) {
      if (age <= 25) salary *= 1.10;       // Young RBs get a slight premium
      else if (age >= 30) salary *= 0.70;  // RBs decline fast after 30
      else if (age >= 28) salary *= 0.85;  // Getting old for RB
    }

    // High-potential young RBs command more
    if (potential !== undefined && age !== undefined && age <= 26) {
      salary += Math.max(0, potential - overall) * 0.10;
    }

    salary *= capInflation;
    return Math.round(Math.max(LEAGUE_MINIMUM_SALARY, salary) * 10) / 10;
  }

  // Every other position with a market of its own: priced from MARKET_CURVE.
  const curve = marketCurveFor(position, subPosition);
  if (curve) {
    let salary = interpolate(curve.points, ovr) * curve.scale;
    if (age !== undefined) salary *= ageFactor(age);
    if (potential !== undefined && age !== undefined && age <= 27) {
      salary += upsideBonus(salary, potential - overall);
    }
    if (curve.ceiling !== undefined) salary = Math.min(salary, curve.ceiling);
    salary *= capInflation;
    return Math.round(Math.max(LEAGUE_MINIMUM_SALARY, salary) * 10) / 10;
  }

  if (ovr <= 50) {
    // Linear ramp from min to $2M
    const t = (ovr - 40) / 10;
    baseSalary = LEAGUE_MINIMUM_SALARY + t * (2.0 - LEAGUE_MINIMUM_SALARY);
  } else if (ovr <= 65) {
    // $2M to $18M — the starter range (linear, not quadratic)
    const t = (ovr - 50) / 15;
    baseSalary = 2.0 + t * 16.0;
  } else if (ovr <= 80) {
    // $18M to $32M — above average to All-Pro
    const t = (ovr - 65) / 15;
    baseSalary = 18.0 + t * 14.0;
  } else {
    // $32M to $55M — elite tier
    const t = (ovr - 80) / 19;
    baseSalary = 32.0 + t * 23.0;
  }

  // Position multiplier — sub-position wins when set (EDGE > DT, OT > OG/C)
  const posMult = resolveMultiplier(position, subPosition);
  let salary = baseSalary * posMult;

  // Age factor: younger players with upside command a premium
  // Older declining players get discounted
  if (age !== undefined) {
    if (age <= 25) salary *= 1.15;       // Young ascending — premium
    else if (age <= 27) salary *= 1.05;  // Prime years — slight premium
    else if (age >= 33) salary *= 0.65;  // Declining — steep discount
    else if (age >= 31) salary *= 0.80;  // Late career — discount
    else if (age >= 29) salary *= 0.90;  // Starting to age
  }

  // High-potential young players command more (teams pay for ceiling)
  if (potential !== undefined && age !== undefined && age <= 27) {
    const potentialBonus = Math.max(0, potential - overall) * 0.15;
    salary += potentialBonus;
  }

  // Apply position-specific hard ceiling BEFORE cap inflation, so the cap
  // grows naturally with the league cap rather than locking a fixed dollar
  // amount across decades. SubPosition (EDGE/DT/OT/OG/C) overrides when set.
  const resolvedCeiling = resolveCeiling(position, subPosition);
  if (resolvedCeiling !== undefined) {
    salary = Math.min(salary, resolvedCeiling);
  }

  // Scale with cap inflation — salaries grow as the cap grows
  salary *= capInflation;

  // K/P hard caps — scale with inflation too
  if (position === 'K') salary = Math.min(salary, 4.0 * capInflation);
  if (position === 'P') salary = Math.min(salary, 2.5 * capInflation);

  return Math.round(Math.max(LEAGUE_MINIMUM_SALARY, salary) * 10) / 10;
}

/**
 * What recent hardware adds to a player's asking price, as a multiplier (1.0 = none, at most 1.40).
 * Tyler 12/8: a back-to-back Championship MVP + league MVP rookie QB could be extended for $32M max — the ask was
 * OVR-only, so awards never reached the price. Counts the last 3 seasons (`season` and the two before):
 *   MVP +25% · OPOY/DPOY +12% · Championship MVP +8% each · All-League 1st Team +8% · 2nd Team +4%
 * Shared by the re-signing ask and the extension ask so the two can't disagree. Without a season (league
 * creation), no premium.
 */
export function accoladePremium(awards: { award: string; season: number }[] | undefined, season?: number): number {
  if (!awards?.length || season === undefined) return 1;
  const recent = awards.filter(a => a.season <= season && a.season >= season - 2);
  let bump = 0;
  if (recent.some(a => a.award === 'MVP')) bump += 0.25;
  else if (recent.some(a => a.award === 'Offensive POY' || a.award === 'Defensive POY')) bump += 0.12;
  bump += 0.08 * Math.min(2, recent.filter(a => a.award === 'Championship MVP').length);
  if (recent.some(a => a.award === 'All-League 1st Team')) bump += 0.08;
  else if (recent.some(a => a.award === 'All-League 2nd Team')) bump += 0.04;
  return 1 + Math.min(0.40, bump);
}

/** The most any player at this spot can ask for: the position ceiling, scaled with the cap. */
export function askCeiling(position: Position, capInflation = 1.0): number {
  const ceil = POSITION_SALARY_CEILING[position];
  return ceil === undefined ? Infinity : ceil * capInflation;
}

/**
 * The least a decorated player asks for, whatever his OVR: teams pay the MVP, not the rating snapshot. A share of
 * the position ceiling (cap-scaled), from the last 3 seasons: MVP 85% · two Championship MVPs or an OPOY/DPOY 75% ·
 * one Championship MVP or All-League 1st Team 60%. 0 = no floor.
 */
export function accoladeFloor(awards: { award: string; season: number }[] | undefined, position: Position, season?: number, capInflation = 1.0): number {
  if (!awards?.length || season === undefined) return 0;
  const ceiling = askCeiling(position, capInflation);
  if (!Number.isFinite(ceiling)) return 0;
  const recent = awards.filter(a => a.season <= season && a.season >= season - 2);
  const has = (name: string) => recent.some(a => a.award === name);
  const champMvps = recent.filter(a => a.award === 'Championship MVP').length;
  const share = has('MVP') ? 0.85
    : champMvps >= 2 || has('Offensive POY') || has('Defensive POY') ? 0.75
    : champMvps === 1 || has('All-League 1st Team') ? 0.60
    : 0;
  return Math.round(ceiling * share * 10) / 10;
}
