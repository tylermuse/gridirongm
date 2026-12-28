/**
 * Injury history: what a player's past injuries do to him, on top of the
 * hidden durability trait (durability.ts) that sets how often he gets hurt.
 *
 *  1. Body parts — every injury is logged with the part it hit, and a new
 *     injury tends to land on a part he has already hurt (`rollBodyPart`).
 *  2. Lasting damage — a major injury, or a repeat injury to the same part,
 *     permanently takes a little off the ratings that part drives
 *     (`lastingRatingLoss`). Overall is recomputed from the position's rating
 *     weights, so a knee costs a running back or corner far more than a
 *     quarterback or guard.
 *  3. Wear — players with major injuries behind them age faster once they are
 *     past their peak (`wearMultiplier`, read by development.ts, and so by the
 *     Scout report's rating outlook).
 *
 * Pure. Randomness comes in through `rng` so tests can pin it. The log is the
 * existing optional `injuryLog`; entries from before this have no body part
 * and are simply skipped where a part is needed.
 */

import type { Player, PlayerRatings, Position } from '@/types';
import { POSITION_WEIGHTS } from './playerGen';

export type BodyPart = 'knee' | 'ankle' | 'hamstring' | 'groin' | 'back' | 'shoulder' | 'hand' | 'foot';

/** One `injuryLog` entry. `part` is missing on entries logged before body parts existed. */
export interface InjuryRecord {
  season: number;
  /** Engine injury type: Sprain, Muscle Pull, Strain, Fracture, ACL Tear. */
  type: string;
  /** Weeks he was ruled out for when it happened. */
  weeks: number;
  part?: BodyPart;
}

type Rng = () => number;
type RatingKey = keyof Omit<PlayerRatings, 'overall'>;

/** Most log entries kept per player; the oldest drop off. */
export const INJURY_LOG_MAX = 10;

/** An injury that costs this many weeks or more is "major". */
export const MAJOR_WEEKS = 8;

/** How likely a new injury is to land on a part he has hurt before. */
const RECUR_CHANCE = 0.4;

const PART_WEIGHTS: Record<string, Partial<Record<BodyPart, number>>> = {
  'Sprain': { ankle: 45, knee: 25, shoulder: 15, hand: 15 },
  'Muscle Pull': { hamstring: 50, groin: 20, back: 15, shoulder: 15 },
  'Strain': { hamstring: 50, groin: 20, back: 15, shoulder: 15 },
  'Fracture': { hand: 30, foot: 30, shoulder: 20, ankle: 20 },
  'ACL Tear': { knee: 100 },
};

function weightsFor(type: string): Partial<Record<BodyPart, number>> {
  return PART_WEIGHTS[type] ?? PART_WEIGHTS['Sprain'];
}

/** Parts he has hurt two or more times in the last three seasons. */
export function chronicParts(history: InjuryRecord[] | undefined, season: number): BodyPart[] {
  const counts = new Map<BodyPart, number>();
  for (const r of history ?? []) {
    if (season - r.season > 3) continue;
    if (r.part) counts.set(r.part, (counts.get(r.part) ?? 0) + 1);
  }
  return [...counts.entries()].filter(([, n]) => n >= 2).map(([part]) => part);
}

/** Pick the body part for a new injury of `type`, leaning toward old injuries. */
export function rollBodyPart(type: string, history: InjuryRecord[] | undefined, season: number, rng: Rng = Math.random): BodyPart {
  const weights = weightsFor(type);
  if (history?.length && rng() < RECUR_CHANCE) {
    // The eligible part he has lost the most weeks to in the last three seasons.
    let best: BodyPart | null = null;
    let bestWeeks = 0;
    for (const part of Object.keys(weights) as BodyPart[]) {
      const weeks = history.filter(r => r.part === part && season - r.season <= 3).reduce((sum, r) => sum + r.weeks, 0);
      if (weeks > bestWeeks) { best = part; bestWeeks = weeks; }
    }
    if (best) return best;
  }
  const entries = Object.entries(weights) as [BodyPart, number][];
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let r = rng() * total;
  for (const [part, w] of entries) {
    r -= w;
    if (r < 0) return part;
  }
  return entries[0][0];
}

const PART_NAMES: Record<BodyPart, string> = {
  knee: 'Knee', ankle: 'Ankle', hamstring: 'Hamstring', groin: 'Groin',
  back: 'Back', shoulder: 'Shoulder', hand: 'Hand', foot: 'Foot',
};

/** "Ankle sprain", "Hamstring pull", "Collarbone fracture", "ACL tear". */
export function injuryLabel(type: string, part?: BodyPart): string {
  if (!part) return type;
  if (type === 'ACL Tear') return 'ACL tear';
  if (type === 'Fracture') return `${part === 'shoulder' ? 'Collarbone' : PART_NAMES[part]} fracture`;
  if (type === 'Muscle Pull') return `${PART_NAMES[part]} pull`;
  if (type === 'Strain') return `${PART_NAMES[part]} strain`;
  return `${PART_NAMES[part]} sprain`;
}

/** What each part permanently costs when the injury is bad enough to leave a mark. */
const LASTING: Record<BodyPart, Partial<Record<RatingKey, number>>> = {
  knee: { speed: 2, agility: 2 },
  ankle: { agility: 2, speed: 1 },
  hamstring: { speed: 2 },
  groin: { agility: 1, speed: 1 },
  back: { strength: 2, blocking: 1 },
  shoulder: { throwing: 2, strength: 1, tackling: 1 },
  hand: { catching: 1, carrying: 1, throwing: 1 },
  foot: { speed: 1, kicking: 2 },
};

