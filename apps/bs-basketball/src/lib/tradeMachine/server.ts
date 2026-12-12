/**
 * Server-only: the real 2026-27 league behind the public trade machine.
 *
 * Built from the roster file a new real-season league imports
 * (public/rosters/ROSTER_FILE, refreshed weekly), through the game's own import
 * (convertBbgmLeague + leagueFromImport), so player ids, contracts, cap status,
 * pick ownership and the AI's verdicts match what the player gets in the game.
 * Reads with node:fs; import only from Server Components and route handlers.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { PlayerId, TeamId } from '@bs/core/adapter';
import { basketballTeamCapStatus, basketballTradeValue, type BasketballPlayer, type BasketballTeam } from '@bs/sport-basketball';
import { convertBbgmLeague, type BbgmLeagueFile } from '../data/leagueImport';
import { leagueFromImport } from '../league/fromImport';
import type { BasketballLeagueState } from '../persistence/db';
import { evaluateTrade, type TradeSideInput } from '../trade';
import { getTeamPicks, pickLabel, pickValue } from '../trade/picks';
import { CAP_TIER_LABEL, ROSTER_FILE, getLeague2026 } from '../content/rosters2026';
import { MAX_ASSETS_PER_SIDE, type TMData, type TMSide, type TMTeam, type TMVerdict } from './types';

let leagueCache: BasketballLeagueState | null = null;
let dataCache: TMData | null = null;

function tradeLeague(): BasketballLeagueState {
  if (leagueCache) return leagueCache;
  const file = path.join(process.cwd(), 'public', 'rosters', ROSTER_FILE);
  const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as BbgmLeagueFile;
  leagueCache = leagueFromImport(convertBbgmLeague(raw));
  return leagueCache;
}

const seasonLabel = (s: number) => `${s}-${String((s + 1) % 100).padStart(2, '0')}`;

function rosterOf(league: BasketballLeagueState, team: BasketballTeam): BasketballPlayer[] {
  return team.playerIds.map(id => league.players[id] as BasketballPlayer | undefined).filter((p): p is BasketballPlayer => !!p);
}

function salaryOf(p: BasketballPlayer, season: number): number {
  const y = p.contract?.years?.find(cy => cy.season === season);
  return y ? y.baseSalary + y.proratedBonus : 0;
}

function capTierLabel(payroll: number, s: ReturnType<typeof basketballTeamCapStatus>): string {
  if (payroll > s.secondApron) return CAP_TIER_LABEL['second-apron'];
  if (payroll > s.firstApron) return CAP_TIER_LABEL['first-apron'];
  if (payroll > s.taxThreshold) return CAP_TIER_LABEL.taxpayer;
  if (payroll > s.cap) return CAP_TIER_LABEL['over-cap'];
  return CAP_TIER_LABEL['under-cap'];
}

export function getTradeMachineData(): TMData {
  if (dataCache) return dataCache;
  const league = tradeLeague();
  const season = league.currentSeason;
  const summary = getLeague2026();
  const slugByAbbrev = new Map(summary.teams.map(t => [t.abbrev, t] as const));

  const teams: TMTeam[] = (league.teams as BasketballTeam[]).map(team => {
    const roster = rosterOf(league, team);
    const cap = basketballTeamCapStatus(roster, season);
    const ref = slugByAbbrev.get(team.abbreviation);
    return {
      abbrev: team.abbreviation,
      slug: ref?.slug ?? team.abbreviation.toLowerCase(),
      city: team.city,
      name: team.name,
      color: team.primaryColor,
      record: team.record ? `${team.record.wins}–${team.record.losses}` : null,
      payroll: cap.payroll,
      capTier: capTierLabel(cap.payroll, cap),
      players: roster
        .map(p => ({
          id: p.id as string,
          name: `${p.firstName} ${p.lastName}`.trim(),
          pos: p.sportData.position,
          ovr: Math.round(p.ratings.overall),
          pot: Math.round(p.development?.potential ?? p.ratings.overall),
          age: p.age,
          salary: salaryOf(p, season),
          yearsLeft: p.contract?.years?.filter(y => y.season >= season).length ?? 0,
          value: basketballTradeValue(p, { season }),
          injury: p.injury ? p.injury.type || 'Injured' : null,
        }))
        .sort((a, b) => b.ovr - a.ovr || b.value - a.value),
      picks: getTeamPicks(league, team.id).map(pk => ({ id: pk.id, label: pickLabel(league, pk), value: pickValue(league, pk) })),
    };
  }).sort((a, b) => `${a.city} ${a.name}`.localeCompare(`${b.city} ${b.name}`));

  const capRef = basketballTeamCapStatus([], season);
  dataCache = {
    season,
    seasonLabel: seasonLabel(season),
    cap: capRef.cap,
    taxLine: capRef.taxThreshold,
    firstApron: capRef.firstApron,
    secondApron: capRef.secondApron,
    teams,
  };
  return dataCache;
}

export type EvaluateResult = { ok: true; verdict: TMVerdict } | { ok: false; error: string };

/** Validate a proposed deal against the real league and run the game's evaluator. */
export function evaluateTradeMachine(a: TMSide, b: TMSide): EvaluateResult {
  const league = tradeLeague();
  const byAbbrev = new Map((league.teams as BasketballTeam[]).map(t => [t.abbreviation, t] as const));
  const ta = byAbbrev.get(a.team);
  const tb = byAbbrev.get(b.team);
  if (!ta || !tb) return { ok: false, error: 'Unknown team.' };
  if (ta.id === tb.id) return { ok: false, error: 'Pick two different teams.' };

  const toInput = (team: BasketballTeam, side: TMSide): TradeSideInput | string => {
    if (side.players.length + side.picks.length > MAX_ASSETS_PER_SIDE) return `Up to ${MAX_ASSETS_PER_SIDE} assets per side.`;
    const own = new Set(team.playerIds as string[]);
    if (side.players.some(id => !own.has(id))) return `${team.city} doesn't have one of those players.`;
    const picks = new Set(getTeamPicks(league, team.id).map(p => p.id));
    if (side.picks.some(id => !picks.has(id))) return `${team.city} doesn't own one of those picks.`;
    return { teamId: team.id as TeamId, playerIds: side.players as PlayerId[], pickIds: side.picks };
  };
  const ia = toInput(ta, a);
  const ib = toInput(tb, b);
  if (typeof ia === 'string') return { ok: false, error: ia };
  if (typeof ib === 'string') return { ok: false, error: ib };
  if (!ia.playerIds.length && !ia.pickIds?.length && !ib.playerIds.length && !ib.pickIds?.length) {
    return { ok: false, error: 'Add players or picks to the deal.' };
  }

  const ev = evaluateTrade(league, [ia, ib]);
  const abbrevOf = new Map([[ta.id, ta.abbreviation], [tb.id, tb.abbreviation]]);
  return {
    ok: true,
    verdict: {
      legal: ev.legal,
      bothAccept: ev.legal && ev.allAccept,
      summary: ev.summary,
      warnings: ev.warnings,
      teams: ev.perTeam.map(t => ({
        abbrev: abbrevOf.get(t.teamId) ?? String(t.teamId),
        accepts: t.willAccept,
        salaryOk: t.capCompliant,
        reasoning: t.reasoning,
        valueIn: Math.round(t.valueIn),
        valueOut: Math.round(t.valueOut),
        salaryOut: t.capDetail.outgoingSalary,
        salaryIn: t.capDetail.incomingSalary,
        maxSalaryIn: t.capDetail.maxIncomingAllowed,
        payrollAfter: t.postCap.payroll,
        capTierAfter: capTierLabel(t.postCap.payroll, t.postCap),
      })),
    },
  };
}
