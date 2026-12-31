/** Shared wording and colors for the roster page's list, side panel and depth chart. */
import type { Player, Position } from '@/types';
import { calculateCapSavingsV2, calculateDeadCapV2 } from '@/types';

export function ratingColor(val: number): string {
  if (val >= 85) return 'text-green-600';
  if (val >= 70) return 'text-blue-600';
  if (val >= 55) return 'text-amber-600';
  return 'text-red-600';
}

export function ratingBg(val: number): string {
  if (val >= 85) return 'bg-green-100';
  if (val >= 70) return 'bg-blue-100';
  if (val >= 55) return 'bg-amber-50';
  return 'bg-red-50';
}


/** Returns the label columns for a specific position group */
export function getStatColumns(pos: Position): [string, string] {
  switch (pos) {
    case 'QB': return ['CMP/ATT · Yds', 'TD / INT'];
    case 'RB': return ['ATT · Yds', 'TD / FUM'];
    case 'WR': return ['REC/TGT · Yds', 'TD'];
    case 'TE': return ['REC/TGT · Yds', 'TD'];
    case 'OL': return ['SA / Blks', 'SA%'];
    case 'DL': return ['TKL / TFL', 'SCK'];
    case 'LB': return ['TKL / TFL', 'SCK / FF'];
    case 'CB': return ['TKL / PD', 'INT'];
    case 'S': return ['TKL / PD', 'INT'];
    case 'K': return ['FG', 'XP'];
    case 'P': return ['GP', ''];
    default: return ['', ''];
  }
}

/** Returns stat values for a player */
export function getStatValues(p: Player): [string, string] {
  const s = p.stats;
  switch (p.position) {
    case 'QB': return [`${s.passCompletions}/${s.passAttempts} · ${s.passYards}`, `${s.passTDs} / ${s.interceptions}`];
    case 'RB': return [`${s.rushAttempts} · ${s.rushYards}`, `${s.rushTDs} / ${s.fumbles}`];
    case 'WR': return [`${s.receptions}/${s.targets} · ${s.receivingYards}`, String(s.receivingTDs)];
    case 'TE': return [`${s.receptions}/${s.targets} · ${s.receivingYards}`, String(s.receivingTDs)];
    case 'OL': return [`${s.sacksAllowed ?? 0} / ${s.passBlocks ?? 0}`, `${(s.passBlocks ?? 0) > 0 ? ((s.sacksAllowed ?? 0) / s.passBlocks * 100).toFixed(1) : '0.0'}%`];
    case 'DL': return [`${s.tackles} / ${s.tacklesForLoss ?? 0}`, String(s.sacks)];
    case 'LB': return [`${s.tackles} / ${s.tacklesForLoss ?? 0}`, `${s.sacks} / ${s.forcedFumbles}`];
    case 'CB': return [`${s.tackles} / ${s.passDeflections ?? 0}`, String(s.defensiveINTs)];
    case 'S': return [`${s.tackles} / ${s.passDeflections ?? 0}`, String(s.defensiveINTs)];
    case 'K': return [`${s.fieldGoalsMade}/${s.fieldGoalAttempts}${s.fieldGoalAttempts > 0 ? ` (${Math.round(s.fieldGoalsMade / s.fieldGoalAttempts * 100)}%)` : ''}`, `${s.extraPointsMade}/${s.extraPointAttempts}`];
    case 'P': return [String(s.gamesPlayed), ''];
    default: return ['', ''];
  }
}

/**
 * Contract salary label. A deal whose future years step up — most commonly a
 * rookie-deal extension where year 1 stays the cheap rookie number and the new
 * money kicks in later — reads as a no-op if we only print year-1 salary. When
 * a later year is higher, surface the peak (new-money) rate as "$7.2M→$45M" so
 * the extension is visible. Flat contracts render unchanged ("$7.2M").
 */
export function contractSalaryLabel(c: Player['contract']): string {
  const cur = c.salary;
  const peak = (c.contractYears ?? [])
    .filter(y => !y.isVoidYear)
    .reduce((m, y) => Math.max(m, y.baseSalary + (y.proratedBonus ?? 0)), cur);
  return peak > cur + 0.05 ? `$${cur}M→$${Math.round(peak)}M` : `$${cur}M`;
}

/** Get mood explanation for a player */
export function getMoodReason(p: Player, team: { record: { wins: number; losses: number; streak: number }; salaryCap: number } | undefined, depthIdx: number): string {
  const reasons: string[] = [];
  const mood = p.mood ?? 70;

  if (team) {
    const gp = team.record.wins + team.record.losses;
    const wp = gp > 0 ? team.record.wins / gp : 0.5;
    if (wp >= 0.6) reasons.push('Team is winning');
    else if (wp <= 0.35) reasons.push('Frustrated with losing record');
    if (team.record.streak >= 3) reasons.push(`${team.record.streak}-game win streak`);
    else if (team.record.streak <= -3) reasons.push(`${Math.abs(team.record.streak)}-game losing streak`);
  }

  if (depthIdx === 0) reasons.push('Starting role');
  else if (depthIdx <= 1) reasons.push('Getting playing time');
  else if (depthIdx > 2) reasons.push('Wants more playing time');

  // Contract satisfaction
  const marketEst = p.ratings.overall * 0.3; // rough market estimate
  if (p.contract.salary < marketEst * 0.6) reasons.push('Underpaid for his talent');
  else if (p.contract.salary >= marketEst * 1.2) reasons.push('Happy with his contract');

  if (p.contract.yearsLeft <= 1 && p.ratings.overall >= 70) reasons.push('Wants a new deal');
  if (p.holdout) reasons.push('Holding out for a new contract');
  if (p.injury && p.injury.weeksLeft > 0) reasons.push('Dealing with injury');

  if (reasons.length === 0) {
    if (mood >= 75) reasons.push('No complaints');
    else if (mood >= 50) reasons.push('Nothing specific');
    else reasons.push('Generally unhappy with situation');
  }

  return reasons.join(' · ');
}

