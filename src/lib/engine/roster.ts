import { getCapHit, type Player, type Position, type Team } from '@/types';

/** Return the players on a team's ACTIVE 53-man roster, excluding practice
 *  squad and IR. Single source of truth for cap-count checks across the UI
 *  + store — don't filter by `p.teamId === team.id` in isolation because
 *  both PS and IR players keep their teamId.
 *
 *  `players` is the full league players array; we intersect with team.roster
 *  (which is maintained as the active-53 id list by the store; PS and IR
 *  players are moved out of team.roster when placed). */
export function getActiveRoster(team: Team, players: Player[]): Player[] {
  const activeIds = new Set(team.roster);
  return players.filter(p => activeIds.has(p.id) && !p.retired);
}

/** Convenience: active-53 count only. team.roster is already maintained to
 *  exclude PS + IR, so its length IS the active count. */
export function getActiveRosterCount(team: Team): number {
  return team.roster.length;
}

/**
 * Move a team's injured-reserve players back onto its active roster.
 *
 * IR ends with the season: the rollover clears every player's `onIR` flag and
 * injury, so the ids have to leave `team.injuredReserve` and rejoin
 * `team.roster` in the same step. When they did not, the player was stranded:
 * still on the team by `teamId` (so the Roster page listed him as a healthy,
 * active player) but in no roster list, so everything that counts the active
 * roster from `team.roster` (the Free Agency position breakdown, the roster
 * limit, payroll, the depth chart) left him out.
 *
 * Returning players rejoin the roster, the depth chart (sorted by OVR) and the
 * payroll (their cap hit was taken out when they went on IR). Ids that no
 * longer belong to the team (traded, released, retired) are dropped.
 *
 * `onlyCleared`: leave players whose `onIR` flag is still set where they are.
 * Used to repair saves mid-season without activating anyone early.
 */
export function returnInjuredReserveToRoster(
  team: Team,
  players: Player[],
  opts: { onlyCleared?: boolean } = {},
): { team: Team; returnedIds: string[] } {
  const irIds = team.injuredReserve ?? [];
  if (irIds.length === 0) return { team, returnedIds: [] };

  const byId = new Map(players.map(p => [p.id, p]));
  const placed = new Set([...team.roster, ...(team.practiceSquad ?? [])]);
  const stillOnIR: string[] = [];
  const returning: Player[] = [];
  for (const id of irIds) {
    const p = byId.get(id);
    if (!p || p.retired || p.teamId !== team.id) continue; // gone: drop the id
    if (placed.has(id)) continue; // already counted elsewhere: drop the duplicate
    if (opts.onlyCleared && p.onIR) { stillOnIR.push(id); continue; }
    placed.add(id);
    returning.push(p);
  }
  if (returning.length === 0 && stillOnIR.length === irIds.length) return { team, returnedIds: [] };

  const depthChart = { ...team.depthChart };
  const ovr = (id: string) => byId.get(id)?.ratings.overall ?? 0;
  for (const p of returning) {
    const pos = p.position as Position;
    const ids = (depthChart[pos] ?? []).filter(id => id !== p.id);
    depthChart[pos] = [...ids, p.id].sort((a, b) => ovr(b) - ovr(a));
  }
  const capHits = returning.reduce((sum, p) => sum + getCapHit(p.contract), 0);
  return {
    team: {
      ...team,
      roster: [...team.roster, ...returning.map(p => p.id)],
      injuredReserve: stillOnIR,
      depthChart,
      totalPayroll: Math.round((team.totalPayroll + capHits) * 10) / 10,
    },
    returnedIds: returning.map(p => p.id),
  };
}

/**
 * Practice-squad ids that still point at a live player on this team. An id
 * whose player is missing, retired or on another team (or a free agent) is a
 * ghost: it shows no usable row but still takes one of the 16 slots.
 */
export function livePracticeSquad(team: Team, players: readonly Player[]): string[] {
  const ps = team.practiceSquad ?? [];
  if (ps.length === 0) return ps;
  const want = new Set(ps);
  const live = new Set<string>();
  for (const p of players) {
    if (want.has(p.id) && !p.retired && p.teamId === team.id) live.add(p.id);
  }
  return live.size === ps.length ? ps : ps.filter(id => live.has(id));
}

/**
 * What a team's payroll drops by when these players leave: the cap hits of the
 * ones on its active roster. Practice-squad and injured-reserve players are
 * already off the payroll (see recalculateTeamPayroll), so taking their salary
 * out again would hand the team cap space it never had.
 */
export function salaryOnBooks(team: Pick<Team, 'roster'>, allPlayers: readonly Player[], ids: readonly string[]): number {
  const leaving = new Set(ids);
  const active = new Set(team.roster);
  return allPlayers.reduce((sum, p) => (leaving.has(p.id) && active.has(p.id) ? sum + p.contract.salary : sum), 0);
}
