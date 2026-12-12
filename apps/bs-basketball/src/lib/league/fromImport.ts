/**
 * Build a persistable league from a converted roster file. Pure (no store, no
 * Dexie), so the client store and server-side features — the public NBA trade
 * machine — build the real league the same way.
 */
import type { TeamId } from '@bs/core/adapter';
import type { BasketballTeam } from '@bs/sport-basketball';
import { assembleLeague } from './createLeague';
import { applySeasonInProgress } from './importSeason';
import type { ImportedHoopsLeague } from '../data/leagueImport';
import { ESPN_2026_R1_ORDER, normalizeAbbrev } from '../data/draft2026';
import type { BasketballLeagueState } from '../persistence/db';
import { SCOUT_POINTS_PER_DRAFT, type DraftState, type DraftPickSlot } from '../draft';
import { pickKey, currentOwner } from '../trade/picks';
import { applyRealHeadCoaches } from '../coaching/realHeadCoaches';

/** Build a persistable league from converted import data. */
export function leagueFromImport(imported: ImportedHoopsLeague): BasketballLeagueState {
  let league = assembleLeague({
    teams: imported.teams,
    players: imported.players,
    freeAgentIds: imported.freeAgentIds,
    season: imported.season,
    displayName: `BS Hoops ${imported.season}`,
  });

  // Real traded-pick ownership from the file → the pick-ownership registry, so
  // the inaugural draft AND future drafts convey traded picks correctly. Each
  // entry carries its own season (current or future), so a 2027 R1 already owned
  // by another team conveys when the 2027 draft arrives instead of reverting.
  const pickOwnership: Record<string, TeamId> = {};
  for (const o of imported.draftPickOwnership) {
    pickOwnership[pickKey(o.season, o.round, o.originalTeamId)] = o.ownerTeamId;
  }
  // Flag custom-roster leagues so they're excluded from the global GM board.
  league = { ...league, sportData: { ...(league.sportData as object), imported: true, pickOwnership } };
  // Live roster file: each team's generated HC becomes the real current head
  // coach (bsCoaches, refreshed weekly from ESPN). Dev coaches stay autogen.
  league = applyRealHeadCoaches(league, imported.realHeadCoaches);

  // MID-season snapshot (file in the regular season with a real schedule): the
  // league opens on the next real game day with real records so far.
  if (imported.seasonInProgress) {
    return applySeasonInProgress(
      { ...league, freeAgentIds: [...league.freeAgentIds, ...imported.draftProspectIds] },
      imported.seasonInProgress,
    );
  }

  // POST-draft snapshot (file phase ≥ RESIGN_PLAYERS): the rookies are already
  // on their teams. Skip the inaugural draft entirely and open the league at the
  // re-sign step of the offseason. Any leftover undrafted prospects fall to free
  // agency (mirrors finishInauguralDraft). The re-sign page derives each team's
  // expiring players itself, so no draft state is created.
  if (imported.draftComplete) {
    league = {
      ...league,
      currentPhase: 'offseason',
      freeAgentIds: [...league.freeAgentIds, ...imported.draftProspectIds],
      sportData: {
        ...(league.sportData as object),
        postDraftImport: true,
        // Fresh free-agency window for the offseason (parity with enterOffseason).
        faDay: 0,
        seasonStarted: false,
      },
    };
    return league;
  }

  // Imported leagues start with their upcoming draft before free agency — the
  // file is a pre-draft snapshot, so don't skip it. Round 1 uses the real ESPN
  // 2026 order (team that makes each pick, traded picks baked in); round 2 falls
  // back to the most recent completed season's reverse standings.
  if (imported.draftProspectIds.length > 0) {
    const reverseStandings = imported.draftOrderTeamIds.length === league.teams.length
      ? imported.draftOrderTeamIds
      : (league.teams as BasketballTeam[]).map(t => t.id as string);
    const idByAbbrev = new Map<string, string>();
    for (const t of league.teams as BasketballTeam[]) idByAbbrev.set(normalizeAbbrev(t.abbreviation), t.id as string);
    const espnR1 = ESPN_2026_R1_ORDER.map(a => idByAbbrev.get(normalizeAbbrev(a))).filter((id): id is string => !!id);
    const round1 = espnR1.length === league.teams.length ? espnR1 : reverseStandings;

    const picks: DraftPickSlot[] = [];
    for (let round = 1; round <= 2; round++) {
      const order = round === 1 ? round1 : reverseStandings;
      order.forEach((teamId, i) => {
        const overall = (round - 1) * order.length + i + 1;
        // R1 owner comes straight from ESPN (trades baked in) — no registry
        // re-resolution (getDraft skips inaugural drafts); R2 conveys via the
        // file's pick ownership.
        picks.push({
          overall,
          round,
          pickInRound: i + 1,
          originalTeamId: teamId as TeamId,
          teamId: round === 1 ? (teamId as TeamId) : currentOwner(league, imported.season, round, teamId as TeamId),
          isLottery: overall <= 14,
          prospectId: null,
        });
      });
    }
    const draft: DraftState = {
      season: imported.season,
      picks,
      poolIds: [...imported.draftProspectIds],
      currentPick: 0,
      complete: false,
      lotteryRevealed: true,
      scoutPoints: SCOUT_POINTS_PER_DRAFT,
      scoutLevels: {},
      watchlist: [],
      inaugural: true,
    };
    league = { ...league, sportData: { ...(league.sportData as object), draft }, currentPhase: 'offseason' };
  }
  return league;
}

