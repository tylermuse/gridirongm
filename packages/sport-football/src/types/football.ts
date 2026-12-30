/**
 * Football-of-play types: what a position, a rating and a stat line are.
 *
 * Shared by BS Football (repo root) and BS College Football. Moved here
 * unchanged from src/types/index.ts, which re-exports everything in this
 * folder so existing `@/types` imports keep working. League rules (contracts,
 * cap, draft picks, roster limits) stay in the apps.
 */

export type Position =
  | 'QB' | 'RB' | 'WR' | 'TE' | 'OL'
  | 'DL' | 'LB' | 'CB' | 'S'
  | 'K' | 'P';

/** Detailed position. Lives alongside the broad Position type so existing
 *  roster/cap/sim logic keeps working unchanged, but lets the UI and (later)
 *  scheme/depth-chart logic talk in terms of OT/OG/C, EDGE/DT, FS/SS, etc. */
export type SubPosition =
  | 'QB'
  | 'RB' | 'FB'
  | 'WR' | 'TE'
  | 'OT' | 'OG' | 'C'
  | 'EDGE' | 'DT'
  | 'MLB' | 'OLB'
  | 'CB' | 'FS' | 'SS'
  | 'K' | 'P';

/** BS Mode personality traits */
export type PersonalityTrait = 'irrational_confidence' | 'steady' | 'pressure_fold' | 'clutch';


export const POSITIONS: Position[] = [
  'QB', 'RB', 'WR', 'TE', 'OL',
  'DL', 'LB', 'CB', 'S',
  'K', 'P',
];

/** The detailed sub-positions a player at a given broad Position may hold.
 *  A manual subPositionOverride is only legal if it appears in this player's
 *  cluster. Positions with a 1:1 broad→detailed mapping have a single entry
 *  (no meaningful choice). */
export const SUB_POSITION_CLUSTERS: Record<Position, SubPosition[]> = {
  QB: ['QB'],
  RB: ['RB', 'FB'],
  WR: ['WR'],
  TE: ['TE'],
  OL: ['OT', 'OG', 'C'],
  DL: ['EDGE', 'DT'],
  LB: ['MLB', 'OLB'],
  CB: ['CB'],
  S: ['FS', 'SS'],
  K: ['K'],
  P: ['P'],
};

/** True when `sub` is a legal manual override for a player at `position`. */
export function isValidSubPositionForPosition(position: Position, sub: SubPosition): boolean {
  return (SUB_POSITION_CLUSTERS[position] ?? []).includes(sub);
}

/** Owner-facing manual sub-position pin options, by broad position. A strict
 *  subset of SUB_POSITION_CLUSTERS: only positions where an owner picks between
 *  meaningful roles are pinnable. OL exposes OT/OG/C so owners can manually
 *  designate their Center — the store's OL stopgap only auto-pins a center when
 *  a *different* lineman is pinned to OT/OG, so a manual C pin is honored (C
 *  restored per jslusser1945 8/24; #394 had dropped it). DL (EDGE/DT) and LB
 *  (MLB/OLB) added per jslusser1945 (8/17); S (FS/SS) added per jslusser1945 +
 *  tofftanaut (8/19), completing the position-pin family. Shared by
 *  /player/[id] and the roster PlayerModal so both surfaces expose the exact
 *  same control. */
export const SUB_POSITION_PIN_OPTIONS: Partial<Record<Position, readonly SubPosition[]>> = {
  OL: ['OT', 'OG', 'C'],
  DL: ['EDGE', 'DT'],
  LB: ['MLB', 'OLB'],
  S: ['FS', 'SS'],
};

/** Derive a player's detailed sub-position from their broad Position +
 *  ratings. Pure function — used both at generation time (to seed the
 *  Player.subPosition field) and as a backfill for older saves. */
