'use client';

import { NOTABLE_MIN_OVR } from '@/lib/engine/tradeRequests';
import { useState, useEffect, useMemo, useRef, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useRouter } from 'next/navigation';
import { useGameStore, flushToStorage, pickTradeValue } from '@/lib/engine/store';
import { getTeamStrategy } from '@/lib/engine/teamStrategy';
import { evaluateTradeOffer } from '@/lib/engine/tradeEvaluator';
import { PlayerModal } from '@/components/game/PlayerModal';
import { GameShell } from '@/components/game/GameShell';
import { SpectatorBanner } from '@/components/game/SpectatorBanner';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { useBusyAction } from '@/components/ui/useBusyAction';
import { TeamRosterModal } from '@/components/game/TeamRosterModal';
import { GmCallPanel, gmPersonaFor } from '@/components/game/GmCallPanel';
import { useSubscription } from '@/components/providers/SubscriptionProvider';
import { trackEvent } from '@bs/core/analytics/track';
import { gameWeekKey, isTeamCoolingOff } from '@/lib/gmCall/callLocal';
import type { TradeOffer } from '@/lib/engine/tradeEvaluator';
import { formatRecord, type Player, type DraftPick, type Position, type Team } from '@/types';
import { POSITIONS, getUnamortizedBonus } from '@/types';
import { TeamLogo } from '@/components/ui/TeamLogo';
import { TeamQuickNav } from '@/components/game/TeamQuickNav';
import { calculateSchemeFit, schemeFitDot, schemeFitColor } from '@/lib/engine/coaching';
import { isDraftPickSpent } from '@/lib/engine/draftPicks';
import { pricingHref } from '@bs/core/analytics/paywall';

/** A pick that can still go in a trade: not used yet and its draft isn't over. */
function isPickTradeable(pk: DraftPick): boolean {
  const state = useGameStore.getState();
  return pk.year >= state.season && !isDraftPickSpent(pk, state);
}

function ratingColor(val: number): string {
  if (val >= 80) return 'text-green-600';
  if (val >= 65) return 'text-blue-600';
  if (val >= 50) return 'text-amber-600';
  return 'text-red-600';
}

function statLine(p: Player): string {
  const s = p.stats;
  if (s.gamesPlayed === 0) return '';
  switch (p.position) {
    case 'QB': return `${s.passYards} YDS · ${s.passTDs} TD · ${s.interceptions} INT`;
    case 'RB': return `${s.rushYards} YDS · ${s.rushTDs} TD`;
    case 'WR': case 'TE': return `${s.receptions} REC · ${s.receivingYards} YDS · ${s.receivingTDs} TD`;
    case 'DL': case 'LB': return `${s.tackles} TKL · ${s.sacks.toFixed(1)} SCK`;
    case 'CB': case 'S': return `${s.tackles} TKL · ${s.defensiveINTs} INT`;
    case 'K': return `${s.fieldGoalsMade}/${s.fieldGoalAttempts} FG`;
    default: return `${s.gamesPlayed} GP`;
  }
}

const POSITION_VALUE_MULT: Record<string, number> = {
  QB: 1.3, RB: 0.9, WR: 1.05, TE: 0.85, OL: 1.05,
  DL: 1.1, LB: 1.0, CB: 1.1, S: 0.95, K: 0.15, P: 0.10,
};

function playerTradeValue(player: Player): number {
  const ageMultiplier =
    player.age <= 25 ? 1.3 :
    player.age <= 27 ? 1.1 :
    player.age <= 29 ? 1.0 :
    player.age <= 31 ? 0.7 :
    player.age <= 33 ? 0.45 : 0.2;
  const posMultiplier = POSITION_VALUE_MULT[player.position] ?? 1.0;
  // Mirror the engine-side curve in store.ts (cubic, 50 OVR floor) so the
  // displayed trade value matches what AI evaluators decide on.
  const normalized = Math.max(0, (player.ratings.overall - 50) / 45);
  const base = Math.pow(normalized, 3) * 4500;
  const potBonus = Math.max(0, player.potential - player.ratings.overall) * 5;
  const rawValue = (base + potBonus) * ageMultiplier * posMultiplier;
  const contractCost = Math.max(0, player.contract.salary - 8) * player.contract.yearsLeft * 0.8;
  let contractMult = 1.0;
  if (player.contract.yearsLeft <= 0) contractMult = 0.10;
  else if (player.contract.yearsLeft === 1) contractMult = 0.40;
  else if (player.contract.yearsLeft === 2) contractMult = 0.70;
  return Math.round((rawValue - contractCost) * contractMult);
}

// pickTradeValue is imported from the store — single source of truth. The
// previous local copy relied on a mutable module-level cache that was often
// stale or empty at render time, producing fallback mid-round values for
// every pick and undervaluing top-of-round picks. (Claude sanity check 4/17.)

function StrategyBadge({ label }: { label: string }) {
  const color = label === 'Win Now' ? 'text-red-600' : label === 'Contending' ? 'text-green-600' : label === 'Developing' ? 'text-blue-600' : 'text-[var(--text-sec)]';
  return <span className={`text-[10px] font-medium ${color}`}>{label}</span>;
}

/** Generate a one-line motivation explaining why the AI team wants this trade */
function getTradeMotivation(
  team: { record: { wins: number; losses: number }; totalPayroll: number; salaryCap: number; city: string },
  roster: { age: number; ratings: { overall: number }; position: string }[],
  offeredPlayers: { age: number; ratings: { overall: number }; contract: { salary: number } }[],
  receivedPlayers: { age: number; ratings: { overall: number }; contract: { salary: number } }[],
  offeredPicks: unknown[],
  receivedPicks: unknown[],
): string {
  const strategy = getTeamStrategy(team, roster);
  const avgAge = roster.length > 0 ? roster.reduce((s, p) => s + p.age, 0) / roster.length : 26;
  const capSpace = team.salaryCap - team.totalPayroll;
  const netSalary = offeredPlayers.reduce((s, p) => s + p.contract.salary, 0) - receivedPlayers.reduce((s, p) => s + p.contract.salary, 0);
  const gettingYounger = receivedPlayers.length > 0 && offeredPlayers.length > 0 &&
    receivedPlayers.reduce((s, p) => s + p.age, 0) / receivedPlayers.length < offeredPlayers.reduce((s, p) => s + p.age, 0) / offeredPlayers.length;
  const gettingPicks = receivedPicks.length > offeredPicks.length;
  const shedSalary = netSalary > 5;

  if (strategy === 'Rebuilding') {
    if (gettingPicks) return `${team.city} is rebuilding and wants draft capital to accelerate their rebuild.`;
    if (shedSalary) return `${team.city} is in teardown mode — clearing salary to create cap flexibility.`;
    if (gettingYounger) return `${team.city} is getting younger as part of their rebuild.`;
    return `${team.city} is rebuilding and looking for future assets.`;
  }
  if (strategy === 'Win Now') {
    if (offeredPlayers.some(p => p.ratings.overall >= 75)) return `${team.city} is going all-in and trading proven talent to fill a need.`;
    if (gettingPicks) return `${team.city} is pivoting — stockpiling picks after a disappointing stretch.`;
    return `${team.city} is in win-now mode and looking to upgrade their roster.`;
  }
  if (strategy === 'Contending') {
    if (shedSalary) return `${team.city} is managing their cap to stay competitive long-term.`;
    if (gettingYounger) return `${team.city} is retooling with younger talent while staying competitive.`;
    return `${team.city} sees a chance to improve their roster for a playoff push.`;
  }
  // Developing
  if (gettingYounger) return `${team.city} is investing in youth development.`;
  if (gettingPicks) return `${team.city} wants picks to build through the draft.`;
  if (capSpace < 10) return `${team.city} needs cap relief to sign their own players.`;
  return `${team.city} sees a fit and wants to make a move.`;
}

function ValueAssessmentBadge({ assessment }: { assessment: string }) {
  if (assessment === 'fair') return <Badge variant="green">Fair</Badge>;
  if (assessment === 'lopsided-you-win') return <Badge variant="blue">You Win</Badge>;
  return <Badge variant="red">They Win</Badge>;
}

// ---------------------------------------------------------------------------
// Trade Grade Computation
// ---------------------------------------------------------------------------

type TradeGrade = 'A+' | 'A' | 'B+' | 'B' | 'C' | 'D' | 'F';

function computeTradeGrade(userReceiveValue: number, userSendValue: number): TradeGrade {
  const total = Math.max(userReceiveValue + userSendValue, 1);
  const pctDiff = ((userReceiveValue - userSendValue) / total) * 200; // percentage difference scaled
  if (pctDiff > 25) return 'A+';
  if (pctDiff > 15) return 'A';
  if (pctDiff > 5) return 'B+';
  if (pctDiff > -5) return 'B';
  if (pctDiff > -15) return 'C';
  if (pctDiff > -25) return 'D';
  return 'F';
}

function tradeGradeColor(grade: TradeGrade): string {
  if (grade === 'A+' || grade === 'A') return 'bg-green-100 text-green-700 border-green-300';
  if (grade === 'B+' || grade === 'B') return 'bg-blue-100 text-blue-700 border-blue-300';
  if (grade === 'C') return 'bg-amber-100 text-amber-700 border-amber-300';
  return 'bg-red-100 text-red-700 border-red-300';
}

function tradeGradeCardStyle(grade: TradeGrade): string {
  if (grade === 'A+' || grade === 'A') return 'border-green-400 bg-green-50/30';
  if (grade === 'D' || grade === 'F') return 'border-red-300 bg-red-50/30';
  return '';
}

function TradeValueBar({ userReceiveValue, userSendValue }: { userReceiveValue: number; userSendValue: number }) {
  const total = Math.max(userReceiveValue + userSendValue, 1);
  const yourPct = Math.max(2, Math.min(98, (userReceiveValue / total) * 100));
  const favorsYou = yourPct >= 50;
  const diff = yourPct - 50;
  const label = diff > 5 ? 'Great Deal' : diff > -5 ? 'Fair Trade' : diff > -15 ? 'Slight Overpay' : 'Bad Deal';
  const labelColor = diff > 5 ? 'text-green-600' : diff > -5 ? 'text-[var(--text-sec)]' : diff > -15 ? 'text-amber-600' : 'text-red-600';
  return (
    <div>
      <div className="flex h-2.5 rounded-full overflow-hidden bg-[var(--surface-2)] mt-2">
        <div className={`${favorsYou ? 'bg-green-500' : 'bg-red-400'}`} style={{ width: `${yourPct}%` }} />
        <div className={`${favorsYou ? 'bg-green-200' : 'bg-red-200'}`} style={{ width: `${100 - yourPct}%` }} />
      </div>
      <div className="flex justify-between items-center text-xs mt-1">
        <span className="text-[var(--text-sec)]">{Math.round(yourPct)}%</span>
        <span className={`font-bold ${labelColor}`}>{label}</span>
        <span className="text-[var(--text-sec)]">{Math.round(100 - yourPct)}%</span>
      </div>
    </div>
  );
}

type TradeSortKey = 'ovr' | 'pos' | 'salary' | 'years' | 'value' | 'age';

