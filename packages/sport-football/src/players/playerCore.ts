/**
 * The league-neutral part of making a player: his bio, ratings and potential,
 * with no contract, team history or draft data.
 *
 * rollPotential and rollPersonality were lifted unchanged out of BS Football's
 * generatePlayer (src/lib/engine/playerGen.ts), which now calls them at the
 * same points in its sequence. generatePlayerCore is the generator for leagues
 * with no contracts (BS College Football). BS Football does not call it: its
 * own generatePlayer draws a salary and a contract length in between these
 * steps, and existing leagues depend on that exact order of random draws.
 */
import { deriveSubPosition } from '../types';
import type { PersonalityTrait, PlayerRatings, Position, SubPosition } from '../types';
import { randomName } from './names';
import {
  clamp, gaussian, generateCombineStats, generateDisciplineRating, generateHeight, generateRatings, generateWeight, randomAge,
} from './ratings';

/** Potential from current OVR and age. */
export function rollPotential(overall: number, age: number): number {
  // Potential peaks around age 27-29. Past prime, potential drops sharply (can't grow past peak).
  // Young players: potential = OVR + bonus (room to grow)
  // Prime (27-29): potential ≈ OVR (already near peak)
  // Past prime (30+): potential = OVR or lower (declining, no upside)
  let potentialBonus: number;
  if (age <= 25) {
    potentialBonus = Math.round(gaussian(10, 5)); // Big upside for young players
  } else if (age <= 29) {
    potentialBonus = Math.round(gaussian(3, 3)); // Small upside in prime
  } else if (age <= 32) {
    potentialBonus = Math.round(gaussian(-2, 2)); // Slightly below current OVR
  } else {
    potentialBonus = Math.round(gaussian(-5, 3)); // Well below current OVR — clearly declining
  }
  return clamp(overall + potentialBonus);
}

/** Personality trait (used by BS Mode). */
export function rollPersonality(): PersonalityTrait {
  const personalityRoll = Math.random();
  let personality: PersonalityTrait;
  if (personalityRoll < 0.08) personality = 'irrational_confidence';
  else if (personalityRoll < 0.20) personality = 'clutch';
  else if (personalityRoll < 0.30) personality = 'pressure_fold';
  else personality = 'steady';
  return personality;
}

export interface PlayerCore {
  firstName: string;
  lastName: string;
  position: Position;
  subPosition: SubPosition;
  age: number;
  experience: number;
  ratings: PlayerRatings;
  potential: number;
  mood: number;
  personality: PersonalityTrait;
  discipline: number;
  height: string;
  weight: number;
  combineStats: { fortyYard: number; benchPress: number; verticalJump: number };
}

/**
 * A new player with no league attached. The caller adds an id, a team and
 * whatever its league needs (class year, contract and so on).
 *
 * `talentMean` is the center of his position-critical ratings, as in BS
 * Football's generatePlayer; his OVR lands a few points under it.
 */
export function generatePlayerCore(
  position: Position,
  talentMean: number,
  options: { age?: number; experience?: number } = {},
): PlayerCore {
  const experience = options.experience ?? Math.floor(Math.random() * 12);
  const age = options.age ?? randomAge(experience);
  const { firstName, lastName } = randomName();
  const ratings = generateRatings(position, talentMean);
  const potential = rollPotential(ratings.overall, age);
  const personality = rollPersonality();
  const mood = 60 + Math.floor(Math.random() * 30);
  const discipline = generateDisciplineRating(personality);
  const height = generateHeight(position);
  const weight = generateWeight(position);
  const combineStats = generateCombineStats(position, ratings, Math.floor(Math.random() * 10000));
  return {
    firstName, lastName, position, subPosition: deriveSubPosition({ position, ratings }),
    age, experience, ratings, potential, mood, personality, discipline, height, weight, combineStats,
  };
}