export function deriveSubPosition(player: {
  position: Position;
  ratings: {
    passRush: number; speed: number; tackling: number; coverage: number;
    strength: number; agility: number; blocking: number; awareness: number;
  };
}): SubPosition {
  if (player.position === 'QB') return 'QB';
  if (player.position === 'WR') return 'WR';
  if (player.position === 'TE') return 'TE';
  if (player.position === 'CB') return 'CB';
  if (player.position === 'K') return 'K';
  if (player.position === 'P') return 'P';

  // RB vs FB: speed+agility (RB) vs strength+blocking (FB). FBs are rare.
  if (player.position === 'RB') {
    const rbScore = player.ratings.speed + player.ratings.agility;
    const fbScore = player.ratings.strength + player.ratings.blocking;
    return fbScore > rbScore * 1.05 ? 'FB' : 'RB';
  }

  // NOTE: this single-player path is a *coarse fallback* — without the rest of
  // a team's roster you can't tell whether a given lineman is the team's most
  // athletic (an OT) or its strongest interior body (an OG). The authoritative
  // distribution comes from classifyTeamSubPositions() below, which ranks each
  // team's position group and splits it proportionally. The thresholds here are
  // calibrated against playerGen's position means (OL: agi~36 spd~35 str~66
  // blk~66 awa~56; DL: pr~67 spd~56 str~68 tkl~56; LB: pr~35 spd~57 cov~57
  // tkl~67 awa~58; S: cov~67 spd~56 tkl~67 str~35) so a lone generated player
  // lands on a sensible label instead of collapsing to the interior default.

  // OL: OT (athletic edge protectors) vs OG (power interior) vs C (smart pivot)
  if (player.position === 'OL') {
    const athletic = player.ratings.agility + player.ratings.speed;
    const power = player.ratings.strength + player.ratings.blocking;
    if (player.ratings.awareness >= 68 && athletic < 75) return 'C';
    return athletic > power * 0.55 ? 'OT' : 'OG';
  }

  // DL: EDGE (pass-rush + speed/agility) vs DT (interior strength)
  if (player.position === 'DL') {
    const edgeScore = player.ratings.passRush + player.ratings.speed + player.ratings.agility;
    const interiorScore = (player.ratings.strength + player.ratings.tackling) * 1.25;
    return edgeScore > interiorScore ? 'EDGE' : 'DT';
  }

  // LB: OLB (edge/cover) vs MLB (inside/run defense)
  if (player.position === 'LB') {
    const edgeScore = player.ratings.passRush + player.ratings.speed + player.ratings.coverage;
    const insideScore = player.ratings.tackling + player.ratings.strength + player.ratings.awareness;
    return edgeScore > insideScore ? 'OLB' : 'MLB';
  }

  // S: FS (cover/speed) vs SS (run support/strength)
  if (player.position === 'S') {
    const fsScore = player.ratings.coverage + player.ratings.speed;
    const ssScore = player.ratings.tackling + player.ratings.strength;
    return fsScore > ssScore + 20 ? 'FS' : 'SS';
  }

  return player.position as SubPosition;
}

/** Players accepted by the team-level sub-position classifier/backfill. A
 *  structural subset of Player so migration code (raw records) and the live
 *  engine can both call it. */
type SubPosClassifiable = {
  id: string;
  position: Position;
  subPosition?: SubPosition;
  subPositionOverride?: SubPosition;
  firstName?: string;
  lastName?: string;
  ratings: {
    passRush: number; speed: number; tackling: number; coverage: number;
    strength: number; agility: number; blocking: number; awareness: number;
  };
};

/** Reporter-confirmed real-world OL sub-positions for IMPORTED NFL rosters.
 *  The FBGM source only carries the coarse "OL" group, and the ratings
 *  heuristic below cannot recover a lineman's true OT/OG/C identity from
 *  ratings alone — a slow, strong, smart center reads as interior, and a
 *  developmental tackle reads as a backup guard. classifyTeamSubPositions
 *  pins these names first (when useNameOverrides is set) and classifies only
 *  the remaining linemen, so a known center can't be re-labeled a tackle.
 *  Keyed by "First Last" (team in the comment for reference — real NFL OL
 *  names are unique). Extend from tofftanaut's multi-team audit (#bug-reports
 *  msgs 1512275710645899435 / 1512275801524146327 / 1512275857933336627 /
 *  1512275900576694522). Only applied to imported/loaded real rosters, never
 *  to synthetically generated players. */
export const OL_SUBPOSITION_OVERRIDES: Record<string, 'OT' | 'OG' | 'C'> = {
  'Aaron Brewer': 'C',       // MIA
  'Jonah Savaiinaea': 'OG',  // MIA
  'DJ Campbell': 'OG',       // MIA
  'Patrick Paul': 'OT',      // MIA
};

/** Authoritative sub-position assignment for a whole team's roster.
 *
 *  Unlike deriveSubPosition() (which judges a player in isolation and so
 *  collapses toward interior labels — the 5/29 bryangrove bug where every OL
 *  read OG and every DL read DT), this ranks each position group *within the
 *  team* and splits it into realistic proportions. Returns a Map<id,SubPosition>
 *  and does NOT mutate — callers apply it (or use backfillTeamSubPositions).
 *
 *  Splits (calibrated to real NFL position-group construction):
 *    OL  → ~45% OT, one C (the smartest non-tackle pivot), rest OG
 *    DL  → ~45% EDGE, rest DT
 *    LB  → ~55% OLB, rest MLB
 *    S   → ~50% FS, rest SS
 *  Positions with a 1:1 broad→detailed mapping pass straight through. */
