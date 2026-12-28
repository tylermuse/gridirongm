/**
 * What a player is worth at a position other than the one he is listed at.
 *
 * Every position reads the same thirteen ratings with its own weights
 * (POSITION_WEIGHTS), so a rating at any position can be worked out for any
 * player. Two things use it: the depth chart, where a player may be lined up
 * anywhere and is shown, and plays, at his rating for that spot; and a
 * permanent position change, which re-rates him for his new position.
 *
 * A player's stored overall is not always exactly what the formula gives for
 * his ratings: real rosters set it directly and development moves it by a
 * delta. That difference is how much better or worse he is than his ratings
 * say, so it moves with him: rating at a new position = the formula there +
 * (stored overall - the formula at his own position). It also makes a change
 * reversible: S -> CB -> S lands on the overall he started with.
 */
import { deriveSubPosition } from '../types';
import type { PlayerRatings, Position, SubPosition } from '../types';
import { clamp, recalculateOvr } from './ratings';

interface Rated { position: Position; ratings: PlayerRatings }

/** The player's overall if he lines up at `position`. His own position gives his stored overall. */
export function ratingAtPosition(player: Rated, position: Position): number {
  if (position === player.position) return player.ratings.overall;
  const edge = player.ratings.overall - recalculateOvr(player.ratings, player.position);
  return clamp(recalculateOvr(player.ratings, position) + edge);
}

/** The player's potential at `position`: the same room to grow (or decline) he has now, from his rating there. */
export function potentialAtPosition(player: Rated & { potential: number }, position: Position): number {
  if (position === player.position) return player.potential;
  return clamp(ratingAtPosition(player, position) + (player.potential - player.ratings.overall));
}

export interface PositionChangePreview {
  from: { position: Position; overall: number; potential: number };
  to: { position: Position; overall: number; potential: number };
}

/** What a position change would do, before it is made. changeToPosition() produces exactly `to`. */
export function previewPositionChange(player: Rated & { potential: number }, position: Position): PositionChangePreview {
  return {
    from: { position: player.position, overall: player.ratings.overall, potential: player.potential },
    to: { position, overall: ratingAtPosition(player, position), potential: potentialAtPosition(player, position) },
  };
}

interface Movable extends Rated {
  potential?: number;
  subPosition?: SubPosition;
  subPositionOverride?: SubPosition;
  olSlot?: 'LT' | 'LG' | 'C' | 'RG' | 'RT';
}

/**
 * The player re-rated at `position`: position, overall and potential move; the
 * thirteen ratings, and everything else about him, stay. Sub-position labels
 * that belonged to the old position are replaced by the one his ratings give
 * at the new one. Returns the same object when he is already there.
 */
export function changeToPosition<P extends Movable>(player: P, position: Position): P {
  if (position === player.position) return player;
  const moved: P = {
    ...player,
    position,
    ratings: { ...player.ratings, overall: ratingAtPosition(player, position) },
  };
  if (player.potential !== undefined) {
    moved.potential = potentialAtPosition({ ...player, potential: player.potential }, position);
  }
  moved.subPosition = deriveSubPosition(moved);
  delete moved.subPositionOverride;
  delete moved.olSlot;
  return moved;
}
