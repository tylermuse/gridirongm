/**
 * SimPlayer and SimTeam are the parts of a player and a team the game engines
 * read. BS Football's own Player and Team must always satisfy them, or the sim
 * could not be handed a BS Football roster once its parameters are narrowed.
 * The checks are in the types: this file fails `tsc` if they stop holding.
 */
import { describe, it, expect } from 'vitest';
import type { Player, Team } from '@/types';
import type { SimPlayer, SimTeam } from '@bs/sport-football/types';
import { POSITIONS, emptyStats } from '@bs/sport-football/types';
import { POSITIONS as APP_POSITIONS, emptyStats as appEmptyStats } from '@/types';

type Assert<T extends true> = T;
type Extends<A, B> = A extends B ? true : false;
export type PlayerIsSimPlayer = Assert<Extends<Player, SimPlayer>>;
export type TeamIsSimTeam = Assert<Extends<Team, SimTeam>>;

describe('@bs/sport-football types', () => {
  it('are the same values BS Football re-exports from @/types', () => {
    expect(APP_POSITIONS).toBe(POSITIONS);
    expect(appEmptyStats).toBe(emptyStats);
  });
});
