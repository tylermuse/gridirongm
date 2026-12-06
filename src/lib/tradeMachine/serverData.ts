/**
 * Server-only: builds the trade machine's data from the same two files the
 * rest of the site reads, so it stays current with the weekly roster refresh
 * and the weekly draft-order rebuild without a file of its own.
 *
 *   rosters, ratings, contracts   public/rosters (through referenceRosters)
 *   2027 picks and who owns them  public/mock/nfl-2027.json
 *
 * referenceRosters reads with node:fs, so only import this from Server
 * Components and statically built routes.
 */
import { getEraMeta, getPlayerDetails, getTeams, isIndexablePlayer } from '@/lib/data/referenceRosters';
import { teamSlug } from '@/lib/mockDraft/engine';
import { getMockDraftData } from '@/lib/mockDraft/serverData';
import type { TMData, TMPick, TMPlayer, TMTeam } from './engine';

export const TRADE_ERA = '2026';

let cache: TMData | null = null;

export function getTradeMachineData(): TMData {
  if (cache) return cache;
  const season = getEraMeta(TRADE_ERA)?.season ?? 2026;
  const mock = getMockDraftData();
  const abbrevByTid = new Map(mock.teams.map((t) => [t.tid, t.abbrev]));

  const playersByTid = new Map<number, TMPlayer[]>();
  for (const p of getPlayerDetails(TRADE_ERA)) {
    // Same reading of the roster file as the game's league import: contract.exp
    // is the year of free agency, a rookie drafted this season whose contract
    // looks expired is on a four-year deal, and nobody is younger than 20.
    let yearsLeft = Math.max(1, (p.contractExp ?? season + 1) - season);
    if (p.draft?.year === season && yearsLeft <= 1) yearsLeft = 4;
    const player: TMPlayer = {
      id: p.pid,
      name: p.name,
      pos: p.pos,
      ovr: Math.round(p.ovr),
      pot: Math.round(p.pot || p.ovr),
      age: Math.max(20, p.age ?? 24),
      salary: p.contractAmount,
      yearsLeft,
    };
    if (isIndexablePlayer(p)) player.slug = p.slug;
    const list = playersByTid.get(p.team.tid) ?? [];
    list.push(player);
    playersByTid.set(p.team.tid, list);
  }

  const picksByTid = new Map<number, TMPick[]>();
  for (const slot of mock.order) {
    const list = picksByTid.get(slot.tid) ?? [];
    list.push({ id: slot.dpid, round: slot.round, overall: slot.pick, from: abbrevByTid.get(slot.originalTid) ?? '' });
    picksByTid.set(slot.tid, list);
  }

  const teams: TMTeam[] = getTeams(TRADE_ERA).map((t) => ({
    abbrev: t.abbrev,
    region: t.region,
    name: t.name,
    slug: teamSlug(t),
    colors: t.colors,
    logo: t.logo,
    won: t.won ?? 0,
    lost: t.lost ?? 0,
    tied: t.tied ?? 0,
    players: (playersByTid.get(t.tid) ?? []).sort((x, y) => y.ovr - x.ovr),
    picks: (picksByTid.get(t.tid) ?? []).sort((x, y) => x.overall - y.overall),
  }));

  cache = { season, draftYear: mock.draftYear, asOf: mock.asOf, teams };
  return cache;
}
