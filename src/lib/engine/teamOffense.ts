import type { Player } from '@/types';

export interface OffenseYards {
  passYards: number;
  rushYards: number;
}

/**
 * The season passing and rushing yards a player has produced for the team he is on now. A player who changed clubs
 * during the real season carries his whole season line in `stats`; the yards from before the move are in
 * `priorTeamYards` and don't count toward his new team.
 */
export function yardsForCurrentTeam(player: Pick<Player, 'stats' | 'priorTeamYards'>): OffenseYards {
  const passYards = player.stats.passYards ?? 0;
  const rushYards = player.stats.rushYards ?? 0;
  const prior = player.priorTeamYards;
  if (!prior) return { passYards, rushYards };
  // A season line can be negative on its own (a lost-yardage trick play); what's guarded here is a marker that
  // outlived the line it was taken from.
  return {
    passYards: prior.passYards > 0 ? Math.max(0, passYards - prior.passYards) : passYards - prior.passYards,
    rushYards: prior.rushYards > 0 ? Math.max(0, rushYards - prior.rushYards) : rushYards - prior.rushYards,
  };
}

/** Season passing and rushing yards per team, summed over the players on each roster. */
export function teamOffenseYards(players: Player[]): Map<string, OffenseYards> {
  const byTeam = new Map<string, OffenseYards>();
  for (const p of players) {
    if (!p.teamId) continue;
    const mine = yardsForCurrentTeam(p);
    const total = byTeam.get(p.teamId) ?? { passYards: 0, rushYards: 0 };
    total.passYards += mine.passYards;
    total.rushYards += mine.rushYards;
    byTeam.set(p.teamId, total);
  }
  return byTeam;
}

/**
 * For a league that picks up a real season: each player's yards in real games his current team did not play in, which
 * is what he did for a previous club. Box lines carry no team, so a game between his old and new club counts as the
 * new one.
 */
export function priorTeamYardsFromGames(
  games: { homeTeamId: string; awayTeamId: string; playerStats: Record<string, { passYards?: number; rushYards?: number }> }[],
  teamIdByPlayer: Map<string, string | null>,
): Map<string, OffenseYards> {
  const prior = new Map<string, OffenseYards>();
  for (const game of games) {
    for (const [pid, line] of Object.entries(game.playerStats)) {
      const teamId = teamIdByPlayer.get(pid);
      if (!teamId || teamId === game.homeTeamId || teamId === game.awayTeamId) continue;
      const passYards = line.passYards ?? 0;
      const rushYards = line.rushYards ?? 0;
      if (passYards === 0 && rushYards === 0) continue;
      const total = prior.get(pid) ?? { passYards: 0, rushYards: 0 };
      total.passYards += passYards;
      total.rushYards += rushYards;
      prior.set(pid, total);
    }
  }
  return prior;
}