/** Get generic stat columns for the "ALL" view */
export function getGenericStat(p: Player): string {
  const s = p.stats;
  if (s.gamesPlayed === 0) return '—';
  switch (p.position) {
    case 'QB': return `${s.passCompletions}/${s.passAttempts} · ${s.passYards} yd · ${s.passTDs} TD · ${s.interceptions} INT`;
    case 'RB': return `${s.rushAttempts} att · ${s.rushYards} yd · ${s.rushTDs} TD`;
    case 'WR':
    case 'TE': return `${s.receptions} rec · ${s.receivingYards} yd · ${s.receivingTDs} TD`;
    case 'DL':
    case 'LB': return `${s.tackles} tkl · ${s.tacklesForLoss ?? 0} TFL · ${s.sacks} sck`;
    case 'CB':
    case 'S': return `${s.tackles} tkl · ${s.passDeflections ?? 0} PD · ${s.defensiveINTs} INT`;
    case 'K': return `${s.fieldGoalsMade}/${s.fieldGoalAttempts} FG${s.fieldGoalAttempts > 0 ? ` (${Math.round(s.fieldGoalsMade / s.fieldGoalAttempts * 100)}%)` : ''}`;
    case 'OL': return `${s.gamesPlayed} GP · ${s.sacksAllowed ?? 0} SA · ${(s.passBlocks ?? 0) > 0 ? ((s.sacksAllowed ?? 0) / s.passBlocks * 100).toFixed(1) : '0.0'}%`;
    case 'P': return `${s.puntAttempts ?? 0} punts · ${s.puntYards ?? 0} yds${(s.puntAttempts ?? 0) > 0 ? ` · ${(Math.round((s.puntYards ?? 0) / (s.puntAttempts ?? 1) * 10) / 10)} avg` : ''}`;
    default: return '—';
  }
}

export const POS_GROUP_NAMES: Record<Position, string> = {
  QB: 'Quarterbacks', RB: 'Running Backs', WR: 'Wide Receivers', TE: 'Tight Ends', OL: 'Offensive Line',
  DL: 'Defensive Line', LB: 'Linebackers', CB: 'Cornerbacks', S: 'Safeties', K: 'Kickers', P: 'Punters',
};

export const fullName = (p: Player) => `${p.firstName} ${p.lastName}`;
export const shortName = (p: Player) => `${p.firstName[0]}. ${p.lastName}`;

/** "$4.2M". One decimal, two under a million so the league minimum reads right. */
export function money(v: number): string {
  const r = Math.abs(v) < 1 ? Math.round(v * 100) / 100 : Math.round(v * 10) / 10;
  return `${r < 0 ? '\u2212' : ''}$${Math.abs(r)}M`;
}

/** What releasePlayer does to the books: the same functions it uses, so a restructured deal shows its real dead cap. */
export function cutCost(p: Player): { save: number; dead: number } {
  return {
    save: p.onIR ? 0 : Math.max(0, calculateCapSavingsV2(p.contract)), // IR already took his salary off
    dead: Math.round(calculateDeadCapV2(p.contract) * 10) / 10,
  };
}

export function moodWord(p: Player): { label: string; color: string } {
  const mood = p.mood ?? 70;
  if (mood >= 85) return { label: 'Thrilled', color: 'text-green-600' };
  if (mood >= 75) return { label: 'Happy', color: 'text-green-600' };
  if (mood >= 60) return { label: 'Content', color: 'text-[var(--text-sec)]' };
  if (mood >= 45) return { label: 'Unhappy', color: 'text-amber-600' };
  return { label: 'Angry', color: 'text-red-600' };
}

/** Rating change since the last entry in his history; 0 when there is none. */
export function ratingChange(p: Player): number {
  const last = p.ratingHistory[p.ratingHistory.length - 1];
  return last ? p.ratings.overall - last.overall : 0;
}

export const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `\u2212${-n}` : '0');

export function acquiredText(p: Player): string {
  if (p.acquiredVia === 'free-agency') return `Free Agent${p.acquiredSeason ? ` (${p.acquiredSeason})` : ''}`;
  if (p.acquiredVia === 'trade') return `Trade${p.acquiredSeason ? ` (${p.acquiredSeason})` : ''}`;
  if (p.draftYear && p.draftPick) return `Draft #${p.draftPick} (${p.draftYear})`;
  return 'Original Roster';
}

/** Playing hurt: the rating he gives up and his chance of getting hurt again, by weeks left. */
export function playHurt(p: Player): { penalty: number; reinjury: number; plays: number } | null {
  const w = p.injury?.weeksLeft ?? 0;
  if (w <= 0 || w > 3 || p.onIR) return null;
  const penalty = w >= 3 ? 20 : w === 2 ? 12 : 5;
  return { penalty, reinjury: w >= 3 ? 25 : w === 2 ? 15 : 8, plays: Math.max(30, p.ratings.overall - penalty) };
}