/**
 * Permanent rating loss from a new injury, as positive points per rating, or
 * null when he makes a full recovery.
 *
 * A major injury always risks a mark (an ACL the heaviest); a lesser injury
 * does only when it is a repeat on a part he has already hurt in the last
 * three seasons. Players under 25 shake it off half the time.
 */
export function lastingRatingLoss(
  record: InjuryRecord & { part: BodyPart },
  priorHistory: InjuryRecord[] | undefined,
  age: number,
  rng: Rng = Math.random,
): Partial<Record<RatingKey, number>> | null {
  const major = record.weeks >= MAJOR_WEEKS;
  const repeat = record.weeks >= 2 && (priorHistory ?? []).some(r => r.part === record.part && record.season - r.season <= 3);
  if (!major && !repeat) return null;
  if (age < 25 && rng() < 0.5) return null;
  const scale = record.type === 'ACL Tear' ? 1.5 : major ? 1 : 0.5;
  const loss: Partial<Record<RatingKey, number>> = {};
  for (const [key, base] of Object.entries(LASTING[record.part]) as [RatingKey, number][]) {
    loss[key] = Math.max(1, Math.round(base * scale));
  }
  return loss;
}

function clampRating(v: number): number {
  return Math.round(Math.max(20, Math.min(99, v)));
}

/** Overall change from a set of rating losses, by the position's weights
 *  (the same delta method development.ts uses, so imported players don't drift). */
function overallDelta(position: Position, before: PlayerRatings, after: PlayerRatings): number {
  const weights = POSITION_WEIGHTS[position] as Partial<Record<RatingKey, number>>;
  let delta = 0;
  let total = 0;
  for (const [key, w] of Object.entries(weights) as [RatingKey, number][]) {
    if (!(w > 0)) continue;
    delta += (after[key] - before[key]) * w;
    total += w;
  }
  return total > 0 ? delta / total : 0;
}

export interface NewInjury { type: string; weeksLeft: number; part?: BodyPart }

/**
 * Give `player` a new injury: sets it, logs it, and applies any lasting damage.
 * `lasting` on the result says what he permanently lost, for news.
 */
export function applyNewInjury(
  player: Player,
  injury: NewInjury,
  season: number,
  rng: Rng = Math.random,
): { player: Player; lasting: Partial<Record<RatingKey, number>> | null } {
  const prior = player.injuryLog ?? [];
  const part = injury.part ?? rollBodyPart(injury.type, prior, season, rng);
  const record = { season, type: injury.type, weeks: injury.weeksLeft, part };
  const lasting = lastingRatingLoss(record, prior, player.age, rng);
  let ratings = player.ratings;
  if (lasting) {
    const next = { ...ratings };
    for (const [key, pts] of Object.entries(lasting) as [RatingKey, number][]) {
      next[key] = clampRating(next[key] - pts);
    }
    // Rounded as a loss (1.5 costs 2), so half-points don't vanish.
    next.overall = clampRating(ratings.overall - Math.round(-overallDelta(player.position, ratings, next)));
    ratings = next;
  }
  return {
    player: {
      ...player,
      ratings,
      injury: { type: injury.type, weeksLeft: injury.weeksLeft, part },
      injuryLog: [...prior, record].slice(-INJURY_LOG_MAX),
    },
    lasting,
  };
}

/** How much faster a player declines once past his peak (1 = normal). */
export function wearMultiplier(player: Pick<Player, 'injuryLog'>): number {
  const history = player.injuryLog;
  if (!history?.length) return 1;
  const majors = history.filter(r => r.weeks >= MAJOR_WEEKS).length;
  const parts = new Map<BodyPart, number>();
  for (const r of history) if (r.part) parts.set(r.part, (parts.get(r.part) ?? 0) + 1);
  const repeats = [...parts.values()].filter(n => n >= 3).length;
  return 1 + Math.min(0.35, majors * 0.1 + repeats * 0.05);
}

const RATING_WORDS: Partial<Record<RatingKey, string>> = {
  speed: 'speed', agility: 'agility', strength: 'strength', blocking: 'blocking',
  throwing: 'throwing', tackling: 'tackling', catching: 'hands', carrying: 'ball security', kicking: 'kicking',
};

/**
 * What his injury history means going forward, for the Scout report's medical
 * read: recurring trouble spots and what another one would cost at his
 * position, and how much faster he will decline. Empty when there is nothing to say.
 */
export function injuryOutlook(player: Pick<Player, 'injuryLog' | 'position'>, season: number): string[] {
  const lines: string[] = [];
  const weights = POSITION_WEIGHTS[player.position] as Partial<Record<RatingKey, number>>;
  for (const part of chronicParts(player.injuryLog, season)) {
    const hit = (Object.keys(LASTING[part]) as RatingKey[]).filter(k => (weights[k] ?? 0) > 0);
    const what = hit.map(k => RATING_WORDS[k] ?? k).join(' and ');
    lines.push(what
      ? `Recurring ${PART_NAMES[part].toLowerCase()} trouble: another one will cost him ${what}, which matters at ${player.position}.`
      : `Recurring ${PART_NAMES[part].toLowerCase()} trouble, though it does little to a ${player.position}'s game.`);
  }
  const wear = wearMultiplier(player);
  if (wear > 1) lines.push(`Past major injuries mean he will decline about ${Math.round((wear - 1) * 100)}% faster once past his peak.`);
  return lines;
}