export function classifyTeamSubPositions(
  players: SubPosClassifiable[],
  useNameOverrides = false,
): Map<string, SubPosition> {
  const map = new Map<string, SubPosition>();
  const byPos = (pos: Position) => players.filter(p => p.position === pos);

  for (const p of players) {
    switch (p.position) {
      case 'QB': map.set(p.id, 'QB'); break;
      case 'WR': map.set(p.id, 'WR'); break;
      case 'TE': map.set(p.id, 'TE'); break;
      case 'CB': map.set(p.id, 'CB'); break;
      case 'K': map.set(p.id, 'K'); break;
      case 'P': map.set(p.id, 'P'); break;
    }
  }

  // RB vs FB — FBs are rare, so keep the per-player heuristic rather than
  // force a proportion (most teams carry zero true fullbacks).
  for (const p of byPos('RB')) {
    const rb = p.ratings.speed + p.ratings.agility;
    const fb = p.ratings.strength + p.ratings.blocking;
    map.set(p.id, fb > rb * 1.15 ? 'FB' : 'RB');
  }

  // OL: rank by athleticism → OT; carve the smartest interior pivot as C; rest OG.
  // Reporter-confirmed real-world labels (OL_SUBPOSITION_OVERRIDES) are pinned
  // first and removed from the proportional split so a known C/OG can't be
  // re-labeled OT by the heuristic. With useNameOverrides=false the pinned set
  // is empty and this block is identical to the prior pure-heuristic behavior.
  {
    const ol = byPos('OL');
    const n = ol.length;
    if (n > 0) {
      const pinned = new Map<string, 'OT' | 'OG' | 'C'>();
      if (useNameOverrides) {
        for (const p of ol) {
          const key = `${p.firstName ?? ''} ${p.lastName ?? ''}`.trim();
          const ov = OL_SUBPOSITION_OVERRIDES[key];
          if (ov) { map.set(p.id, ov); pinned.set(p.id, ov); }
        }
      }
      // User-pinned overrides always win and leave the proportional split so
      // the OT/C budget for the remaining linemen is computed correctly.
      // Applied after name overrides so an explicit user choice takes priority.
      for (const p of ol) {
        const ov = p.subPositionOverride;
        if (ov === 'OT' || ov === 'OG' || ov === 'C') { map.set(p.id, ov); pinned.set(p.id, ov); }
      }
      let pinnedOT = 0, pinnedC = 0;
      for (const v of pinned.values()) { if (v === 'OT') pinnedOT++; else if (v === 'C') pinnedC++; }

      const pool = ol.filter(p => !pinned.has(p.id));
      const otScore = (p: SubPosClassifiable) =>
        p.ratings.agility + p.ratings.speed + p.ratings.blocking * 0.5;
      const sorted = [...pool].sort((a, b) => otScore(b) - otScore(a));
      // ~45% OT across the whole group (less any pinned OTs), but always leave
      // room for at least one C + the OGs among the unpinned pool.
      let otCount = Math.round(n * 0.45) - pinnedOT;
      otCount = Math.max(n >= 4 ? Math.max(0, 2 - pinnedOT) : 0, Math.min(otCount, Math.max(0, pool.length - 2)));
      const tackles = sorted.slice(0, otCount);
      const interior = sorted.slice(otCount);
      for (const p of tackles) map.set(p.id, 'OT');
      const cCount = Math.max(0, (n >= 12 ? 2 : n >= 4 ? 1 : 0) - pinnedC);
      const centers = [...interior]
        .sort((a, b) =>
          (b.ratings.awareness + b.ratings.blocking - b.ratings.agility) -
          (a.ratings.awareness + a.ratings.blocking - a.ratings.agility))
        .slice(0, cCount);
      const centerIds = new Set(centers.map(p => p.id));
      for (const p of centers) map.set(p.id, 'C');
      for (const p of interior) if (!centerIds.has(p.id)) map.set(p.id, 'OG');
    }
  }

  // DL: rank by pass-rush/burst → EDGE; rest DT (~45% EDGE).
  {
    const dl = byPos('DL');
    const n = dl.length;
    if (n > 0) {
      const edgeScore = (p: SubPosClassifiable) =>
        p.ratings.passRush + p.ratings.speed + p.ratings.agility * 0.5 - p.ratings.strength * 0.5;
      const sorted = [...dl].sort((a, b) => edgeScore(b) - edgeScore(a));
      let edgeCount = Math.round(n * 0.45);
      edgeCount = Math.max(n >= 2 ? 1 : 0, Math.min(edgeCount, n));
      sorted.forEach((p, i) => map.set(p.id, i < edgeCount ? 'EDGE' : 'DT'));
    }
  }

  // LB: rank by edge/coverage → OLB; rest MLB (~55% OLB — most fronts run more
  // OLB-type bodies than true thumpers).
  {
    const lb = byPos('LB');
    const n = lb.length;
    if (n > 0) {
      const olbScore = (p: SubPosClassifiable) =>
        p.ratings.passRush + p.ratings.coverage * 0.5 + p.ratings.speed * 0.5 - p.ratings.tackling * 0.6;
      const sorted = [...lb].sort((a, b) => olbScore(b) - olbScore(a));
      const olbCount = Math.max(n >= 2 ? 1 : 0, Math.round(n * 0.55));
      sorted.forEach((p, i) => map.set(p.id, i < olbCount ? 'OLB' : 'MLB'));
    }
  }

  // S: rank by coverage/speed → FS; rest SS (~50%).
  {
    const s = byPos('S');
    const n = s.length;
    if (n > 0) {
      const fsScore = (p: SubPosClassifiable) =>
        p.ratings.coverage + p.ratings.speed - p.ratings.tackling - p.ratings.strength;
      const sorted = [...s].sort((a, b) => fsScore(b) - fsScore(a));
      const fsCount = Math.round(n / 2);
      sorted.forEach((p, i) => map.set(p.id, i < fsCount ? 'FS' : 'SS'));
    }
  }

  // Any position not handled above (shouldn't happen) → broad position.
  for (const p of players) {
    if (!map.has(p.id)) map.set(p.id, p.position as SubPosition);
  }

  return map;
}