function SortableTradeTable({
  players: rawPlayers,
  selectedIds,
  toggleSelect,
  playerTradeValue: ptv,
  onPlayerClick,
}: {
  players: Player[];
  selectedIds: string[];
  toggleSelect: (id: string) => void;
  playerTradeValue: (p: Player) => number;
  onPlayerClick?: (id: string) => void;
}) {
  const [sortKey, setSortKey] = useState<TradeSortKey>('ovr');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const toggle = (key: TradeSortKey) => {
    if (sortKey === key) setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setSortKey(key); setSortDir(key === 'pos' ? 'asc' : 'desc'); }
  };

  const sorted = [...rawPlayers].sort((a, b) => {
    let cmp = 0;
    switch (sortKey) {
      case 'ovr': cmp = a.ratings.overall - b.ratings.overall; break;
      case 'pos': cmp = a.position.localeCompare(b.position); break;
      case 'salary': cmp = a.contract.salary - b.contract.salary; break;
      case 'years': cmp = a.contract.yearsLeft - b.contract.yearsLeft; break;
      case 'value': cmp = ptv(a) - ptv(b); break;
      case 'age': cmp = a.age - b.age; break;
    }
    return sortDir === 'asc' ? cmp : -cmp;
  });

  const arrow = (key: TradeSortKey) => sortKey === key ? (sortDir === 'desc' ? ' ↓' : ' ↑') : '';
  const hdr = (key: TradeSortKey, label: string) => (
    <th className="pb-1 px-1 cursor-pointer hover:text-[var(--text)] select-none whitespace-nowrap" onClick={() => toggle(key)}>
      {label}{arrow(key)}
    </th>
  );

  return (
    <div className="overflow-x-auto max-h-[350px] overflow-y-auto">
      <table className="w-full text-xs">
        <thead className="sticky top-0 bg-[var(--surface)] text-[var(--text-sec)] text-[10px] uppercase tracking-wider">
          <tr>
            <th className="pb-1 w-5"></th>
            {hdr('pos', 'Pos')}
            <th className="pb-1 px-1 text-left">Player</th>
            {hdr('ovr', 'OVR')}
            {hdr('age', 'Age')}
            {hdr('salary', 'Salary')}
            {hdr('years', 'Yrs')}
            {hdr('value', 'Pts')}
          </tr>
        </thead>
        <tbody>
          {sorted.map(p => (
            <tr
              key={p.id}
              className={`border-t border-[var(--border)] cursor-pointer hover:bg-[var(--surface-2)] transition-colors duration-150 ${selectedIds.includes(p.id) ? 'bg-blue-50' : ''}`}
              onClick={() => toggleSelect(p.id)}
            >
              <td className="py-1 pl-1"><input type="checkbox" checked={selectedIds.includes(p.id)} readOnly className="accent-blue-500 pointer-events-none" /></td>
              <td className="py-1 px-1"><Badge size="sm">{p.position}</Badge></td>
              <td className="py-1 px-1 font-medium truncate max-w-[120px]">
                {onPlayerClick ? (
                  <button onClick={(e) => { e.stopPropagation(); onPlayerClick(p.id); }} className="hover:text-blue-600 transition-colors text-left">
                    {p.firstName} {p.lastName}
                  </button>
                ) : (
                  <>{p.firstName} {p.lastName}</>
                )}
              </td>
              <td className={`py-1 px-1 font-bold text-center ${ratingColor(p.ratings.overall)}`}>{p.ratings.overall}</td>
              <td className="py-1 px-1 text-center text-[var(--text-sec)]">{p.age}</td>
              <td className="py-1 px-1 text-right text-[var(--text-sec)]">${p.contract.salary.toFixed(1)}M</td>
              <td className="py-1 px-1 text-center text-[var(--text-sec)]">{p.contract.yearsLeft}</td>
              <td className="py-1 px-1 text-right text-[var(--text-sec)]">~{Math.round(ptv(p))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Trade Finder — scans AI rosters for tradeable players
// ---------------------------------------------------------------------------

interface TradeablePlayer {
  player: Player;
  teamId: string;
  tradeValue: number;
  estimatedCost: string; // human-readable
  whyAvailable: string[]; // tags for why this player might be available
}

function findTradeablePlayers(
  players: Player[],
  teams: { id: string; abbreviation: string; record: { wins: number; losses: number }; totalPayroll: number; salaryCap: number }[],
  userTeamId: string | null,
): TradeablePlayer[] {
  const all: TradeablePlayer[] = [];

  for (const team of teams) {
    if (team.id === userTeamId) continue;

    const roster = players
      .filter(p => p.teamId === team.id && !p.retired)
      .sort((a, b) => b.ratings.overall - a.ratings.overall);

    if (roster.length === 0) continue;

    // Top 3 players by OVR are untouchable
    const top3Ids = new Set(roster.slice(0, 3).map(p => p.id));

    // Group by position to find depth surplus
    const byPos = new Map<string, Player[]>();
    for (const p of roster) {
      const list = byPos.get(p.position) ?? [];
      list.push(p);
      byPos.set(p.position, list);
    }

    // Team strategy for "why available" tags
    const strategy = team.record ? getTeamStrategy(team, roster) : 'Developing';

    for (const p of roster) {
      // Skip top 3
      if (top3Ids.has(p.id)) continue;

      // Skip K/P — almost never worth trading for
      if (p.position === 'K' || p.position === 'P') continue;

      // Skip very low value players
      const tv = playerTradeValue(p);
      if (tv < 30) continue;

      // Determine if this position has depth surplus (>= 2 at position above them)
      const posPlayers = byPos.get(p.position) ?? [];
      const betterAtPos = posPlayers.filter(pp => pp.ratings.overall > p.ratings.overall).length;
      const isDepthSurplus = betterAtPos >= 2;

      // Only include players that are NOT the #1 at their position (unless surplus)
      const isStarter = betterAtPos === 0;
      if (isStarter && !isDepthSurplus) continue;

      // Estimate cost in human-readable terms
      let estimatedCost: string;
      if (tv >= 120) estimatedCost = '1st + player';
      else if (tv >= 90) estimatedCost = '1st round pick';
      else if (tv >= 55) estimatedCost = '2nd round pick';
      else if (tv >= 35) estimatedCost = '3rd-4th round pick';
      else estimatedCost = 'Late round pick';

      // "Why available?" tags
      const whyAvailable: string[] = [];
      if (isDepthSurplus) whyAvailable.push('Depth surplus');
      if (strategy === 'Rebuilding') whyAvailable.push('Rebuilding');
      if (p.contract.yearsLeft <= 1) whyAvailable.push('Expiring');
      if (p.contract.salary > 15 && team.totalPayroll > team.salaryCap * 0.9) whyAvailable.push('Cap dump');

      all.push({ player: p, teamId: team.id, tradeValue: tv, estimatedCost, whyAvailable });
    }
  }

  // Sort by trade value descending
  all.sort((a, b) => b.tradeValue - a.tradeValue);
  return all;
}

// ---------------------------------------------------------------------------
// Trade Recommendations — AI-suggested trades based on user needs
// ---------------------------------------------------------------------------

interface TradeRecommendation {
  target: Player;
  targetTeamId: string;
  why: string;
  estimatedCostLabel: string;
  suggestedSendPlayerIds: string[];
  suggestedSendPickIds: string[];
  score: number;
}

function generateRecommendedTrades(
  allTradeable: TradeablePlayer[],
  userRoster: Player[],
  userTeam: Team,
  weakPositions: string[],
  players: Player[],
): TradeRecommendation[] {
  if (!userTeam || weakPositions.length === 0) return [];

  const recommendations: TradeRecommendation[] = [];
  const usedPositions = new Map<string, number>(); // track per-position count

  for (const tp of allTradeable) {
    const pos = tp.player.position;
    const isNeed = weakPositions.includes(pos);
    if (!isNeed) continue;

    // Max 2 per position for diversity
    const posCount = usedPositions.get(pos) ?? 0;
    if (posCount >= 2) continue;

    // Score: OVR base + scheme fit + age bonus - salary penalty
    const schemeFit = calculateSchemeFit(tp.player, userTeam);
    const schemeFitBonus = schemeFit === 'great' ? 20 : schemeFit === 'poor' ? -10 : 0;
    const ageBonus = tp.player.age <= 26 ? 15 : tp.player.age >= 31 ? -10 : 0;
    const salaryPenalty = Math.max(0, tp.player.contract.salary - 10) * 1.5;
    const score = tp.player.ratings.overall * 1.5 + schemeFitBonus + ageBonus - salaryPenalty;

    // Build "WHY" reason
    const needRank = weakPositions.indexOf(pos) + 1;
    const reasons: string[] = [];
    reasons.push(`Your #${needRank} need is ${pos}`);
    if (schemeFit === 'great') reasons.push('fits your scheme');
    if (tp.player.age <= 26) reasons.push('young and developing');
    else if (tp.player.contract.yearsLeft <= 1) reasons.push('expiring deal');

    const targetTeamRoster = players.filter(p => p.teamId === tp.teamId && !p.retired);
    // Check if selling team is rebuilding
    const sellerTeam = useGameStore.getState().teams.find(t => t.id === tp.teamId);
    if (sellerTeam) {
      const sellerStrategy = getTeamStrategy(sellerTeam, targetTeamRoster);
      if (sellerStrategy === 'Rebuilding') reasons.push('seller is rebuilding');
    }

    // Suggest trade package from user's assets
    const suggestedSendPlayerIds: string[] = [];
    const suggestedSendPickIds: string[] = [];
    const tv = tp.tradeValue;

    // Map estimated cost to user's actual picks
    const availablePicks = userTeam.draftPicks
      .filter(pk => isPickTradeable(pk))
      .sort((a, b) => a.round - b.round);

    if (tv >= 120 && availablePicks.length > 0) {
      // 1st + player: find a low-OVR bench player at a surplus position
      const firstRound = availablePicks.find(pk => pk.round === 1);
      if (firstRound) suggestedSendPickIds.push(firstRound.id);
      // Find a low-value bench player to sweeten
      const surplusPlayer = userRoster
        .filter(p => !weakPositions.includes(p.position) && p.ratings.overall < 70)
        .sort((a, b) => a.ratings.overall - b.ratings.overall)[0];
      if (surplusPlayer) suggestedSendPlayerIds.push(surplusPlayer.id);
    } else if (tv >= 90) {
      const firstRound = availablePicks.find(pk => pk.round === 1);
      if (firstRound) suggestedSendPickIds.push(firstRound.id);
    } else if (tv >= 55) {
      const secondRound = availablePicks.find(pk => pk.round === 2);
      if (secondRound) suggestedSendPickIds.push(secondRound.id);
      else if (availablePicks.length > 0) suggestedSendPickIds.push(availablePicks[0].id);
    } else if (tv >= 35) {
      const midRound = availablePicks.find(pk => pk.round >= 3 && pk.round <= 4);
      if (midRound) suggestedSendPickIds.push(midRound.id);
      else if (availablePicks.length > 0) suggestedSendPickIds.push(availablePicks[availablePicks.length - 1].id);
    } else {
      const lateRound = availablePicks.find(pk => pk.round >= 5);
      if (lateRound) suggestedSendPickIds.push(lateRound.id);
      else if (availablePicks.length > 0) suggestedSendPickIds.push(availablePicks[availablePicks.length - 1].id);
    }

    recommendations.push({
      target: tp.player,
      targetTeamId: tp.teamId,
      why: reasons.join(' · '),
      estimatedCostLabel: tp.estimatedCost,
      suggestedSendPlayerIds,
      suggestedSendPickIds,
      score,
    });

    usedPositions.set(pos, posCount + 1);
  }

  // Sort by score, take top 5
  return recommendations.sort((a, b) => b.score - a.score).slice(0, 5);
}

type SortOption = 'value' | 'ovr' | 'fit' | 'cheapest' | 'youngest';

function TradeFinderContent({
  players,
  teams,
  userTeamId,
  isTradeOpen,
  phase,
  week,
  season,
  upcomingDraftYear,
  tradeDeadlineWeek,
  onPlayerClick,
  onTeamClick,
  onProposeTrade,
}: {
  players: Player[];
  teams: { id: string; name: string; city: string; abbreviation: string; primaryColor: string; secondaryColor: string; logoUrl?: string; record: { wins: number; losses: number }; totalPayroll: number; salaryCap: number; draftPicks: DraftPick[] }[];
  userTeamId: string | null;
  isTradeOpen: boolean;
  phase: string;
  week: number;
  season: number;
  upcomingDraftYear: number;
  tradeDeadlineWeek: number;
  onPlayerClick: (id: string) => void;
  onTeamClick: (id: string) => void;
  onProposeTrade: (teamId: string, playerIds: string[], sendPlayerIds?: string[], sendPickIds?: string[]) => void;
}) {
  // Get full user team for scheme fit calculation
  const fullUserTeam = useGameStore.getState().teams.find(t => t.id === userTeamId);

  // Find user's top 4 weakest positions
  const userRoster = players.filter(p => p.teamId === userTeamId && !p.retired);
  const ROSTER_MIN: Record<string, number> = { QB: 2, RB: 2, WR: 3, TE: 2, OL: 5, DL: 4, LB: 3, CB: 3, S: 2, K: 1, P: 1 };
  const posNeeds: { pos: string; urgency: number }[] = [];
  for (const pos of POSITIONS) {
    const atPos = userRoster.filter(p => p.position === pos).sort((a, b) => b.ratings.overall - a.ratings.overall);
    const bestOvr = atPos[0]?.ratings.overall ?? 0;
    const count = atPos.length;
    const minCount = ROSTER_MIN[pos] ?? 2;
    let urgency = 0;
    if (count === 0) urgency = 100;
    else if (count < minCount) urgency = 80 + (minCount - count) * 5;
    else if (bestOvr < 70) urgency = 70 - bestOvr;
    if (urgency > 0) posNeeds.push({ pos, urgency });
  }
  const weakPositions = posNeeds.sort((a, b) => b.urgency - a.urgency).slice(0, 4).map(n => n.pos);

  const defaultPos = weakPositions[0] as Position | undefined;
  const [posFilter, setPosFilter] = useState<Position | ''>(defaultPos ?? '');
  const [sortBy, setSortBy] = useState<SortOption>('value');
  const [browseLimit, setBrowseLimit] = useState(25);

  if (!isTradeOpen) {
    return (
      <Card>
        <div className="text-center py-8 text-[var(--text-sec)]">
          <p className="font-semibold">Trade window is closed.</p>
          <p className="text-sm mt-1">The Trade Finder is available when trades are open.</p>
        </div>
      </Card>
    );
  }

  const userTeam = teams.find(t => t.id === userTeamId);
  const allTradeable = findTradeablePlayers(players, teams, userTeamId);

  // Generate recommended trades
  const recommendations = fullUserTeam
    ? generateRecommendedTrades(allTradeable, userRoster, fullUserTeam, weakPositions, players)
    : [];

  // Filter & sort for browse
  const browsePlayers = posFilter
    ? allTradeable.filter(t => t.player.position === posFilter)
    : [...allTradeable];

  // Sort
  if (sortBy === 'ovr') browsePlayers.sort((a, b) => b.player.ratings.overall - a.player.ratings.overall);
  else if (sortBy === 'fit' && fullUserTeam) {
    const fitOrder = { great: 0, neutral: 1, poor: 2 } as const;
    browsePlayers.sort((a, b) => {
      const fa = fitOrder[calculateSchemeFit(a.player, fullUserTeam)];
      const fb = fitOrder[calculateSchemeFit(b.player, fullUserTeam)];
      return fa - fb || b.tradeValue - a.tradeValue;
    });
  } else if (sortBy === 'cheapest') browsePlayers.sort((a, b) => a.player.contract.salary - b.player.contract.salary);
  else if (sortBy === 'youngest') browsePlayers.sort((a, b) => a.player.age - b.player.age);
  // 'value' is already the default sort from findTradeablePlayers

  const displayPlayers = browsePlayers.slice(0, browseLimit);

  // Cap space
  const capSpace = userTeam ? userTeam.salaryCap - userTeam.totalPayroll : 0;
  const userPicks = userTeam?.draftPicks.filter(pk => pk.year >= upcomingDraftYear && isPickTradeable(pk)) ?? [];

  return (
    <div className="space-y-6">
      {/* ── YOUR SITUATION ── */}
      <Card>
        <div className="flex items-start justify-between">
          <div>
            <div className="flex items-center gap-3 mb-2">
              {userTeam && (
                <TeamLogo abbreviation={userTeam.abbreviation} primaryColor={userTeam.primaryColor} secondaryColor={userTeam.secondaryColor} logoUrl={userTeam.logoUrl} size="sm" />
              )}
              <div>
                <h3 className="font-bold text-sm">{userTeam?.city} {userTeam?.name}</h3>
                <span className="text-xs text-[var(--text-sec)]">
                  {userTeam?.record.wins}-{userTeam?.record.losses}
                  {phase === 'regular' && ` · Week ${week}`}
                </span>
              </div>
            </div>
            {weakPositions.length > 0 && (
              <div className="flex items-center gap-1.5 mt-2">
                <span className="text-[10px] font-bold text-[var(--text-sec)] uppercase">Needs:</span>
                {weakPositions.map(pos => (
                  <Badge key={pos} size="sm" variant="amber">{pos}</Badge>
                ))}
              </div>
            )}
          </div>
          <div className="text-right text-xs space-y-1">
            <div>
              <span className="text-[var(--text-sec)]">Cap Space: </span>
              <span className={`font-bold ${capSpace < 5 ? 'text-red-600' : capSpace < 15 ? 'text-amber-600' : 'text-green-600'}`}>
                ${Math.round(capSpace)}M
              </span>
            </div>
            <div>
              <span className="text-[var(--text-sec)]">Draft Picks: </span>
              <span className="font-medium">{userPicks.length > 0 ? userPicks.map(pk => `R${pk.round}`).join(', ') : 'None'}</span>
            </div>
            {phase === 'regular' && (
              <div>
                <span className="text-[var(--text-sec)]">Deadline: </span>
                <span className="font-medium">{Math.max(0, tradeDeadlineWeek + 1 - week)} week{tradeDeadlineWeek + 1 - week !== 1 ? 's' : ''}</span>
              </div>
            )}
          </div>
        </div>
      </Card>

      {/* ── RECOMMENDED TRADES ── */}
      {recommendations.length > 0 && (
        <div>
          <h3 className="text-sm font-bold uppercase text-[var(--text-sec)] mb-3">Recommended Trades</h3>
          <div className="space-y-3">
            {recommendations.map(rec => {
              const team = teams.find(t => t.id === rec.targetTeamId);
              if (!team) return null;
              const fit = fullUserTeam ? calculateSchemeFit(rec.target, fullUserTeam) : 'neutral';
              return (
                <Card key={rec.target.id}>
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex-1">
                      <div className="flex items-center gap-2 mb-1">
                        <Badge size="sm" variant="amber">{rec.target.position}</Badge>
                        <button
                          onClick={() => onPlayerClick(rec.target.id)}
                          className="font-bold text-sm hover:text-blue-600 transition-colors"
                        >
                          {rec.target.firstName} {rec.target.lastName}
                        </button>
                        <span className={`text-xs font-bold ${ratingColor(rec.target.ratings.overall)}`}>
                          {rec.target.ratings.overall} OVR
                        </span>
                        {fit !== 'neutral' && (
                          <span className={`text-[10px] ${schemeFitColor(fit)}`}>
                            {schemeFitDot(fit)}
                          </span>
                        )}
                        <span className="text-[10px] text-[var(--text-sec)]">{rec.target.age}y</span>
                        <span className="text-[10px] text-[var(--text-sec)]">${rec.target.contract.salary.toFixed(1)}M · {rec.target.contract.yearsLeft}yr</span>
                      </div>
                      <div className="flex items-center gap-2 mb-2">
                        <button
                          onClick={() => onTeamClick(rec.targetTeamId)}
                          className="text-[10px] text-[var(--text-sec)] hover:text-blue-600 transition-colors"
                        >
                          {team.abbreviation}
                        </button>
                        <span className="text-[10px] text-[var(--text-sec)]">·</span>
                        <span className="text-[10px] text-[var(--text-sec)]">Est. cost: {rec.estimatedCostLabel}</span>
                      </div>
                      <p className="text-xs text-amber-700 bg-amber-50 px-2 py-1 rounded inline-block">
                        {rec.why}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      onClick={() => onProposeTrade(
                        rec.targetTeamId,
                        [rec.target.id],
                        rec.suggestedSendPlayerIds,
                        rec.suggestedSendPickIds,
                      )}
                    >
                      Propose Trade
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>
        </div>
      )}

      {/* ── BROWSE ALL ── */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-bold uppercase text-[var(--text-sec)]">Browse Players</h3>
          <div className="flex items-center gap-2">
            <select
              value={posFilter}
              onChange={e => { setPosFilter(e.target.value as Position | ''); setBrowseLimit(25); }}
              className="px-2 py-1 text-xs bg-[var(--surface-2)] border border-[var(--border)] rounded-lg"
            >
              <option value="">All Positions</option>
              {POSITIONS.map(pos => (
                <option key={pos} value={pos}>{pos}{weakPositions.includes(pos) ? ' (need)' : ''}</option>
              ))}
            </select>
            <select
              value={sortBy}
              onChange={e => setSortBy(e.target.value as SortOption)}
              className="px-2 py-1 text-xs bg-[var(--surface-2)] border border-[var(--border)] rounded-lg"
            >
              <option value="value">Best Value</option>
              <option value="ovr">Best OVR</option>
              <option value="fit">Best Scheme Fit</option>
              <option value="cheapest">Cheapest</option>
              <option value="youngest">Youngest</option>
            </select>
          </div>
        </div>

        <Card>
          {/* Header row */}
          <div className="flex items-center gap-2 py-1 px-2 text-[10px] font-bold text-[var(--text-sec)] uppercase border-b border-[var(--border)] mb-1">
            <span className="w-8">Pos</span>
            <span className="flex-1">Player</span>
            <span className="w-10 text-right">OVR</span>
            <span className="w-6 text-center">Fit</span>
            <span className="w-8 text-right">Age</span>
            <span className="w-24 text-right">Contract</span>
            <span className="w-16 text-right">Cost</span>
            <span className="w-24 text-right">Team</span>
            <span className="w-24"></span>
          </div>

          <div className="space-y-0">
            {displayPlayers.map(tp => {
              const isNeed = weakPositions.includes(tp.player.position);
              const team = teams.find(t => t.id === tp.teamId);
              const fit = fullUserTeam ? calculateSchemeFit(tp.player, fullUserTeam) : 'neutral';
              return (
                <div key={tp.player.id} className={`flex items-center gap-2 py-1.5 px-2 rounded hover:bg-[var(--surface-2)] ${isNeed ? 'bg-amber-50/50' : ''}`}>
                  <Badge size="sm" variant={isNeed ? 'amber' : 'default'}>{tp.player.position}</Badge>
                  <button
                    onClick={() => onPlayerClick(tp.player.id)}
                    className="text-sm hover:text-blue-600 transition-colors flex-1 text-left truncate"
                  >
                    {tp.player.firstName} {tp.player.lastName}
                  </button>
                  <span className={`text-xs font-bold w-10 text-right ${ratingColor(tp.player.ratings.overall)}`}>
                    {tp.player.ratings.overall}
                  </span>
                  <span className="w-6 text-center text-[10px]">
                    {fit !== 'neutral' && (
                      <span className={schemeFitColor(fit)} title={fit === 'great' ? 'Great scheme fit' : 'Poor scheme fit'}>
                        {schemeFitDot(fit)}
                      </span>
                    )}
                  </span>
                  <span className="text-[10px] text-[var(--text-sec)] w-8 text-right">{tp.player.age}y</span>
                  <span className="text-[10px] text-[var(--text-sec)] w-24 text-right">${tp.player.contract.salary.toFixed(1)}M · {tp.player.contract.yearsLeft}yr</span>
                  <span className="text-[10px] text-[var(--text-sec)] w-16 text-right">{tp.estimatedCost}</span>
                  <button
                    onClick={() => onTeamClick(tp.teamId)}
                    className="text-[10px] text-[var(--text-sec)] hover:text-blue-600 w-24 text-right truncate"
                  >
                    {team?.abbreviation}
                    {tp.whyAvailable.length > 0 && (
                      <span className="ml-1 text-[9px] text-amber-600">
                        {tp.whyAvailable[0]}
                      </span>
                    )}
                  </button>
                  <div className="w-24 flex justify-end">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => onProposeTrade(tp.teamId, [tp.player.id])}
                      className="text-[10px] px-2 py-0.5"
                    >
                      Propose
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>

          {browsePlayers.length > browseLimit && (
            <button
              onClick={() => setBrowseLimit(prev => prev + 25)}
              className="w-full text-center text-xs text-blue-600 hover:underline mt-3 py-2"
            >
              Show more ({browsePlayers.length - browseLimit} remaining)
            </button>
          )}

          {browsePlayers.length === 0 && (
            <div className="text-center py-8 text-[var(--text-sec)]">
              No tradeable players found{posFilter ? ` at ${posFilter}` : ''}.
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

export default function TradesPageWrapper() {
  return (
    <Suspense>
      <TradesPage />
    </Suspense>
  );
}

function TradesPage() {
  const router = useRouter();
  const fromDraftRef = useRef(false);
  const {
    phase, week, season, players, teams, userTeamId,
    draftOrder, tradeProposals, executeTrade, generateCounterOffer, respondToTradeProposal, rejectAllTradeProposals,
    solicitTradingBlockProposals, leagueSettings, tradeRumors, currentDraftYear: storeDraftYear, champions,
  } = useGameStore();
  const isSpectator = useGameStore(s => s.isSpectator ?? false);
  // The "next" draft year for trade context. During the draft phase, the store
  // holds it explicitly. Otherwise, the post-this-season draft is state.season+1
  // unless we're in the very first offseason of a pre-draft variant (no
  // champions yet AND year=season picks still unconsumed).
  const upcomingDraftYear = (() => {
    if (storeDraftYear) return storeDraftYear;
    const hasUnconsumedSeasonPicks = teams.some(t =>
      t.draftPicks.some(pk => pk.year === season && !pk.playerId),
    );
    if (hasUnconsumedSeasonPicks && champions.length === 0) return season;
    return season + 1;
  })();
  const godMode = leagueSettings?.godMode ?? false;

  // Helper that binds the current teams list to pickTradeValue. The engine's
  // exported function takes optional teams; bind once so every call site sees
  // the same record-aware value (previously stale cache caused wild swings).
  // During the draft the order is set, so a pick is worth its real slot: the
  // same number every AI trade path uses (proposeTrade, the block, counters).
  const draftPickOrder = useGameStore(s => s.draftPickOrder);
  const pickValue = (pk: DraftPick) => pickTradeValue(pk, teams, draftPickOrder);

  const [selectedTeamId, setSelectedTeamId] = useState('');
  const [offeredPlayerIds, setOfferedPlayerIds] = useState<string[]>([]);
  const [offeredPickIds, setOfferedPickIds] = useState<string[]>([]);
  const [receivedPlayerIds, setReceivedPlayerIds] = useState<string[]>([]);
  const [receivedPickIds, setReceivedPickIds] = useState<string[]>([]);
  const [tradeResult, setTradeResult] = useState<'accepted' | 'rejected' | null>(null);
  const [rejectionReason, setRejectionReason] = useState<string | null>(null);
  // Page-level confirmation of the last completed trade. Lives above the tabs so
  // it survives the things that used to swallow the success message: accepting
  // an incoming offer (the old banner only rendered on the Propose tab) and an
  // accepted counter (its proposal card — and the message inside — unmounts).
  const [completedTrade, setCompletedTrade] = useState<{
    teamId: string;
    got: string[];
    gave: string[];
    via: 'offer' | 'incoming' | 'counter' | 'call';
  } | null>(null);
  const completedTradeRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (completedTrade) completedTradeRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [completedTrade]);
  const [activeTab, setActiveTab] = useState<'incoming' | 'propose' | 'block' | 'finder'>('incoming');
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null);
  const [viewTeamId, setViewTeamId] = useState<string | null>(null);
  const [showAllRumors, setShowAllRumors] = useState(false);

  // Counter-offer state
  const [counteringProposalId, setCounteringProposalId] = useState<string | null>(null);
  const [counterOfferedPlayerIds, setCounterOfferedPlayerIds] = useState<string[]>([]);
  const [counterOfferedPickIds, setCounterOfferedPickIds] = useState<string[]>([]);
  const [counterReceivedPlayerIds, setCounterReceivedPlayerIds] = useState<string[]>([]);
  const [counterReceivedPickIds, setCounterReceivedPickIds] = useState<string[]>([]);
  const [counterResult, setCounterResult] = useState<'accepted' | 'rejected' | null>(null);
  // Why the last counter failed + how many times in a row. Re-submitting a rejected
  // counter used to leave the DOM untouched, so it read as a dead button (24 of 61
  // Submit Counter clicks in the Oct 2026 interaction report).
  const [counterReason, setCounterReason] = useState<string | null>(null);
  const [counterAttempt, setCounterAttempt] = useState(0);

  // Trading block state
  const [blockedPlayerIds, setBlockedPlayerIds] = useState<string[]>([]);
  const [blockedPickIds, setBlockedPickIds] = useState<string[]>([]);
  const [seekPositions, setSeekPositions] = useState<Position[]>([]);
  const [seekDraftPicks, setSeekDraftPicks] = useState(false);
  const [blockSolicited, setBlockSolicited] = useState(false);
  // Outcome of the last Ask/Refresh. Re-asking often returns an identical
  // result (or the store bails silently on a low-value block), which left the
  // page untouched — Refresh Proposals was a top dead/rage click.
  const [blockSolicitNote, setBlockSolicitNote] = useState<string | null>(null);
  const { busy: simBusy, run: runSim } = useBusyAction();
  const [blockSort, setBlockSort] = useState<'ovr' | 'pos' | 'age' | 'salary'>('ovr');
  const [blockSortDir, setBlockSortDir] = useState<'asc' | 'desc'>('desc');

  // Handle ?block=PLAYER_ID from roster page or ?counter=PROPOSAL_ID from popup
  const searchParams = useSearchParams();
  useEffect(() => {
    const blockPlayerId = searchParams.get('block');
    if (blockPlayerId) {
      setBlockedPlayerIds(prev => prev.includes(blockPlayerId) ? prev : [...prev, blockPlayerId]);
      setActiveTab('block');
    }
    const counterProposalId = searchParams.get('counter');
    if (counterProposalId) {
      const proposal = tradeProposals.find(p => p.id === counterProposalId && p.status === 'pending');
      if (proposal) {
        setActiveTab('incoming');
        handleStartCounter(counterProposalId);
      }
    }
    // Handle ?team=TEAM_ID&pick=PICK_ID from draft page (pre-populate trade for a specific pick)
    const teamParam = searchParams.get('team');
    const pickParam = searchParams.get('pick');
    const ownPick = searchParams.get('own') === '1'; // trading away our own pick
    if (pickParam) {
      if (ownPick) {
        // Trading away our own pick — pre-add to offered picks, no team pre-selected
        setOfferedPickIds(prev => prev.includes(pickParam) ? prev : [...prev, pickParam]);
      } else if (teamParam) {
        // Trading for another team's pick — pre-select team and add to received picks
        setSelectedTeamId(teamParam);
        setReceivedPickIds(prev => prev.includes(pickParam) ? prev : [...prev, pickParam]);
      }
      setActiveTab('propose');
    } else if (teamParam && !blockPlayerId) {
      // Pre-select team for trade (e.g. from PlayerModal "Trade for" button)
      setSelectedTeamId(teamParam);
      const targetParam = searchParams.get('target');
      if (targetParam) {
        // Pre-select the target player to receive in the trade
        setReceivedPlayerIds(prev => prev.includes(targetParam) ? prev : [...prev, targetParam]);
      }
      setActiveTab('propose');
    }
    if (searchParams.get('from') === 'draft') {
      fromDraftRef.current = true;
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const userTeam = teams.find(t => t.id === userTeamId);
  const aiTeams = teams.filter(t => t.id !== userTeamId).sort((a, b) => a.abbreviation.localeCompare(b.abbreviation));
  const selectedAITeam = teams.find(t => t.id === selectedTeamId);

  // ─── GM Trade Calls (spec §5.4) ───
  // The server says whether this player can call right now; Premium only,
  // and GM_CALLS=admin hides the button from everyone but admins.
  const { hasFeature } = useSubscription();
  const callTier: 'free' | 'premium' = hasFeature('ai_commentary') ? 'premium' : 'free';
  const [gmCallAccess, setGmCallAccess] = useState<{ enabled: boolean; eligible: boolean; reason?: string } | null>(null);
  const [gmCallTeamId, setGmCallTeamId] = useState<string | null>(null);
  const [gmCallOpening, setGmCallOpening] = useState<TradeOffer | null>(null);
  // A gate message, shown beside the button that was tapped: 'propose' or an incoming offer's id.
  const [gmCallNote, setGmCallNote] = useState<{ code: 'sign_in' | 'premium_required' | 'daily_limit' | 'phones_busy' | 'cooloff'; where: string } | null>(null);
  // Set when the open call is a GM calling about one of their trade offers.
  const [gmCallProposalId, setGmCallProposalId] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch('/api/gm-call/session')
      .then(r => (r.ok ? r.json() : null))
      .then(j => { if (!cancelled && j && typeof j.enabled === 'boolean') setGmCallAccess(j); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [gmCallTeamId]);
  const gmCallWeekKey = gameWeekKey(season, phase, week);
  const gmCallButtonViewed = useRef(false);

  // Compute pick number label (e.g., "#21") for current-year picks.
  // During draft phase, derive from `draftOrder` (the authoritative source the
  // draft page uses) so the numbers always match. Outside the draft phase,
  // fall back to a stable sort by original team record.
  const pickNumberMap = useMemo(() => {
    const map = new Map<string, number>(); // pickId → overall pick number
    const draftYear = upcomingDraftYear;
    const picksPerRound = teams.length;
    const totalPicks = picksPerRound * 7;

    // ── Path 1: during draft phase, use draftPickOrder (authoritative) ──
    // draftPickOrder is the slot → pick.id sequence the engine actually uses.
    // Matching by team + round instead would mis-assign slot labels when a
    // team owns multiple picks in the same round (e.g. Dallas at #12 and #20)
    // because the "find first matching round-1 pick" can pick up the wrong id.
    if (phase === 'draft') {
      const state = useGameStore.getState();
      const draftPickOrder = state.draftPickOrder;
      if (draftPickOrder && draftPickOrder.length > 0) {
        // draftResults has the already-completed overall picks
        for (const result of state.draftResults) {
          const team = teams.find(t => t.id === result.teamId);
          if (!team) continue;
          const matched = team.draftPicks.find(pk =>
            pk.year === draftYear && pk.round === result.round && pk.playerId === result.playerId,
          );
          if (matched) map.set(matched.id, result.overallPick);
        }
        // draftPickOrder covers every pick id in slot order. Use its index
        // as the overall pick number directly.
        for (let i = 0; i < draftPickOrder.length; i++) {
          const pickId = draftPickOrder[i];
          if (!map.has(pickId)) map.set(pickId, i + 1);
        }
        return map;
      }

      // Legacy fallback: saves without draftPickOrder use the old per-team
      // round lookup. Less accurate but preserves old-save behavior.
      const draftResultsList = state.draftResults;
      for (const result of draftResultsList) {
        const team = teams.find(t => t.id === result.teamId);
        if (!team) continue;
        const matched = team.draftPicks.find(pk =>
          pk.year === draftYear && pk.round === result.round && pk.playerId === result.playerId,
        );
        if (matched) map.set(matched.id, result.overallPick);
      }
      const currentOverall = totalPicks - draftOrder.length + 1;
      const usedPickIds = new Set<string>();
      for (let i = 0; i < draftOrder.length; i++) {
        const overallPickNum = currentOverall + i;
        const round = Math.ceil(overallPickNum / picksPerRound);
        const ownerId = draftOrder[i];
        const team = teams.find(t => t.id === ownerId);
        if (!team) continue;
        const pick = team.draftPicks.find(pk =>
          pk.year === draftYear && pk.round === round && !pk.playerId && !usedPickIds.has(pk.id),
        );
        if (pick) {
          map.set(pick.id, overallPickNum);
          usedPickIds.add(pick.id);
        }
      }
      return map;
    }

    // ── Path 2: outside the draft phase — estimate from current records ──
    const allPicks = teams.flatMap(t =>
      t.draftPicks.filter(pk => pk.year === draftYear),
    );
    if (allPicks.length === 0) return map;
    // Nothing to project from until a game has been played: with every team 0-0
    // this sort left picks in team-list order, so the first team in the file was
    // labelled "Pick #1" and the last "Pick #32". Show the round alone instead.
    if (!teams.some(t => t.record.wins + t.record.losses + (t.record.ties ?? 0) > 0)) return map;

    const winPct = (r: { wins: number; losses: number }) => r.wins + r.losses > 0 ? r.wins / (r.wins + r.losses) : 0;
    allPicks.sort((a, b) => {
      if (a.round !== b.round) return a.round - b.round;
      const aTeam = teams.find(t => t.id === a.originalTeamId);
      const bTeam = teams.find(t => t.id === b.originalTeamId);
      const aWp = aTeam ? winPct(aTeam.record) : 0.5;
      const bWp = bTeam ? winPct(bTeam.record) : 0.5;
      return aWp - bWp;
    });

    let overallPick = 0;
    allPicks.forEach((pk) => {
      overallPick++;
      map.set(pk.id, overallPick);
    });
    return map;
  }, [phase, draftOrder, teams, upcomingDraftYear]);

  // GM call button: these hooks sit above the spectator early return.
  const gmTradeOpen = ['resigning', 'draft', 'freeAgency', 'offseason', 'preseason'].includes(phase)
    || (phase === 'regular' && week <= (leagueSettings?.tradeDeadlineWeek ?? 12) + 1);
  const showGmCallButton = !!selectedTeamId && gmTradeOpen && !isSpectator && !!gmCallAccess?.enabled;
  useEffect(() => {
    if (showGmCallButton && !gmCallButtonViewed.current) {
      gmCallButtonViewed.current = true;
      trackEvent('gm_call_button_view', { tier: callTier });
    }
  }, [showGmCallButton, callTier]);
  useEffect(() => { setGmCallNote(null); }, [selectedTeamId]);

  // Spectator early-return placed AFTER all hooks to keep React's hooks
  // contract (same hook count every render). Tofftanaut report 4/27 PM:
  // /trades was crashing the GameShell error boundary in spectator leagues.
  if (isSpectator) {
    return (
      <GameShell>
        <div className="max-w-6xl mx-auto">
          <SpectatorBanner />
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-6 py-12 text-center">
            <div className="text-3xl mb-3">🤝</div>
            <h2 className="text-xl font-black mb-1">Trades — Read-only</h2>
            <p className="text-sm text-[var(--text-sec)] max-w-md mx-auto">
              Spectator leagues run AI-only. Watch trade rumors and league moves develop in the news feed instead.
            </p>
          </div>
        </div>
      </GameShell>
    );
  }

  // Only show pick numbers for the upcoming draft — future years' orders are unknown
  const currentDraftYear = upcomingDraftYear;

  function pickLabel(pk: { id: string; year: number; round: number; originalTeamId: string; ownerTeamId: string }) {
    const num = pk.year === currentDraftYear ? pickNumberMap.get(pk.id) : undefined;
    const origTeam = pk.originalTeamId !== pk.ownerTeamId ? teams.find(t => t.id === pk.originalTeamId) : null;
    const via = origTeam ? ` (via ${origTeam.abbreviation})` : '';
    if (num) return `${pk.year} Round ${pk.round}, Pick #${num}${via}`;
    return `${pk.year} Round ${pk.round}${via}`;
  }

  // Snapshot a finished deal for the confirmation banner. `players`/`teams` here
  // are this render's (pre-trade) values, so labels resolve even though the
  // store has already moved the assets.
  function recordCompletedTrade(
    via: 'offer' | 'incoming' | 'counter' | 'call',
    teamId: string,
    gavePlayerIds: string[], gavePickIds: string[],
    gotPlayerIds: string[], gotPickIds: string[],
  ) {
    const allPicks = teams.flatMap(t => t.draftPicks);
    const describe = (playerIds: string[], pickIds: string[]) => [
      ...playerIds.flatMap(id => {
        const p = players.find(pl => pl.id === id);
        return p ? [`${p.position} ${p.firstName} ${p.lastName}`] : [];
      }),
      ...pickIds.flatMap(id => {
        const pk = allPicks.find(x => x.id === id);
        return pk ? [pickLabel(pk)] : [];
      }),
    ];
    setCompletedTrade({
      teamId,
      via,
      got: describe(gotPlayerIds, gotPickIds),
      gave: describe(gavePlayerIds, gavePickIds),
    });
  }

  // Compute team average OVR (top 22 starters, like a real depth chart)
  function teamAvgOvr(teamId: string, addPlayerIds: string[] = [], removePlayerIds: string[] = []): number {
    const removeSet = new Set(removePlayerIds);
    const roster = players
      .filter(p => p.teamId === teamId && !p.retired && !removeSet.has(p.id))
      .concat(addPlayerIds.map(id => players.find(p => p.id === id)).filter(Boolean) as Player[])
      .sort((a, b) => b.ratings.overall - a.ratings.overall)
      .slice(0, 22);
    if (roster.length === 0) return 0;
    return Math.round(roster.reduce((s, p) => s + p.ratings.overall, 0) / roster.length * 10) / 10;
  }

  const userRoster = players
    .filter(p => p.teamId === userTeamId && !p.retired)
    .sort((a, b) => b.ratings.overall - a.ratings.overall);

  const aiRoster = selectedAITeam
    ? players.filter(p => p.teamId === selectedAITeam.id && !p.retired)
        .sort((a, b) => b.ratings.overall - a.ratings.overall)
    : [];

  // Trades allowed during regular season (before deadline) and all offseason phases
  const offseasonPhases = ['resigning', 'draft', 'freeAgency', 'offseason', 'preseason'];
  const tradeDeadlineWeek = leagueSettings?.tradeDeadlineWeek ?? 12;
  // Trades stay open through the deadline week + 1 (close after simming the week after deadline)
  const isTradeOpen = offseasonPhases.includes(phase) || (phase === 'regular' && week <= tradeDeadlineWeek + 1);


  /** The access, cap and cool-off checks before any call. Returns false (and shows why beside `where`) if it can't start. */
  function gmCallAllowed(teamId: string, where: string): boolean {
    if (!gmCallAccess) return false;
    const reason = gmCallAccess.eligible ? null : gmCallAccess.reason;
    if (reason === 'sign_in') {
      setGmCallNote({ code: 'sign_in', where });
      trackEvent('gm_call_signup_prompt', { tier: callTier, direction: where === 'propose' ? 'outgoing' : 'incoming' });
      return false;
    }
    if (reason === 'premium_required' || reason === 'daily_limit' || reason === 'phones_busy') {
      setGmCallNote({ code: reason, where });
      trackEvent('gm_call_cap_hit', { tier: callTier, reason });
      return false;
    }
    if (reason) return false;
    if (isTeamCoolingOff(teamId, gmCallWeekKey)) {
      setGmCallNote({ code: 'cooloff', where });
      return false;
    }
    setGmCallNote(null);
    return true;
  }

  function handleCallGm() {
    if (!selectedTeamId || !gmCallAllowed(selectedTeamId, 'propose')) return;
    // Whatever is in the builder goes in as the opening offer (only if it asks for something).
    const hasAsk = receivedPlayerIds.length > 0 || receivedPickIds.length > 0;
    setGmCallOpening(hasAsk ? {
      counterpartTeamId: selectedTeamId,
      sendPlayerIds: offeredPlayerIds, sendPickIds: offeredPickIds,
      receivePlayerIds: receivedPlayerIds, receivePickIds: receivedPickIds,
    } : null);
    setGmCallProposalId(null);
    setGmCallTeamId(selectedTeamId);
  }

  /** "Answer" on an incoming offer: the GM calls to pitch the offer their team sent. */
  function handleAnswerCall(proposal: { id: string; proposingTeamId: string; offeredPlayerIds: string[]; offeredPickIds: string[]; requestedPlayerIds: string[]; requestedPickIds: string[] }) {
    if (!gmCallAllowed(proposal.proposingTeamId, proposal.id)) return;
    // Seen from the user's side: they send what the AI asked for and receive what it offered.
    setGmCallOpening({
      counterpartTeamId: proposal.proposingTeamId,
      sendPlayerIds: proposal.requestedPlayerIds, sendPickIds: proposal.requestedPickIds,
      receivePlayerIds: proposal.offeredPlayerIds, receivePickIds: proposal.offeredPickIds,
    });
    setGmCallProposalId(proposal.id);
    setGmCallTeamId(proposal.proposingTeamId);
  }

  function handleCallConfirm(offer: TradeOffer) {
    const result = executeTrade(
      offer.sendPlayerIds, offer.sendPickIds,
      offer.receivePlayerIds, offer.receivePickIds,
      offer.counterpartTeamId,
    );
    if (result.success) {
      recordCompletedTrade('call', offer.counterpartTeamId, offer.sendPlayerIds, offer.sendPickIds, offer.receivePlayerIds, offer.receivePickIds);
      // The deal done on the phone replaces the written offer it started from.
      if (gmCallProposalId) respondToTradeProposal(gmCallProposalId, false);
      setTradeResult(null);
      setOfferedPlayerIds([]);
      setOfferedPickIds([]);
      setReceivedPlayerIds([]);
      setReceivedPickIds([]);
    }
    return result;
  }

  function handleCallClose(lastOffer: TradeOffer | null, tradeDone: boolean) {
    // A deal walked away from stays in the builder, so Send Offer is one tap away.
    if (!tradeDone && !gmCallProposalId && lastOffer && lastOffer.counterpartTeamId === selectedTeamId) {
      setOfferedPlayerIds(lastOffer.sendPlayerIds);
      setOfferedPickIds(lastOffer.sendPickIds);
      setReceivedPlayerIds(lastOffer.receivePlayerIds);
      setReceivedPickIds(lastOffer.receivePickIds);
      setTradeResult(null);
    }
    setGmCallTeamId(null);
    setGmCallProposalId(null);
  }

  function gmCallNoteBox(where: string) {
    if (!gmCallNote || gmCallNote.where !== where) return null;
    const code = gmCallNote.code;
    return (
      <div className="mt-2 bg-blue-50 border border-blue-200 rounded-lg p-3 text-sm text-blue-800">
        {code === 'sign_in' && (<><Link href="/login" className="font-semibold underline">Sign up or sign in</Link> to call GMs and negotiate trades out loud.</>)}
        {code === 'premium_required' && (<>Calling GMs is a Premium feature. <Link href={pricingHref('trades_gm_call')} onClick={() => trackEvent('gm_call_upsell_click', { tier: callTier })} className="font-semibold underline">See Premium</Link></>)}
        {code === 'daily_limit' && <>{"You've made today's GM calls. Try again tomorrow."}</>}
        {code === 'phones_busy' && <>The phones are busy, try again tomorrow.</>}
        {code === 'cooloff' && <>{"This GM hung up on you and won't take another call until next week."}</>}
      </div>
    );
  }
  const userTeamObj = teams.find(t => t.id === userTeamId);
  const pendingProposals = tradeProposals.filter(p => {
    if (p.status !== 'pending') return false;
    // Expire proposals older than 3 weeks
    if (p.season === season && week - p.week > 3) return false;
    if (p.season < season) return false;
    // Hide stale proposals: requested players must still be on user's team
    const playersValid = p.requestedPlayerIds.every(pid => {
      const player = players.find(pl => pl.id === pid);
      return player && player.teamId === userTeamId;
    });
    // Requested picks must still be owned
    const picksValid = p.requestedPickIds.every(pkId =>
      userTeamObj?.draftPicks.some(pk => pk.id === pkId),
    );
    return playersValid && picksValid;
  });

  function togglePlayerSelect(
    playerId: string,
    list: string[],
    setter: (ids: string[]) => void,
  ) {
    if (list.includes(playerId)) setter(list.filter(id => id !== playerId));
    else setter([...list, playerId]);
    setTradeResult(null); // Clear rejection when user adjusts the deal
  }

  function togglePickSelect(
    pickId: string,
    list: string[],
    setter: (ids: string[]) => void,
  ) {
    if (list.includes(pickId)) setter(list.filter(id => id !== pickId));
    else setter([...list, pickId]);
    setTradeResult(null);
  }

  const offeredValue = offeredPlayerIds.reduce((sum, id) => {
    const p = players.find(pl => pl.id === id);
    return sum + (p ? playerTradeValue(p) : 0);
  }, 0) + offeredPickIds.reduce((sum, id) => {
    const pick = userTeam?.draftPicks.find(pk => pk.id === id);
    return sum + (pick ? pickValue(pick) : 0);
  }, 0);

  const receivedValue = receivedPlayerIds.reduce((sum, id) => {
    const p = players.find(pl => pl.id === id);
    return sum + (p ? playerTradeValue(p) : 0);
  }, 0) + receivedPickIds.reduce((sum, id) => {
    const pick = selectedAITeam?.draftPicks.find(pk => pk.id === id);
    return sum + (pick ? pickValue(pick) : 0);
  }, 0);

  const valueDiff = receivedValue - offeredValue;
  const valueLabel =
    Math.abs(valueDiff) < Math.max(offeredValue, receivedValue, 1) * 0.1 ? 'Fair trade' :
    valueDiff > 0 ? `You gain ~${Math.round(valueDiff).toLocaleString()} pts` :
    `You lose ~${Math.round(Math.abs(valueDiff)).toLocaleString()} pts`;

  function handleForceTrade() {
    if (!selectedTeamId) return;
    const result = executeTrade(
      offeredPlayerIds, offeredPickIds,
      receivedPlayerIds, receivedPickIds,
      selectedTeamId,
      true, // skipValueCheck
      true, // forceGodMode
    );
    setTradeResult(result.success ? 'accepted' : 'rejected');
    setRejectionReason(result.reason ?? null);
    if (result.success) {
      recordCompletedTrade('offer', selectedTeamId, offeredPlayerIds, offeredPickIds, receivedPlayerIds, receivedPickIds);
      setOfferedPlayerIds([]);
      setOfferedPickIds([]);
      setReceivedPlayerIds([]);
      setReceivedPickIds([]);
    }
  }

  function handleSendTrade() {
    if (!selectedTeamId) return;
    const result = executeTrade(
      offeredPlayerIds, offeredPickIds,
      receivedPlayerIds, receivedPickIds,
      selectedTeamId,
    );
    setTradeResult(result.success ? 'accepted' : 'rejected');
    setRejectionReason(result.reason ?? null);
    if (result.success) {
      recordCompletedTrade('offer', selectedTeamId, offeredPlayerIds, offeredPickIds, receivedPlayerIds, receivedPickIds);
      setOfferedPlayerIds([]);
      setOfferedPickIds([]);
      setReceivedPlayerIds([]);
      setReceivedPickIds([]);
      // Auto-redirect back to draft page if trade was initiated from there
      if (fromDraftRef.current) {
        setTimeout(() => router.push('/draft'), 1500);
      }
    }
  }

  function handleWhatMakesThisWork() {
    if (!selectedTeamId) return;
    if (receivedPlayerIds.length === 0 && receivedPickIds.length === 0) return;
    const counter = generateCounterOffer(receivedPlayerIds, receivedPickIds, selectedTeamId);
    if (counter) {
      setOfferedPlayerIds(counter.sendPlayerIds);
      setOfferedPickIds(counter.sendPickIds);
      setTradeResult(null);
      setRejectionReason(null);
      return;
    }
    // No package can fix a trade blocked for another reason (deadline, playoffs,
    // a used pick): say that reason instead of blaming the user's assets.
    const bare = evaluateTradeOffer(useGameStore.getState(), {
      counterpartTeamId: selectedTeamId,
      sendPlayerIds: [], sendPickIds: [],
      receivePlayerIds: receivedPlayerIds, receivePickIds: receivedPickIds,
    });
    const blocked = bare.blocker && bare.blocker !== 'value' && bare.blocker !== 'cap';
    // 'rejected' is what shows the message under the offer. Without it the
    // button did nothing visible when no package was found.
    setTradeResult('rejected');
    setRejectionReason(blocked
      ? bare.reason ?? null
      : '"We don\'t see a package that works. You may not have enough assets to acquire these players."');
  }

  function handleStartCounter(proposalId: string) {
    const proposal = tradeProposals.find(p => p.id === proposalId);
    if (!proposal) return;
    setCounteringProposalId(proposalId);
    // Pre-fill: what user sends (requested in proposal) and what user receives (offered in proposal)
    setCounterOfferedPlayerIds([...proposal.requestedPlayerIds]);
    setCounterOfferedPickIds([...proposal.requestedPickIds]);
    setCounterReceivedPlayerIds([...proposal.offeredPlayerIds]);
    setCounterReceivedPickIds([...proposal.offeredPickIds]);
    setCounterResult(null);
    setCounterReason(null);
    setCounterAttempt(0);
  }

  function handleCancelCounter() {
    setCounteringProposalId(null);
    setCounterOfferedPlayerIds([]);
    setCounterOfferedPickIds([]);
    setCounterReceivedPlayerIds([]);
    setCounterReceivedPickIds([]);
    setCounterResult(null);
    setCounterReason(null);
    setCounterAttempt(0);
  }

  function handleSubmitCounter(force = false) {
    const proposal = tradeProposals.find(p => p.id === counteringProposalId);
    if (!proposal) return;
    const result = executeTrade(
      counterOfferedPlayerIds, counterOfferedPickIds,
      counterReceivedPlayerIds, counterReceivedPickIds,
      proposal.proposingTeamId,
      force, // skipValueCheck
      force, // forceGodMode
    );
    setCounterResult(result.success ? 'accepted' : 'rejected');
    setCounterReason(result.success ? null : (result.reason ?? null));
    setCounterAttempt(n => (result.success ? 0 : n + 1));
    if (result.success) {
      recordCompletedTrade(
        'counter', proposal.proposingTeamId,
        counterOfferedPlayerIds, counterOfferedPickIds,
        counterReceivedPlayerIds, counterReceivedPickIds,
      );
      // Retiring the original proposal drops it from the pending list, which
      // unmounts this counter UI — so the confirmation is the page-level banner,
      // not anything rendered inside the card.
      respondToTradeProposal(proposal.id, false);
      handleCancelCounter();
    }
  }

  const counterTeam = counteringProposalId
    ? teams.find(t => t.id === tradeProposals.find(p => p.id === counteringProposalId)?.proposingTeamId)
    : null;
  const counterTeamRoster = counterTeam
    ? players.filter(p => p.teamId === counterTeam.id && !p.retired).sort((a, b) => b.ratings.overall - a.ratings.overall)
    : [];

  const counterOfferedValue = counterOfferedPlayerIds.reduce((sum, id) => {
    const p = players.find(pl => pl.id === id);
    return sum + (p ? playerTradeValue(p) : 0);
  }, 0) + counterOfferedPickIds.reduce((sum, id) => {
    const pick = userTeam?.draftPicks.find(pk => pk.id === id);
    return sum + (pick ? pickValue(pick) : 0);
  }, 0);

  const counterReceivedValue = counterReceivedPlayerIds.reduce((sum, id) => {
    const p = players.find(pl => pl.id === id);
    return sum + (p ? playerTradeValue(p) : 0);
  }, 0) + counterReceivedPickIds.reduce((sum, id) => {
    const pick = counterTeam?.draftPicks.find(pk => pk.id === id);
    return sum + (pick ? pickValue(pick) : 0);
  }, 0);

  const counterValueDiff = counterReceivedValue - counterOfferedValue;
  const counterValueLabel =
    Math.abs(counterValueDiff) < Math.max(counterOfferedValue, counterReceivedValue, 1) * 0.1 ? 'Fair trade' :
    counterValueDiff > 0 ? `You gain ~${Math.round(counterValueDiff).toLocaleString()} pts` :
    `You lose ~${Math.round(Math.abs(counterValueDiff)).toLocaleString()} pts`;

  function handleSolicitProposals() {
    runSim('block-proposals', () => {
      const before = useGameStore.getState().tradeProposals;
      solicitTradingBlockProposals(blockedPlayerIds, blockedPickIds, seekPositions, seekDraftPicks);
      const after = useGameStore.getState().tradeProposals;
      // The store replaces all pending proposals with the fresh batch, and
      // returns without touching state when the block can't draw offers.
      const offers = after.filter(p => p.status === 'pending').length;
      setBlockSolicited(true);
      setBlockSolicitNote(
        after === before
          ? 'Nothing on the block is valuable enough to draw offers. Add a stronger player or pick.'
          : offers > 0
            ? `${offers} offer${offers === 1 ? '' : 's'} in. See below.`
            : 'No offers this time. Try different assets or preferences.',
      );
    });
  }

  return (
    <GameShell>
      {/* pb-24: the trade builder's buttons are the last thing on the page; leave room to scroll them clear of the floating Booth pill. */}
      <div className="max-w-6xl mx-auto pb-24">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-6">
          <div>
            <TeamQuickNav currentPage="trades" />
            <h2 className="text-2xl font-black font-display uppercase tracking-tight">Trade Center</h2>
          </div>
          <div className="text-sm text-[var(--text-sec)]">
            {isTradeOpen
              ? `Trade deadline: After Week ${tradeDeadlineWeek + 1} (${Math.max(0, tradeDeadlineWeek + 1 - week)} week${tradeDeadlineWeek + 1 - week !== 1 ? 's' : ''} left)`
              : phase === 'regular' ? 'Trade deadline has passed. Trading reopens during the draft.' : 'Trade window closed'}
          </div>
        </div>

        {/* Trade Rumors */}
        {(tradeRumors ?? []).length > 0 && (
          <Card className="mb-6">
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle>Trade Rumors</CardTitle>
                {(() => {
                  const resolved = (tradeRumors ?? []).filter(r => r.resolved);
                  const accurate = resolved.filter(r => r.outcome === 'accurate').length;
                  return resolved.length > 0 ? (
                    <span className="text-xs text-[var(--text-sec)]">
                      Season Accuracy: {accurate}/{resolved.length} ({Math.round(accurate / resolved.length * 100)}%)
                    </span>
                  ) : null;
                })()}
              </div>
            </CardHeader>
            {(() => {
              // Trade requests fire deterministically for any sustained-
              // discontent player league-wide (no RNG gate, unlike the
              // classic star/deadline-buzz/shopping-pick rumors below, which
              // are capped at 3/week per team and only ~15-25% likely). A
              // busy week of routine depth-chart trade requests can easily
              // outnumber the classic rumors and, since this panel only
              // shows the most recent 6, bury them entirely — Tyler report:
              // "used to highlight top tier players... now it's random
              // trash guys". Reserve at least 3 of the 6 visible slots for
              // the classic rumor types when any exist, filling the rest
              // with the most recent trade requests, then re-sort back to
              // recency order so the panel still reads chronologically.
              const reversedRumors = [...(tradeRumors ?? [])].reverse();
              const spotlight = reversedRumors.filter(r => r.type !== 'trade_request');
              // Requests lead with the biggest names: rank by the player's
              // current OVR (not recency) and drop sub-notable AI-team filler
              // that older saves may already have filed. User-team requests
              // always show — that's a locker-room issue the user manages.
              const reqOvr = (r: typeof reversedRumors[number]) =>
                players.find(p => p.id === r.playerIds[0])?.ratings.overall ?? 0;
              const requests = reversedRumors
                .filter(r => r.type === 'trade_request')
                .filter(r => r.teamId === userTeamId || reqOvr(r) >= NOTABLE_MIN_OVR)
                .sort((a, b) => reqOvr(b) - reqOvr(a));
              const MAX_VISIBLE = 6;
              const spotlightCount = Math.min(spotlight.length, Math.max(3, MAX_VISIBLE - requests.length));
              const pickedIds = new Set([
                ...spotlight.slice(0, spotlightCount),
                ...requests.slice(0, MAX_VISIBLE - spotlightCount),
              ].map(r => r.id));
              const allRumors = reversedRumors.filter(r => pickedIds.has(r.id));
              return (
                <div className="relative">
                  <div className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 ${!showAllRumors ? 'max-h-[180px] sm:max-h-none overflow-hidden' : ''}`}>
                    {allRumors.map(rumor => {
                      const rumorTeam = teams.find(t => t.id === rumor.teamId);
                      const targetTeam = rumor.targetTeamId ? teams.find(t => t.id === rumor.targetTeamId) : null;
                      const rumorPlayers = rumor.playerIds.map(id => players.find(p => p.id === id)).filter(Boolean);
                      return (
                        <div key={rumor.id} className={`rounded-lg border px-3 py-2.5 ${
                          rumor.resolved
                            ? rumor.outcome === 'accurate' ? 'border-green-300 bg-green-50/50' : 'border-gray-200 bg-gray-50/50 opacity-60'
                            : rumor.type === 'deadline_buzz' ? 'border-orange-300 bg-orange-50/40' : 'border-[var(--border)] bg-[var(--surface)]'
                        }`}>
                          <div className="flex items-center gap-2 mb-1">
                            {rumorTeam && <TeamLogo abbreviation={rumorTeam.abbreviation} primaryColor={rumorTeam.primaryColor} secondaryColor={rumorTeam.secondaryColor} logoUrl={rumorTeam.logoUrl} size="sm" />}
                            {targetTeam && <><span className="text-[10px] text-[var(--text-sec)]">&</span><TeamLogo abbreviation={targetTeam.abbreviation} primaryColor={targetTeam.primaryColor} secondaryColor={targetTeam.secondaryColor} logoUrl={targetTeam.logoUrl} size="sm" /></>}
                            <div className="flex-1 min-w-0">
                              <div className="text-xs text-[var(--text-sec)]">Week {rumor.week}</div>
                            </div>
                            {rumor.type === 'deadline_buzz' && !rumor.resolved && <span className="text-[10px] font-bold text-orange-600 bg-orange-100 px-1.5 py-0.5 rounded">HOT</span>}
                            {rumor.resolved && rumor.outcome === 'accurate' && <span className="text-[10px] font-bold text-green-600 bg-green-100 px-1.5 py-0.5 rounded">CONFIRMED</span>}
                            {rumor.resolved && rumor.outcome === 'false_alarm' && <span className="text-[10px] font-bold text-[var(--text-sec)] bg-[var(--surface-2)] px-1.5 py-0.5 rounded">COLD</span>}
                          </div>
                          <div className="text-sm font-semibold leading-tight">{rumor.headline}</div>
                          <div className="text-xs text-[var(--text-sec)] mt-1 leading-snug">{rumor.detail}</div>
                          {rumorPlayers.length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-1.5">
                              {rumorPlayers.map(p => p && (
                                <button key={p.id} onClick={() => setSelectedPlayerId(p.id)} className="text-[10px] text-blue-600 hover:underline">
                                  {p.firstName[0]}. {p.lastName} ({p.position}, {p.age}yo, {p.ratings.overall} OVR, ${(p.contract.salary).toFixed(1)}M/{p.contract.yearsLeft}yr)
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  {/* Mobile fade + show more */}
                  {!showAllRumors && allRumors.length > 1 && (
                    <div className="sm:hidden">
                      <div className="absolute bottom-0 left-0 right-0 h-20 bg-gradient-to-t from-[var(--surface)] to-transparent pointer-events-none rounded-b-lg" />
                      <button
                        onClick={() => setShowAllRumors(true)}
                        className="relative w-full py-2 text-sm font-semibold text-blue-600 hover:text-blue-700 active:text-blue-800 touch-manipulation"
                      >
                        Show all {allRumors.length} trade rumors
                      </button>
                    </div>
                  )}
                  {showAllRumors && (
                    <button
                      onClick={() => setShowAllRumors(false)}
                      className="sm:hidden w-full py-2 text-sm text-[var(--text-sec)] hover:text-[var(--text)] touch-manipulation"
                    >
                      Show less
                    </button>
                  )}
                </div>
              );
            })()}
          </Card>
        )}

        {/* Trade confirmation — shown on every tab */}
        {completedTrade && (() => {
          const partner = teams.find(t => t.id === completedTrade.teamId);
          return (
            <div
              ref={completedTradeRef}
              role="status"
              aria-live="polite"
              data-testid="trade-confirmation"
              className="mb-4 bg-green-50 border border-green-300 rounded-lg p-4 flex items-start gap-3"
            >
              <span className="text-2xl leading-none">✅</span>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-bold text-green-700">
                  {completedTrade.via === 'counter' ? 'Counter accepted' : completedTrade.via === 'call' ? 'Deal done on the phone' : 'Trade accepted'}
                  {partner ? ` — deal done with ${partner.city} ${partner.name}` : ' — the deal is done'}
                </p>
                <p className="text-xs text-green-700 mt-1">
                  <span className="font-semibold">You get:</span> {completedTrade.got.length > 0 ? completedTrade.got.join(', ') : 'nothing'}
                </p>
                <p className="text-xs text-green-700 mt-0.5">
                  <span className="font-semibold">You send:</span> {completedTrade.gave.length > 0 ? completedTrade.gave.join(', ') : 'nothing'}
                </p>
                <Link href="/roster" className="inline-block text-xs font-semibold text-green-700 underline hover:text-green-900 mt-1.5">
                  View roster →
                </Link>
              </div>
              <button
                onClick={() => setCompletedTrade(null)}
                className="shrink-0 text-xs text-green-700 hover:text-green-900 font-medium"
              >
                Dismiss
              </button>
            </div>
          );
        })()}

        {/* Tabs */}
        <div className="flex gap-1 bg-[var(--surface)] border border-[var(--border)] rounded-lg p-1 mb-6 w-fit overflow-x-auto max-w-full">
          {(['incoming', 'block', 'propose', 'finder'] as const).map(tab => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`px-3 py-1.5 text-xs rounded font-medium transition-colors ${
                activeTab === tab ? 'bg-blue-600 text-white' : 'text-[var(--text-sec)] hover:text-[var(--text)] hover:bg-[var(--surface-2)]'
              }`}
            >
              {tab === 'incoming' ? (
                <span>
                  <span className="hidden sm:inline">Incoming Offers</span>
                  <span className="sm:hidden">Offers</span>
                  {pendingProposals.length > 0 && (
                    <span className="ml-1.5 bg-red-600 text-white rounded-full px-1.5 text-[10px]">
                      {pendingProposals.length}
                    </span>
                  )}
                </span>
              ) : tab === 'block' ? (
                <>
                  <span className="hidden sm:inline">Trading Block</span>
                  <span className="sm:hidden">Block</span>
                </>
              ) : tab === 'finder' ? (
                <>
                  <span className="hidden sm:inline">🔍 Trade Finder</span>
                  <span className="sm:hidden">🔍 Finder</span>
                </>
              ) : (
                <>
                  <span className="hidden sm:inline">Propose Trade</span>
                  <span className="sm:hidden">Propose</span>
                </>
              )}
            </button>
          ))}
        </div>

        {/* ─── Incoming offers ─── */}
        {activeTab === 'incoming' && (
          <div className="space-y-4">
            {pendingProposals.length > 1 && (
              <div className="flex justify-end">
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => {
                    if (!confirm(`Reject all ${pendingProposals.length} pending trade offers?`)) return;
                    rejectAllTradeProposals();
                  }}
                >
                  Reject All ({pendingProposals.length})
                </Button>
              </div>
            )}
            {pendingProposals.length === 0 ? (
              <Card>
                <div className="text-center py-12 text-[var(--text-sec)]">
                  <p>No incoming trade proposals.</p>
                  {isTradeOpen && (
                    <p className="text-sm mt-1">Use the Trading Block to solicit offers, or AI teams may propose trades during the season.</p>
                  )}
                </div>
              </Card>
            ) : (
              pendingProposals.map((proposal, proposalIdx) => {
                const proposingTeam = teams.find(t => t.id === proposal.proposingTeamId);
                const offPlayers = proposal.offeredPlayerIds.map(id => players.find(p => p.id === id)).filter(Boolean) as Player[];
                const reqPlayers = proposal.requestedPlayerIds.map(id => players.find(p => p.id === id)).filter(Boolean) as Player[];
                const offPicks = proposal.offeredPickIds.map(id =>
                  proposingTeam?.draftPicks.find(pk => pk.id === id),
                ).filter(Boolean) as DraftPick[];
                const reqPicks = proposal.requestedPickIds.map(id =>
                  userTeam?.draftPicks.find(pk => pk.id === id),
                ).filter(Boolean) as DraftPick[];

                // Compute starter-weighted OVR (top 22 starters, not full 53-man roster)
                // This makes trades of key players show meaningful OVR changes
                const starterOvr = (roster: Player[]) => {
                  if (roster.length === 0) return 60;
                  // Take top N at each position to approximate starters
                  const starterCounts: Record<string, number> = {
                    QB: 1, RB: 1, WR: 3, TE: 1, OL: 5, DL: 3, LB: 3, CB: 2, S: 2, K: 0, P: 0,
                  };
                  const starters: Player[] = [];
                  for (const [pos, count] of Object.entries(starterCounts)) {
                    const atPos = roster.filter(p => p.position === pos).sort((a, b) => b.ratings.overall - a.ratings.overall);
                    starters.push(...atPos.slice(0, count));
                  }
                  if (starters.length === 0) return Math.round(roster.reduce((s, p) => s + p.ratings.overall, 0) / roster.length);
                  return Math.round(starters.reduce((s, p) => s + p.ratings.overall, 0) / starters.length);
                };

                const userRoster = players.filter(p => p.teamId === userTeamId && !p.retired);
                const currentUserOvr = starterOvr(userRoster);
                const afterUserRoster = [
                  ...userRoster.filter(p => !reqPlayers.find(rp => rp.id === p.id)),
                  ...offPlayers,
                ];
                const afterUserOvr = starterOvr(afterUserRoster);

                // Other team's OVR change
                const otherRoster = players.filter(p => p.teamId === proposal.proposingTeamId && !p.retired);
                const currentOtherOvr = starterOvr(otherRoster);
                const afterOtherRoster = [
                  ...otherRoster.filter(p => !offPlayers.find(op => op.id === p.id)),
                  ...reqPlayers,
                ];
                const afterOtherOvr = starterOvr(afterOtherRoster);

                const userOvrDelta = afterUserOvr - currentUserOvr;

                // Trade value + grade
                const proposalReceiveValue = offPlayers.reduce((s, p) => s + playerTradeValue(p), 0)
                  + offPicks.reduce((s, pk) => s + pickValue(pk), 0);
                const proposalSendValue = reqPlayers.reduce((s, p) => s + playerTradeValue(p), 0)
                  + reqPicks.reduce((s, pk) => s + pickValue(pk), 0);
                const proposalGrade = computeTradeGrade(proposalReceiveValue, proposalSendValue);
                const proposalCardExtra = tradeGradeCardStyle(proposalGrade);

                // GM Trade Calls: the proposing GM "calls" about their offer. The newest one rings.
                const callGm = gmCallAccess?.enabled && isTradeOpen ? gmPersonaFor(useGameStore.getState(), proposal.proposingTeamId) : null;

                return (
                  <Card key={proposal.id} className={proposalCardExtra}>
                    {callGm && (
                      <div className="-mt-1 mb-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-green-200 bg-green-50 px-3 py-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-green-600 text-white" aria-hidden>
                              {proposalIdx === 0 && <span className="absolute inset-0 rounded-full bg-green-500 opacity-60 animate-ping" />}
                              <svg viewBox="0 0 24 24" className="relative h-4 w-4 fill-current"><path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z" /></svg>
                            </span>
                            <div className="min-w-0 text-sm">
                              <div className="font-bold text-green-800 leading-tight">Incoming call</div>
                              <div className="text-xs text-green-800/80 truncate">{callGm.name}, {proposingTeam?.abbreviation ?? ''} GM, wants to talk about this offer</div>
                            </div>
                          </div>
                          <button
                            onClick={() => handleAnswerCall(proposal)}
                            className="min-h-10 px-4 rounded-lg bg-green-600 text-white text-sm font-bold hover:bg-green-700"
                          >
                            Answer
                          </button>
                        </div>
                        {gmCallNoteBox(proposal.id)}
                      </div>
                    )}
                    <div className="mb-3">
                      <div className="flex items-start justify-between">
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => proposingTeam && setViewTeamId(proposingTeam.id)}
                            className="shrink-0 cursor-pointer hover:opacity-80 transition-opacity"
                          >
                            {proposingTeam && <TeamLogo abbreviation={proposingTeam.abbreviation} primaryColor={proposingTeam.primaryColor} secondaryColor={proposingTeam.secondaryColor} logoUrl={proposingTeam.logoUrl} size="sm" />}
                          </button>
                          <button onClick={() => proposingTeam && setViewTeamId(proposingTeam.id)} className="font-bold hover:text-blue-600 transition-colors">{proposingTeam?.city} {proposingTeam?.name}</button>
                          {proposingTeam && <span className="text-xs text-[var(--text-sec)]">({formatRecord(proposingTeam.record)})</span>}
                          <span className="text-xs text-[var(--text-sec)]">Week {proposal.week}</span>
                          <span className={`text-sm font-black px-2 py-0.5 rounded border ${tradeGradeColor(proposalGrade)}`}>
                            {proposalGrade}
                          </span>
                        </div>
                      <div className="flex items-center gap-2">
                        <span className={`text-xs font-bold px-2 py-0.5 rounded ${
                          userOvrDelta > 0 ? 'bg-green-100 text-green-600' :
                          userOvrDelta < 0 ? 'bg-red-100 text-red-600' :
                          'bg-amber-50 text-amber-600'
                        }`}>
                          Your OVR: <span className="text-sm">{currentUserOvr}</span> → <span className={`text-sm ${afterUserOvr > currentUserOvr ? 'text-green-600 font-bold' : afterUserOvr < currentUserOvr ? 'text-red-600 font-bold' : ''}`}>{afterUserOvr}</span>
                        </span>
                        <span className={`text-xs font-bold px-2 py-0.5 rounded ${
                          afterOtherOvr > currentOtherOvr ? 'bg-green-100 text-green-600' :
                          afterOtherOvr < currentOtherOvr ? 'bg-red-100 text-red-600' :
                          'bg-amber-50 text-amber-600'
                        }`}>
                          Their OVR: <span className="text-sm">{currentOtherOvr}</span> → <span className={`text-sm ${afterOtherOvr > currentOtherOvr ? 'text-green-600 font-bold' : afterOtherOvr < currentOtherOvr ? 'text-red-600 font-bold' : ''}`}>{afterOtherOvr}</span>
                        </span>
                      </div>
                      </div>
                      {proposingTeam && (
                        <div className="text-[11px] text-[var(--text-sec)] italic mt-1.5">
                          {getTradeMotivation(proposingTeam, otherRoster, offPlayers, reqPlayers, proposal.offeredPickIds.map(id => proposingTeam.draftPicks.find(pk => pk.id === id)).filter(Boolean), proposal.requestedPickIds.map(id => userTeam?.draftPicks.find(pk => pk.id === id)).filter(Boolean))}
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
                      <div>
                        <div className="text-xs font-bold text-green-600 mb-2">You Receive</div>
                        {offPlayers.map(p => {
                          const stats = statLine(p);
                          return (
                            <div key={p.id} className="mb-1.5">
                              <div className="flex items-center gap-2">
                                <Badge size="sm">{p.position}</Badge>
                                <button onClick={() => setSelectedPlayerId(p.id)} className="text-sm hover:text-blue-600">
                                  {p.firstName} {p.lastName}
                                </button>
                                <span className={`text-xs font-bold ${ratingColor(p.ratings.overall)}`}>{p.ratings.overall} OVR</span>
                                <span className="text-[10px] text-[var(--text-sec)]">Age {p.age}</span>
                                <span className="text-[10px] text-[var(--text-sec)]">${p.contract.salary.toFixed(1)}M · {p.contract.yearsLeft}yr</span>
                              </div>
                              {stats && <div className="text-[10px] text-[var(--text-sec)] ml-7 mt-0.5">{stats}</div>}
                            </div>
                          );
                        })}
                        {offPicks.map(pk => (
                          <div key={pk.id} className="flex items-center gap-2 mb-1 text-sm">
                            <Badge size="sm" variant="default">Pick</Badge>
                            <span>{pickLabel(pk)}</span>
                          </div>
                        ))}
                        {offPlayers.length === 0 && offPicks.length === 0 && (
                          <span className="text-sm text-[var(--text-sec)]">Nothing</span>
                        )}
                      </div>
                      <div>
                        <div className="text-xs font-bold text-red-600 mb-2">You Send</div>
                        {reqPlayers.map(p => {
                          const stats = statLine(p);
                          return (
                            <div key={p.id} className="mb-1.5">
                              <div className="flex items-center gap-2">
                                <Badge size="sm">{p.position}</Badge>
                                <button onClick={() => setSelectedPlayerId(p.id)} className="text-sm hover:text-blue-600">
                                  {p.firstName} {p.lastName}
                                </button>
                                <span className={`text-xs font-bold ${ratingColor(p.ratings.overall)}`}>{p.ratings.overall} OVR</span>
                                <span className="text-[10px] text-[var(--text-sec)]">Age {p.age}</span>
                                <span className="text-[10px] text-[var(--text-sec)]">${p.contract.salary.toFixed(1)}M · {p.contract.yearsLeft}yr</span>
                              </div>
                              {stats && <div className="text-[10px] text-[var(--text-sec)] ml-7 mt-0.5">{stats}</div>}
                            </div>
                          );
                        })}
                        {reqPicks.map(pk => (
                          <div key={pk.id} className="flex items-center gap-2 mb-1 text-sm">
                            <Badge size="sm" variant="default">Pick</Badge>
                            <span>{pickLabel(pk)}</span>
                          </div>
                        ))}
                        {reqPlayers.length === 0 && reqPicks.length === 0 && (
                          <span className="text-sm text-[var(--text-sec)]">Nothing</span>
                        )}
                      </div>
                    </div>

                    <TradeValueBar userReceiveValue={proposalReceiveValue} userSendValue={proposalSendValue} />

                    <div className="flex gap-2 mt-3">
                      <Button
                        size="sm"
                        onClick={() => {
                          const success = respondToTradeProposal(proposal.id, true);
                          if (success) {
                            recordCompletedTrade(
                              'incoming', proposal.proposingTeamId,
                              proposal.requestedPlayerIds, proposal.requestedPickIds,
                              proposal.offeredPlayerIds, proposal.offeredPickIds,
                            );
                          } else {
                            alert('Trade failed — you may be over the salary cap or the players are no longer available.');
                          }
                        }}
                        disabled={!isTradeOpen}
                      >
                        Accept Trade
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => handleStartCounter(proposal.id)}
                        disabled={!isTradeOpen || counteringProposalId === proposal.id}
                      >
                        Counter
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => respondToTradeProposal(proposal.id, false)}
                      >
                        Reject
                      </Button>
                    </div>

                    {/* Counter-offer UI */}
                    {counteringProposalId === proposal.id && (
                      <div className="mt-4 pt-4 border-t border-[var(--border)]">
                        <div className="flex items-center justify-between mb-3">
                          <h3 className="text-sm font-bold">Counter Offer to {proposingTeam?.city} {proposingTeam?.name}</h3>
                          <Button size="sm" variant="ghost" onClick={handleCancelCounter}>Cancel</Button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
                          {/* Your offer */}
                          <div className="bg-[var(--surface-2)] rounded-lg p-3">
                            <div className="flex items-center justify-between mb-2">
                              <span className="text-xs font-bold text-red-600 uppercase">You Send</span>
                              <span className="text-xs text-[var(--text-sec)]">{Math.round(counterOfferedValue)} pts</span>
                            </div>
                            <div className="text-xs font-bold text-[var(--text-sec)] uppercase mb-1">Players</div>
                            <SortableTradeTable
                              players={userRoster}
                              selectedIds={counterOfferedPlayerIds}
                              toggleSelect={(id) => togglePlayerSelect(id, counterOfferedPlayerIds, setCounterOfferedPlayerIds)}
                              playerTradeValue={playerTradeValue}
                            />
                            {userTeam && userTeam.draftPicks.filter(pk => isPickTradeable(pk)).length > 0 && (
                              <>
                                <div className="text-xs font-bold text-[var(--text-sec)] uppercase mb-1">Draft Picks</div>
                                {userTeam.draftPicks
                                  .filter(pk => isPickTradeable(pk))
                                  .sort((a, b) => a.year - b.year || a.round - b.round)
                                  .map(pk => (
                                  <label key={pk.id} className="flex items-center gap-2 py-1 cursor-pointer hover:bg-[var(--surface)] rounded px-1">
                                    <input
                                      type="checkbox"
                                      checked={counterOfferedPickIds.includes(pk.id)}
                                      onChange={() => togglePickSelect(pk.id, counterOfferedPickIds, setCounterOfferedPickIds)}
                                      className="accent-blue-500"
                                    />
                                    <span className="text-xs flex-1">{pickLabel(pk)}</span>
                                    <span className="text-[10px] text-[var(--text-sec)]">~{Math.round(pickValue(pk))}</span>
                                  </label>
                                ))}
                              </>
                            )}
                          </div>

                          {/* You receive */}
                          <div className="bg-[var(--surface-2)] rounded-lg p-3">
                            <div className="flex items-center justify-between mb-2">
                              <span className="text-xs font-bold text-green-600 uppercase">You Receive</span>
                              <span className="text-xs text-[var(--text-sec)]">{Math.round(counterReceivedValue)} pts</span>
                            </div>
                            <div className="text-xs font-bold text-[var(--text-sec)] uppercase mb-1">Players</div>
                            <SortableTradeTable
                              players={counterTeamRoster}
                              selectedIds={counterReceivedPlayerIds}
                              toggleSelect={(id) => togglePlayerSelect(id, counterReceivedPlayerIds, setCounterReceivedPlayerIds)}
                              playerTradeValue={playerTradeValue}
                            />
                            {counterTeam && counterTeam.draftPicks.filter(pk => isPickTradeable(pk)).length > 0 && (
                              <>
                                <div className="text-xs font-bold text-[var(--text-sec)] uppercase mb-1">Draft Picks</div>
                                {counterTeam.draftPicks
                                  .filter(pk => isPickTradeable(pk))
                                  .sort((a, b) => a.year - b.year || a.round - b.round)
                                  .map(pk => (
                                  <label key={pk.id} className="flex items-center gap-2 py-1 cursor-pointer hover:bg-[var(--surface)] rounded px-1">
                                    <input
                                      type="checkbox"
                                      checked={counterReceivedPickIds.includes(pk.id)}
                                      onChange={() => togglePickSelect(pk.id, counterReceivedPickIds, setCounterReceivedPickIds)}
                                      className="accent-blue-500"
                                    />
                                    <span className="text-xs flex-1">{pickLabel(pk)}</span>
                                    <span className="text-[10px] text-[var(--text-sec)]">~{Math.round(pickValue(pk))}</span>
                                  </label>
                                ))}
                              </>
                            )}
                          </div>
                        </div>

                        {/* Counter summary */}
                        <div className="flex items-center justify-between bg-[var(--surface)] border border-[var(--border)] rounded-lg p-3">
                          <div>
                            <div className="text-sm font-semibold">
                              Value: {Math.round(counterOfferedValue).toLocaleString()} → {Math.round(counterReceivedValue).toLocaleString()} pts
                              <span className={`ml-2 text-xs ${
                                Math.abs(counterValueDiff) < Math.max(counterOfferedValue, counterReceivedValue, 1) * 0.1 ? 'text-green-600' :
                                counterValueDiff > 0 ? 'text-blue-600' : 'text-amber-600'
                              }`}>
                                ({counterValueLabel})
                              </span>
                            </div>
                            {counterResult === 'rejected' && (
                              <p key={counterAttempt} className="text-sm text-red-600 mt-1 animate-nudge">
                                {counterAttempt > 1 && <span className="font-bold">Rejected again ({counterAttempt}×) — </span>}
                                {counterReason && !counterReason.startsWith('Trade value too low')
                                  ? counterReason
                                  : counterReceivedValue * 0.95 > counterOfferedValue
                                    ? `Counter rejected — they want roughly ${Math.ceil(counterReceivedValue * 0.95 - counterOfferedValue).toLocaleString()} more pts of value. Add a player or pick, or ask for less.`
                                    : 'Counter rejected — offer more value or adjust your asks.'}
                              </p>
                            )}
                          </div>
                          <Button
                            size="sm"
                            onClick={() => handleSubmitCounter(false)}
                            disabled={
                              counterResult === 'accepted' ||
                              ((counterOfferedPlayerIds.length === 0 && counterOfferedPickIds.length === 0) &&
                              (counterReceivedPlayerIds.length === 0 && counterReceivedPickIds.length === 0))
                            }
                          >
                            Submit Counter
                          </Button>
                          {godMode && (
                            <Button
                              size="sm"
                              onClick={() => handleSubmitCounter(true)}
                              disabled={
                                (counterOfferedPlayerIds.length === 0 && counterOfferedPickIds.length === 0) &&
                                (counterReceivedPlayerIds.length === 0 && counterReceivedPickIds.length === 0)
                              }
                              className="bg-yellow-500 hover:bg-yellow-600 text-white"
                            >
                              Force Counter
                            </Button>
                          )}
                        </div>
                      </div>
                    )}
                  </Card>
                );
              })
            )}

            {/* Rejected/accepted history */}
            {tradeProposals.filter(p => p.status !== 'pending').length > 0 && (
              <details className="text-sm">
                <summary className="text-[var(--text-sec)] cursor-pointer py-2">
                  Past proposals ({tradeProposals.filter(p => p.status !== 'pending').length})
                </summary>
                <div className="space-y-2 mt-2">
                  {tradeProposals.filter(p => p.status !== 'pending').map(proposal => {
                    const t = teams.find(tm => tm.id === proposal.proposingTeamId);
                    return (
                      <div key={proposal.id} className="flex items-center gap-2 text-[var(--text-sec)] p-2 rounded border border-[var(--border)]">
                        <span>{proposal.status === 'accepted' ? '✅' : '❌'}</span>
                        <span>{t?.abbreviation} — Week {proposal.week}</span>
                        <Badge size="sm" variant={proposal.status === 'accepted' ? 'green' : 'default'}>
                          {proposal.status}
                        </Badge>
                      </div>
                    );
                  })}
                </div>
              </details>
            )}
          </div>
        )}

        {/* ─── Trading Block ─── */}
        {activeTab === 'block' && (
          <div>
            {!isTradeOpen ? (
              <Card>
                <div className="text-center py-8 text-[var(--text-sec)]">
                  <p className="font-semibold">Trade window is closed.</p>
                  <p className="text-sm mt-1">Trades are allowed during Weeks 1-12 of the regular season.</p>
                </div>
              </Card>
            ) : (
              <div className="space-y-4">
                <p className="text-sm text-[var(--text-sec)]">
                  Select players and picks to put on the trading block, choose what you want in return, then ask for proposals.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-[1fr_280px] gap-4">
                  {/* Left: Players + Picks to put on block */}
                  <Card>
                    <CardHeader>
                      <CardTitle>Players &amp; Picks on the Block</CardTitle>
                      <span className="text-xs text-[var(--text-sec)]">
                        {blockedPlayerIds.length} player{blockedPlayerIds.length !== 1 ? 's' : ''},
                        {' '}{blockedPickIds.length} pick{blockedPickIds.length !== 1 ? 's' : ''}
                      </span>
                    </CardHeader>

                    <div className="mb-3">
                      <div className="max-h-[400px] overflow-y-auto">
                        <table className="w-full text-sm">
                          <thead className="sticky top-0 bg-[var(--surface)] z-10">
                            <tr className="text-[var(--text-sec)] text-[10px] uppercase tracking-wider">
                              <th className="text-left pb-1.5 pl-1 w-6"></th>
                              <th className="text-center pb-1.5 cursor-pointer select-none hover:text-[var(--text)]" onClick={() => { setBlockSort(s => s === 'pos' ? 'pos' : 'pos'); setBlockSortDir(d => blockSort === 'pos' ? (d === 'asc' ? 'desc' : 'asc') : 'asc'); }}>Pos{blockSort === 'pos' ? (blockSortDir === 'asc' ? ' ↑' : ' ↓') : ''}</th>
                              <th className="text-left pb-1.5">Player</th>
                              <th className="text-center pb-1.5 cursor-pointer select-none hover:text-[var(--text)]" onClick={() => { setBlockSort('ovr'); setBlockSortDir(d => blockSort === 'ovr' ? (d === 'asc' ? 'desc' : 'asc') : 'desc'); }}>OVR{blockSort === 'ovr' ? (blockSortDir === 'asc' ? ' ↑' : ' ↓') : ''}</th>
                              <th className="text-center pb-1.5 cursor-pointer select-none hover:text-[var(--text)]" onClick={() => { setBlockSort('age'); setBlockSortDir(d => blockSort === 'age' ? (d === 'asc' ? 'desc' : 'asc') : 'asc'); }}>Age{blockSort === 'age' ? (blockSortDir === 'asc' ? ' ↑' : ' ↓') : ''}</th>
                              <th className="text-right pb-1.5 pr-1 cursor-pointer select-none hover:text-[var(--text)]" onClick={() => { setBlockSort('salary'); setBlockSortDir(d => blockSort === 'salary' ? (d === 'asc' ? 'desc' : 'asc') : 'desc'); }}>Contract{blockSort === 'salary' ? (blockSortDir === 'asc' ? ' ↑' : ' ↓') : ''}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {[...userRoster].sort((a, b) => {
                              const dir = blockSortDir === 'asc' ? 1 : -1;
                              switch (blockSort) {
                                case 'pos': return dir * a.position.localeCompare(b.position);
                                case 'ovr': return dir * (a.ratings.overall - b.ratings.overall);
                                case 'age': return dir * (a.age - b.age);
                                case 'salary': return dir * (a.contract.salary - b.contract.salary);
                                default: return dir * (a.ratings.overall - b.ratings.overall);
                              }
                            }).map(p => (
                              <tr
                                key={p.id}
                                onClick={() => togglePlayerSelect(p.id, blockedPlayerIds, setBlockedPlayerIds)}
                                className={`border-t border-[var(--border)] cursor-pointer transition-colors duration-150 ${blockedPlayerIds.includes(p.id) ? 'bg-blue-50' : 'hover:bg-[var(--surface-2)]'}`}
                              >
                                <td className="py-1.5 pl-1">
                                  <input
                                    type="checkbox"
                                    checked={blockedPlayerIds.includes(p.id)}
                                    onChange={() => {}}
                                    className="accent-blue-500"
                                  />
                                </td>
                                <td className="py-1.5 text-center"><Badge size="sm">{p.position}</Badge></td>
                                <td className="py-1.5 text-sm truncate max-w-[140px]">{p.firstName} {p.lastName}</td>
                                <td className={`py-1.5 text-center text-xs font-bold ${ratingColor(p.ratings.overall)}`}>{p.ratings.overall}</td>
                                <td className="py-1.5 text-center text-xs text-[var(--text-sec)]">{p.age}</td>
                                <td className="py-1.5 text-right text-xs text-[var(--text-sec)] pr-1">${p.contract.salary}M/{p.contract.yearsLeft}yr</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {userTeam && userTeam.draftPicks.filter(pk => isPickTradeable(pk)).length > 0 && (
                      <div>
                        <div className="text-xs font-bold text-[var(--text-sec)] uppercase mb-2">Draft Picks</div>
                        {userTeam.draftPicks
                          .filter(pk => isPickTradeable(pk))
                          .sort((a, b) => a.year - b.year || a.round - b.round)
                          .map(pk => (
                          <label key={pk.id} className="flex items-center gap-2 py-1 cursor-pointer hover:bg-[var(--surface-2)] rounded px-1">
                            <input
                              type="checkbox"
                              checked={blockedPickIds.includes(pk.id)}
                              onChange={() => togglePickSelect(pk.id, blockedPickIds, setBlockedPickIds)}
                              className="accent-blue-500"
                            />
                            <span className="text-sm flex-1">{pickLabel(pk)}</span>
                            <span className="text-xs text-[var(--text-sec)]">~{Math.round(pickValue(pk))} pts</span>
                          </label>
                        ))}
                      </div>
                    )}
                  </Card>

                  {/* Right: Seek preferences + Submit */}
                  <div className="space-y-4">
                    <Card>
                      <CardHeader><CardTitle>Seeking in Return</CardTitle></CardHeader>
                      <p className="text-xs text-[var(--text-sec)] mb-3">
                        Select what you want back. AI teams will prioritize offering these.
                      </p>
                      <div className="text-xs font-bold text-[var(--text-sec)] uppercase mb-1">Positions</div>
                      <div className="grid grid-cols-3 gap-1 mb-3">
                        {POSITIONS.map(pos => (
                          <label key={pos} className="flex items-center gap-1.5 py-1 cursor-pointer hover:bg-[var(--surface-2)] rounded px-1">
                            <input
                              type="checkbox"
                              checked={seekPositions.includes(pos)}
                              onChange={() => {
                                if (seekPositions.includes(pos)) {
                                  setSeekPositions(seekPositions.filter(p => p !== pos));
                                } else {
                                  setSeekPositions([...seekPositions, pos]);
                                }
                              }}
                              className="accent-blue-500"
                            />
                            <span className="text-xs font-medium">{pos}</span>
                          </label>
                        ))}
                      </div>
                      <div className="border-t border-[var(--border)] pt-2">
                        <label className="flex items-center gap-1.5 py-1 cursor-pointer hover:bg-[var(--surface-2)] rounded px-1">
                          <input
                            type="checkbox"
                            checked={seekDraftPicks}
                            onChange={() => setSeekDraftPicks(!seekDraftPicks)}
                            className="accent-blue-500"
                          />
                          <span className="text-xs font-medium">Draft Picks</span>
                        </label>
                      </div>
                    </Card>

                    <Card>
                      <div className="text-center">
                        <div className="text-sm text-[var(--text-sec)] mb-3">
                          {blockedPlayerIds.length + blockedPickIds.length === 0
                            ? 'Select players or picks to put on the block'
                            : `${blockedPlayerIds.length + blockedPickIds.length} asset${blockedPlayerIds.length + blockedPickIds.length !== 1 ? 's' : ''} on the block`}
                        </div>
                        <Button
                          onClick={handleSolicitProposals}
                          busy={simBusy === 'block-proposals'}
                          disabled={(blockedPlayerIds.length === 0 && blockedPickIds.length === 0) || !!simBusy}
                          className="w-full"
                        >
                          {blockSolicited ? 'Refresh Proposals' : 'Ask for Proposals'}
                        </Button>
                        {blockSolicitNote && simBusy !== 'block-proposals' && (
                          <p className="mt-2 text-xs text-[var(--text-sec)]" aria-live="polite">
                            {blockSolicitNote}
                          </p>
                        )}
                      </div>
                    </Card>
                  </div>
                </div>

              {/* ── Inline proposals from trading block ── */}
              {blockSolicited && (() => {
                const blockProposals = tradeProposals.filter(p => p.status === 'pending');
                return blockProposals.length > 0 ? (
                  <div className="mt-6 space-y-3">
                    <h3 className="text-lg font-bold">Proposals ({blockProposals.length})</h3>
                    {blockProposals.map(proposal => {
                      const proposingTeam = teams.find(t => t.id === proposal.proposingTeamId);
                      const offPlayers = proposal.offeredPlayerIds.map(id => players.find(p => p.id === id)).filter(Boolean) as Player[];
                      const offPicks = proposal.offeredPickIds.map(id =>
                        proposingTeam?.draftPicks.find(pk => pk.id === id),
                      ).filter(Boolean) as DraftPick[];
                      // OVR impact
                      const userOvrBefore = teamAvgOvr(userTeamId);
                      const userOvrAfter = teamAvgOvr(userTeamId, proposal.offeredPlayerIds, proposal.requestedPlayerIds);
                      const userDelta = Math.round((userOvrAfter - userOvrBefore) * 10) / 10;
                      const theirOvrBefore = proposingTeam ? teamAvgOvr(proposingTeam.id) : 0;
                      const theirOvrAfter = proposingTeam ? teamAvgOvr(proposingTeam.id, proposal.requestedPlayerIds, proposal.offeredPlayerIds) : 0;
                      const theirDelta = Math.round((theirOvrAfter - theirOvrBefore) * 10) / 10;

                      // Trade value + grade for block proposals
                      const reqPlayers = proposal.requestedPlayerIds.map(id => players.find(p => p.id === id)).filter(Boolean) as Player[];
                      const reqPicks = proposal.requestedPickIds.map(id =>
                        userTeam?.draftPicks.find(pk => pk.id === id),
                      ).filter(Boolean) as DraftPick[];
                      const blockReceiveValue = offPlayers.reduce((s, p) => s + playerTradeValue(p), 0)
                        + offPicks.reduce((s, pk) => s + pickValue(pk), 0);
                      const blockSendValue = reqPlayers.reduce((s, p) => s + playerTradeValue(p), 0)
                        + reqPicks.reduce((s, pk) => s + pickValue(pk), 0);
                      const blockGrade = computeTradeGrade(blockReceiveValue, blockSendValue);
                      const blockCardExtra = tradeGradeCardStyle(blockGrade);

                      return (
                        <Card key={proposal.id} className={blockCardExtra}>
                          <div className="flex items-start justify-between gap-4">
                            <div className="flex-1">
                              <div className="flex items-center gap-2 mb-1">
                                <Badge size="sm">{proposingTeam?.abbreviation}</Badge>
                                <span className="font-bold text-sm">{proposingTeam?.city} {proposingTeam?.name}</span>
                                {proposingTeam && <span className="text-xs text-[var(--text-sec)]">({formatRecord(proposingTeam.record)})</span>}
                                <span className={`text-sm font-black px-2 py-0.5 rounded border ${tradeGradeColor(blockGrade)}`}>
                                  {blockGrade}
                                </span>
                                {proposal.valueAssessment && <ValueAssessmentBadge assessment={proposal.valueAssessment} />}
                              </div>
                              {proposingTeam && (() => {
                                const trRoster = players.filter(p => p.teamId === proposingTeam.id && !p.retired);
                                const reqP = proposal.requestedPlayerIds.map(id => players.find(p => p.id === id)).filter(Boolean) as Player[];
                                return (
                                  <div className="text-[11px] text-[var(--text-sec)] italic mb-2">
                                    {getTradeMotivation(proposingTeam, trRoster, offPlayers, reqP, proposal.offeredPickIds.map(id => proposingTeam.draftPicks.find(pk => pk.id === id)).filter(Boolean), proposal.requestedPickIds.map(id => userTeam?.draftPicks.find(pk => pk.id === id)).filter(Boolean))}
                                  </div>
                                );
                              })()}
                              <div className="text-xs text-[var(--text-sec)] uppercase font-bold mb-1">They Offer</div>
                              <div className="space-y-0.5 mb-2">
                                {offPlayers.map(p => (
                                  <div key={p.id} className="flex items-center gap-2 text-sm">
                                    <Badge size="sm">{p.position}</Badge>
                                    <button onClick={() => setSelectedPlayerId(p.id)} className="hover:underline cursor-pointer">{p.firstName} {p.lastName}</button>
                                    <span className={`text-xs font-bold ${ratingColor(p.ratings.overall)}`}>{p.ratings.overall}</span>
                                    <span className="text-xs text-[var(--text-sec)]">{p.age}y · ${p.contract.salary}M · {p.contract.yearsLeft}yr{p.contract.yearsLeft <= 1 ? ' ⚠️' : ''}</span>
                                  </div>
                                ))}
                                {offPicks.map(pk => (
                                  <div key={pk.id} className="flex items-center gap-2 text-sm">
                                    <Badge size="sm" variant="default">Pick</Badge>
                                    <span>{pickLabel(pk)}</span>
                                  </div>
                                ))}
                              </div>

                              <TradeValueBar userReceiveValue={blockReceiveValue} userSendValue={blockSendValue} />

                              {/* OVR Impact */}
                              <div className="flex gap-4 mt-2 pt-2 border-t border-[var(--border)]">
                                <div className="text-xs">
                                  <span className="text-[var(--text-sec)]">Your OVR: </span>
                                  <span className="text-sm font-bold">{userOvrBefore}</span>
                                  <span className="text-[var(--text-sec)]"> → </span>
                                  <span className={`text-sm font-bold ${userOvrAfter > userOvrBefore ? 'text-green-600' : userOvrAfter < userOvrBefore ? 'text-red-600' : ''}`}>{userOvrAfter}</span>
                                  <span className={`ml-1 font-bold ${userDelta > 0 ? 'text-green-600' : userDelta < 0 ? 'text-red-600' : 'text-[var(--text-sec)]'}`}>
                                    ({userDelta > 0 ? '+' : ''}{userDelta})
                                  </span>
                                </div>
                                <div className="text-xs">
                                  <span className="text-[var(--text-sec)]">Their OVR: </span>
                                  <span className="text-sm font-bold">{theirOvrBefore}</span>
                                  <span className="text-[var(--text-sec)]"> → </span>
                                  <span className={`text-sm font-bold ${theirOvrAfter > theirOvrBefore ? 'text-green-600' : theirOvrAfter < theirOvrBefore ? 'text-red-600' : ''}`}>{theirOvrAfter}</span>
                                  <span className={`ml-1 font-bold ${theirDelta > 0 ? 'text-green-600' : theirDelta < 0 ? 'text-red-600' : 'text-[var(--text-sec)]'}`}>
                                    ({theirDelta > 0 ? '+' : ''}{theirDelta})
                                  </span>
                                </div>
                              </div>
                            </div>
                            <div className="flex gap-2">
                              <Button size="sm" onClick={async () => {
                                const success = respondToTradeProposal(proposal.id, true);
                                if (success) {
                                  setTradeResult('accepted');
                                  const otherPending = tradeProposals.filter(p => p.id !== proposal.id && p.status === 'pending');
                                  for (const op of otherPending) respondToTradeProposal(op.id, false);
                                  setBlockSolicited(false);
                                  await flushToStorage();
                                  router.push('/');
                                } else {
                                  alert('Trade failed — you may be over the salary cap.');
                                }
                              }}>Accept</Button>
                              <Button size="sm" variant="secondary" onClick={() => {
                                handleStartCounter(proposal.id);
                                setActiveTab('incoming');
                              }}>Counter</Button>
                              <Button size="sm" variant="ghost" onClick={() => respondToTradeProposal(proposal.id, false)}>Reject</Button>
                            </div>
                          </div>
                        </Card>
                      );
                    })}
                  </div>
                ) : (
                  <div className="mt-6 text-center text-sm text-[var(--text-sec)]">
                    No teams were interested. Try adjusting your assets or preferences.
                  </div>
                );
              })()}
            </div>
            )}
          </div>
        )}

        {/* ─── Propose trade ─── */}
        {activeTab === 'propose' && (
          <div>
            {!isTradeOpen && (
              <Card>
                <div className="text-center py-8 text-[var(--text-sec)]">
                  <p className="font-semibold">Trade window is closed.</p>
                  <p className="text-sm mt-1">Trades are allowed during Weeks 1-12 of the regular season.</p>
                </div>
              </Card>
            )}

            {isTradeOpen && (
              <>
                {/* Team selector */}
                <Card className="mb-4">
                  <CardHeader><CardTitle>Select Trade Partner</CardTitle></CardHeader>
                  <select
                    value={selectedTeamId}
                    onChange={e => {
                      setSelectedTeamId(e.target.value);
                      setReceivedPlayerIds([]);
                      setReceivedPickIds([]);
                      setTradeResult(null);
                    }}
                    className="w-full px-3 py-2 text-sm bg-[var(--surface-2)] border border-[var(--border)] rounded-lg focus:outline-none focus:border-blue-500"
                  >
                    <option value="">— Choose a team —</option>
                    {aiTeams.map(t => (
                      <option key={t.id} value={t.id}>
                        {t.city} {t.name} ({formatRecord(t.record)})
                      </option>
                    ))}
                  </select>
                  {selectedTeamId && (() => {
                    const st = teams.find(t => t.id === selectedTeamId);
                    if (!st) return null;
                    const stRoster = players.filter(p => p.teamId === selectedTeamId && !p.retired);
                    const strategy = getTeamStrategy(st, stRoster);
                    return (
                      <div className="mt-2 text-xs text-[var(--text-sec)]">
                        Strategy: <StrategyBadge label={strategy} />
                        {strategy === 'Rebuilding' && ' — may accept picks for veterans'}
                        {strategy === 'Win Now' && ' — looking for proven talent'}
                        {strategy === 'Developing' && ' — building for the future'}
                        {strategy === 'Contending' && ' — open to win-now moves'}
                      </div>
                    );
                  })()}
                </Card>

                {/* Trade panels */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
                  {/* Your offer */}
                  <Card>
                    <CardHeader>
                      <CardTitle>Your Offer</CardTitle>
                      <span className="text-xs text-[var(--text-sec)]">{Math.round(offeredValue)} trade pts</span>
                    </CardHeader>
                    <div className="mb-3">
                      <div className="text-xs font-bold text-[var(--text-sec)] uppercase mb-2">Players</div>
                      <SortableTradeTable
                        players={userRoster}
                        selectedIds={offeredPlayerIds}
                        toggleSelect={(id) => togglePlayerSelect(id, offeredPlayerIds, setOfferedPlayerIds)}
                        playerTradeValue={playerTradeValue}
                        onPlayerClick={setSelectedPlayerId}
                      />
                    </div>
                    {userTeam && userTeam.draftPicks.filter(pk => isPickTradeable(pk)).length > 0 && (
                      <div>
                        <div className="text-xs font-bold text-[var(--text-sec)] uppercase mb-2">Draft Picks</div>
                        {userTeam.draftPicks
                          .filter(pk => isPickTradeable(pk))
                          .sort((a, b) => a.year - b.year || a.round - b.round)
                          .map(pk => (
                          <label key={pk.id} className="flex items-center gap-2 py-1 cursor-pointer hover:bg-[var(--surface-2)] rounded px-1">
                            <input
                              type="checkbox"
                              checked={offeredPickIds.includes(pk.id)}
                              onChange={() => togglePickSelect(pk.id, offeredPickIds, setOfferedPickIds)}
                              className="accent-blue-500"
                            />
                            <span className="text-sm flex-1">{pickLabel(pk)}</span>
                            <span className="text-xs text-[var(--text-sec)]">~{Math.round(pickValue(pk))}</span>
                          </label>
                        ))}
                      </div>
                    )}
                  </Card>

                  {/* Receiving */}
                  <Card>
                    <CardHeader>
                      <CardTitle>You Receive</CardTitle>
                      <span className="text-xs text-[var(--text-sec)]">{Math.round(receivedValue)} trade pts</span>
                    </CardHeader>
                    {!selectedAITeam ? (
                      <p className="text-sm text-[var(--text-sec)]">Select a trade partner first.</p>
                    ) : (
                      <>
                        <div className="mb-3">
                          <div className="text-xs font-bold text-[var(--text-sec)] uppercase mb-2">Players</div>
                          <SortableTradeTable
                            players={aiRoster}
                            selectedIds={receivedPlayerIds}
                            toggleSelect={(id) => togglePlayerSelect(id, receivedPlayerIds, setReceivedPlayerIds)}
                            playerTradeValue={playerTradeValue}
                          />
                        </div>
                        {selectedAITeam.draftPicks.filter(pk => isPickTradeable(pk)).length > 0 && (
                          <div>
                            <div className="text-xs font-bold text-[var(--text-sec)] uppercase mb-2">Draft Picks</div>
                            {selectedAITeam.draftPicks
                              .filter(pk => isPickTradeable(pk))
                              .sort((a, b) => a.year - b.year || a.round - b.round)
                              .map(pk => (
                              <label key={pk.id} className="flex items-center gap-2 py-1 cursor-pointer hover:bg-[var(--surface-2)] rounded px-1">
                                <input
                                  type="checkbox"
                                  checked={receivedPickIds.includes(pk.id)}
                                  onChange={() => togglePickSelect(pk.id, receivedPickIds, setReceivedPickIds)}
                                  className="accent-blue-500"
                                />
                                <span className="text-sm flex-1">{pickLabel(pk)}</span>
                                <span className="text-xs text-[var(--text-sec)]">~{Math.round(pickValue(pk))}</span>
                              </label>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </Card>
                </div>

                {/* Trade summary */}
                <Card>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-semibold flex items-center gap-2">
                        Value: {Math.round(offeredValue).toLocaleString()} → {Math.round(receivedValue).toLocaleString()} pts
                        <span className={`ml-2 text-xs ${
                          Math.abs(valueDiff) < Math.max(offeredValue, receivedValue, 1) * 0.1 ? 'text-green-600' :
                          valueDiff > 0 ? 'text-blue-600' : 'text-amber-600'
                        }`}>
                          ({valueLabel})
                        </span>
                        {/* Trade grade badge */}
                        {(() => {
                          const maxVal = Math.max(offeredValue, receivedValue, 1);
                          const pct = valueDiff / maxVal;
                          const grade = pct > 0.3 ? 'A+' : pct > 0.15 ? 'A' : pct > 0.05 ? 'B+' : pct > -0.05 ? 'B' : pct > -0.15 ? 'C' : pct > -0.3 ? 'D' : 'F';
                          const gradeColor = grade.startsWith('A') ? 'bg-green-100 text-green-700' : grade.startsWith('B') ? 'bg-blue-100 text-blue-700' : grade === 'C' ? 'bg-yellow-100 text-yellow-700' : 'bg-red-100 text-red-700';
                          return <span className={`text-[10px] font-black px-1.5 py-0.5 rounded ${gradeColor}`}>{grade}</span>;
                        })()}
                      </div>
                      {/* Value comparison bars */}
                      {(offeredValue > 0 || receivedValue > 0) && (() => {
                        const maxBar = Math.max(offeredValue, receivedValue, 1);
                        return (
                          <div className="flex items-center gap-2 mt-2">
                            <span className="text-[10px] text-[var(--text-sec)] w-12">Send</span>
                            <div className="flex-1 h-2 bg-[var(--surface-2)] rounded-full overflow-hidden">
                              <div className="h-full bg-red-400 rounded-full" style={{ width: `${(offeredValue / maxBar) * 100}%` }} />
                            </div>
                            <span className="text-[10px] text-[var(--text-sec)] w-12">Get</span>
                            <div className="flex-1 h-2 bg-[var(--surface-2)] rounded-full overflow-hidden">
                              <div className="h-full bg-green-400 rounded-full" style={{ width: `${(receivedValue / maxBar) * 100}%` }} />
                            </div>
                          </div>
                        );
                      })()}
                      {/* Live cap impact */}
                      {(() => {
                        const outSalary = offeredPlayerIds.reduce((sum, id) => {
                          const p = players.find(pl => pl.id === id);
                          return sum + (p ? p.contract.salary : 0);
                        }, 0);
                        const inSalary = receivedPlayerIds.reduce((sum, id) => {
                          const p = players.find(pl => pl.id === id);
                          return sum + (p ? p.contract.salary : 0);
                        }, 0);
                        const netCapImpact = outSalary - inSalary;
                        const currentCap = userTeamObj ? userTeamObj.salaryCap - userTeamObj.totalPayroll : 0;
                        const postTradeCap = currentCap + netCapImpact;
                        const overCap = postTradeCap < 0;

                        if (offeredPlayerIds.length === 0 && receivedPlayerIds.length === 0) return null;
                        return (
                          <div className="text-xs mt-1.5 space-y-0.5">
                            <div className="flex items-center gap-3">
                              <span className="text-[var(--text-sec)]">
                                Cap impact: <span className={netCapImpact >= 0 ? 'text-green-600 font-medium' : 'text-red-600 font-medium'}>{netCapImpact >= 0 ? '+' : ''}${Math.round(netCapImpact * 10) / 10}M</span>
                              </span>
                              <span className="text-[var(--text-sec)]">
                                Post-trade space: <span className={`font-medium ${overCap ? 'text-red-600' : 'text-green-600'}`}>${Math.round(postTradeCap * 10) / 10}M</span>
                              </span>
                            </div>
                            {overCap && (
                              <div className="text-amber-600 font-medium">
                                Over cap by ${Math.round(Math.abs(postTradeCap) * 10) / 10}M — add players to send or remove players to receive
                              </div>
                            )}
                          </div>
                        );
                      })()}
                      {/* Dead money warning for restructured players being traded */}
                      {(() => {
                        const tradeDeadCap = offeredPlayerIds.reduce((sum, id) => {
                          const p = players.find(pl => pl.id === id);
                          return sum + (p ? getUnamortizedBonus(p.contract) : 0);
                        }, 0);
                        if (tradeDeadCap <= 0) return null;
                        return (
                          <p className="text-xs text-red-600 mt-1">
                            Trading creates ${Math.round(tradeDeadCap * 10) / 10}M dead money from restructured contracts
                          </p>
                        );
                      })()}
                      {gmCallNoteBox('propose')}
                      {tradeResult === 'rejected' && (
                        <div className="mt-2 bg-amber-50 border border-amber-200 rounded-lg p-3">
                          <p className="text-sm text-amber-700">
                            {rejectionReason ?? 'Trade rejected.'} <span className="font-medium">Adjust the deal and try again.</span>
                          </p>
                        </div>
                      )}
                    </div>
                    <div className="flex gap-2 items-center">
                      {selectedTeamId && (receivedPlayerIds.length > 0 || receivedPickIds.length > 0) && tradeResult !== 'accepted' && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={handleWhatMakesThisWork}
                        >
                          What makes this work?
                        </Button>
                      )}
                      <Button
                        onClick={handleSendTrade}
                        disabled={
                          !selectedTeamId ||
                          (offeredPlayerIds.length === 0 && offeredPickIds.length === 0 &&
                           receivedPlayerIds.length === 0 && receivedPickIds.length === 0)
                        }
                      >
                        Send Offer
                      </Button>
                      {showGmCallButton && (
                        <Button onClick={handleCallGm} className="bg-green-600 hover:bg-green-700 text-white gap-1.5">
                          <svg viewBox="0 0 24 24" aria-hidden className="h-4 w-4 fill-current"><path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z" /></svg>
                          Call the GM
                        </Button>
                      )}
                      {godMode && (
                        <Button
                          onClick={handleForceTrade}
                          disabled={
                            !selectedTeamId ||
                            (offeredPlayerIds.length === 0 && offeredPickIds.length === 0 &&
                             receivedPlayerIds.length === 0 && receivedPickIds.length === 0)
                          }
                          className="bg-yellow-500 hover:bg-yellow-600 text-white"
                        >
                          Force Trade
                        </Button>
                      )}
                    </div>
                  </div>
                </Card>
              </>
            )}
          </div>
        )}
        {/* ─── Trade Finder ─── */}
        {activeTab === 'finder' && (
          <TradeFinderContent
            players={players}
            teams={teams}
            userTeamId={userTeamId}
            isTradeOpen={isTradeOpen}
            phase={phase}
            week={week}
            season={season}
            upcomingDraftYear={upcomingDraftYear}
            tradeDeadlineWeek={tradeDeadlineWeek}
            onPlayerClick={setSelectedPlayerId}
            onTeamClick={setViewTeamId}
            onProposeTrade={(teamId: string, playerIds: string[], sendPlayerIds?: string[], sendPickIds?: string[]) => {
              setSelectedTeamId(teamId);
              setReceivedPlayerIds(playerIds);
              if (sendPlayerIds?.length) setOfferedPlayerIds(sendPlayerIds);
              if (sendPickIds?.length) setOfferedPickIds(sendPickIds);
              setActiveTab('propose');
            }}
          />
        )}
      </div>
      <TeamRosterModal teamId={viewTeamId} onClose={() => setViewTeamId(null)} onPlayerClick={(id) => setSelectedPlayerId(id)} />
      <PlayerModal playerId={selectedPlayerId} onClose={() => setSelectedPlayerId(null)} />
      {gmCallTeamId && (
        <GmCallPanel
          key={`${gmCallTeamId}:${gmCallProposalId ?? 'out'}`}
          counterpartTeamId={gmCallTeamId}
          openingOffer={gmCallOpening}
          direction={gmCallProposalId ? 'incoming' : 'outgoing'}
          tier={callTier}
          weekKey={gmCallWeekKey}
          onConfirmTrade={handleCallConfirm}
          onClose={handleCallClose}
        />
      )}
    </GameShell>
  );
}
