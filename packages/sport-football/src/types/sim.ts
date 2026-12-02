/**
 * The parts of a player and a team that the game engines read.
 *
 * BS Football's `Player` / `Team` and BS College Football's `CollegePlayer` /
 * `Program` both satisfy these, so the sim can serve either league without
 * knowing about contracts, class years or anything else a league adds.
 *
 * The field list comes from a read of the sim modules. Nothing takes these as
 * parameters yet; that happens when the sim modules move into this package,
 * and the compiler will then confirm or correct the list.
 */
import type { PersonalityTrait, PlayerRatings, Position, SubPosition } from './football';

export interface SimPlayer {
  id: string;
  firstName: string;
  lastName: string;
  position: Position;
  subPosition?: SubPosition;
  age: number;
  ratings: PlayerRatings;
  teamId: string | null;
  injury: { type: string; weeksLeft: number } | null;
  playingThroughInjury?: boolean;
  /** Pro leagues only. Absent means not on injured reserve. */
  onIR?: boolean;
  /** Pro leagues only. Absent means active. */
  retired?: boolean;
  personality?: PersonalityTrait;
}

export interface SimTeam {
  id: string;
  abbreviation: string;
  /** One list of player ids per position, starters first. */
  depthChart: Record<Position, string[]>;
  baseFormation?: '3-4' | '4-3' | 'Nickel';
  /** Pro leagues only. Ids of players who do not dress for games. */
  practiceSquad?: string[];
}