/** Apply classifyTeamSubPositions() in place — sets player.subPosition on every
 *  player in the given roster. Idempotent; safe to re-run after any roster
 *  mutation (trade/sign/release) or at load time. */
export function backfillTeamSubPositions(
  players: SubPosClassifiable[],
  useNameOverrides = false,
): void {
  const map = classifyTeamSubPositions(players, useNameOverrides);
  for (const p of players) {
    const sub = map.get(p.id);
    if (sub) p.subPosition = sub;
    // A valid user pin always wins over the ratings-derived classification —
    // this is what makes the override survive every load / roster-mutation
    // backfill. (For OL the classify split already honored it; this also
    // covers clusters classify doesn't count-balance.)
    if (p.subPositionOverride && isValidSubPositionForPosition(p.position, p.subPositionOverride)) {
      p.subPosition = p.subPositionOverride;
    }
  }
}

/** Auto-assign OL slot positions (LT/LG/C/RG/RT) to a team's offensive
 *  linemen by their derived sub-position + ratings. Centers go to C; the two
 *  best OTs split between LT (highest pass-protection — agility+blocking) and
 *  RT (next-best); the two best OGs split between LG and RG by strength.
 *  Returns a Map<playerId, olSlot> rather than mutating; callers apply it. */
export function assignOlSlots(rosterPlayers: {
  id: string;
  position: Position;
  subPosition?: SubPosition;
  ratings: { agility: number; blocking: number; strength: number; awareness: number };
}[]): Map<string, 'LT' | 'LG' | 'C' | 'RG' | 'RT'> {
  const result = new Map<string, 'LT' | 'LG' | 'C' | 'RG' | 'RT'>();
  const ol = rosterPlayers.filter(p => p.position === 'OL');
  const centers = ol.filter(p => p.subPosition === 'C').sort((a, b) => (b.ratings.awareness + b.ratings.blocking) - (a.ratings.awareness + a.ratings.blocking));
  const tackles = ol.filter(p => p.subPosition === 'OT').sort((a, b) => (b.ratings.agility + b.ratings.blocking) - (a.ratings.agility + a.ratings.blocking));
  const guards = ol.filter(p => p.subPosition === 'OG').sort((a, b) => (b.ratings.strength + b.ratings.blocking) - (a.ratings.strength + a.ratings.blocking));

  if (centers[0]) result.set(centers[0].id, 'C');
  if (tackles[0]) result.set(tackles[0].id, 'LT');
  if (tackles[1]) result.set(tackles[1].id, 'RT');
  if (guards[0]) result.set(guards[0].id, 'LG');
  if (guards[1]) result.set(guards[1].id, 'RG');
  return result;
}

/**
 * Legacy display helper — kept for callers that read the old string-typed
 * sub-position label. New code should use Player.subPosition (typed) directly,
 * which is set at generation time and backfilled on load.
 */
export function getSubPosition(player: {
  position: Position;
  subPosition?: SubPosition;
  ratings: { passRush: number; speed: number; tackling: number; coverage: number; strength: number; agility: number; blocking: number; carrying: number; awareness: number };
}): string {
  // Prefer the stored sub-position (set at generation, backfilled per team on
  // load, and re-derived after roster moves) — it reflects the team-relative
  // classification, not the coarse per-player guess. Fall back to deriving only
  // when an older save hasn't populated the field yet.
  if (player.subPosition) return player.subPosition;
  return deriveSubPosition(player);
}

export interface PlayerRatings {
  overall: number;
  speed: number;
  strength: number;
  agility: number;
  awareness: number;
  stamina: number;
  // Offense
  throwing: number;
  catching: number;
  carrying: number;
  blocking: number;
  // Defense
  tackling: number;
  coverage: number;
  passRush: number;
  // Special
  kicking: number;
}

export interface PlayerStats {
  gamesPlayed: number;
  // Passing
  passAttempts: number;
  passCompletions: number;
  passYards: number;
  passTDs: number;
  interceptions: number;
  // Rushing
  rushAttempts: number;
  rushYards: number;
  rushTDs: number;
  fumbles: number;
  // Receiving
  targets: number;
  receptions: number;
  receivingYards: number;
  receivingTDs: number;
  // Defense
  tackles: number;
  tacklesForLoss: number;
  sacks: number;
  defensiveINTs: number;
  passDeflections: number;
  forcedFumbles: number;
  // Offensive line
  sacksAllowed: number;
  passBlocks: number;
  // Kicking
  fieldGoalAttempts: number;
  fieldGoalsMade: number;
  extraPointAttempts: number;
  extraPointsMade: number;
  // Punting
  puntAttempts: number;
  puntYards: number;
  puntsInside20: number;
  touchbacks: number;
  // Kick/Punt Returns
  kickReturns: number;
  kickReturnYards: number;
  kickReturnTDs: number;
  puntReturns: number;
  puntReturnYards: number;
  puntReturnTDs: number;
  // Snap tracking
  snaps: number;
}

/** Valid jersey-number ranges per position, traditional NFL rules. Each range
 *  is an inclusive pair [lo, hi]. The assigner walks the union in order,
 *  picking the lowest unused number not in the team's retiredNumbers list. */
export const JERSEY_RANGES: Record<Position, [number, number][]> = {
  QB: [[1, 19]],
  RB: [[20, 49]],
  WR: [[10, 19], [80, 89]],
  TE: [[40, 49], [80, 89]],
  OL: [[50, 79]],
  DL: [[50, 79], [90, 99]],
  LB: [[40, 59], [90, 99]],
  CB: [[20, 49]],
  S: [[20, 49]],
  K: [[1, 19]],
  P: [[1, 19]],
};

export function emptyStats(): PlayerStats {
  return {
    gamesPlayed: 0,
    passAttempts: 0, passCompletions: 0, passYards: 0, passTDs: 0, interceptions: 0,
    rushAttempts: 0, rushYards: 0, rushTDs: 0, fumbles: 0,
    targets: 0, receptions: 0, receivingYards: 0, receivingTDs: 0,
    tackles: 0, tacklesForLoss: 0, sacks: 0, defensiveINTs: 0, passDeflections: 0, forcedFumbles: 0,
    sacksAllowed: 0, passBlocks: 0,
    fieldGoalAttempts: 0, fieldGoalsMade: 0, extraPointAttempts: 0, extraPointsMade: 0,
    puntAttempts: 0, puntYards: 0, puntsInside20: 0, touchbacks: 0,
    kickReturns: 0, kickReturnYards: 0, kickReturnTDs: 0,
    puntReturns: 0, puntReturnYards: 0, puntReturnTDs: 0,
    snaps: 0,
  };
}

/** NFL Passer Rating (scale 0-158.3). Pass attempts must be > 0. */
export function calcPasserRating(comp: number, att: number, yds: number, td: number, int: number): number {
  if (att === 0) return 0;
  const a = Math.min(2.375, Math.max(0, ((comp / att) - 0.3) * 5));
  const b = Math.min(2.375, Math.max(0, ((yds / att) - 3) * 0.25));
  const c = Math.min(2.375, Math.max(0, (td / att) * 20));
  const d = Math.min(2.375, Math.max(0, 2.375 - ((int / att) * 25)));
  return Math.round(((a + b + c + d) / 6) * 1000) / 10;
}
