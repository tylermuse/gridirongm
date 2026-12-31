import type { Player } from '@/types';
import { INJURY_LOG_MAX, injuryLabel, injuryOutlook, type BodyPart } from './injuryHistory';

/**
 * Durability: a hidden, permanent trait that scales a player's injury chance.
 *
 * It is derived from the player's id, not stored, so every save and every
 * imported roster has it without a migration and it can never drift. The
 * tier weights average out to ~1.0, so the league-wide injury rate is the
 * same as before the trait existed; injuries are just concentrated in the
 * fragile players instead of spread evenly.
 *
 * The free-agent Scout report is the only place the tier is shown.
 */

export type DurabilityTier = 'iron' | 'sturdy' | 'average' | 'nagging' | 'fragile';

/** share = fraction of players in the tier, mult = injury-chance multiplier.
 *  Σ share × mult = 1.005. */
export const DURABILITY_TIERS: { tier: DurabilityTier; share: number; mult: number; label: string }[] = [
  { tier: 'iron',    share: 0.15, mult: 0.6, label: 'Iron man' },
  { tier: 'sturdy',  share: 0.25, mult: 0.8, label: 'Durable' },
  { tier: 'average', share: 0.35, mult: 1.0, label: 'Average durability' },
  { tier: 'nagging', share: 0.17, mult: 1.3, label: 'Nagging-injury risk' },
  { tier: 'fragile', share: 0.08, mult: 1.8, label: 'Injury-prone' },
];

/** FNV-1a → [0, 1). Stable across sessions and platforms. */
function unitHash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) / 0x100000000;
}

export function durabilityTier(p: Pick<Player, 'id' | 'scoutingLabel'>): DurabilityTier {
  const u = unitHash(`dur:${p.id}`);
  // A prospect drafted with an "Injury history" label really is a risk: he
  // lands in one of the two bad tiers for his whole career.
  if (p.scoutingLabel === 'Injury history') return u < 0.4 ? 'fragile' : 'nagging';
  let cumulative = 0;
  for (const t of DURABILITY_TIERS) {
    cumulative += t.share;
    if (u < cumulative) return t.tier;
  }
  return 'average';
}

export function durabilityInjuryMult(p: Pick<Player, 'id' | 'scoutingLabel'>): number {
  const tier = durabilityTier(p);
  return DURABILITY_TIERS.find(t => t.tier === tier)!.mult;
}

// ---------------------------------------------------------------------------
// Injury log
// ---------------------------------------------------------------------------

export { INJURY_LOG_MAX };

/** Record a new injury on the player's log (newest last, capped). */
export function withInjuryLogged<T extends Pick<Player, 'injuryLog'>>(
  p: T,
  injury: { type: string; weeksLeft: number; part?: BodyPart },
  season: number,
): T {
  const log = [...(p.injuryLog ?? []), { season, type: injury.type, weeks: injury.weeksLeft, ...(injury.part ? { part: injury.part } : {}) }];
  return { ...p, injuryLog: log.slice(-INJURY_LOG_MAX) };
}

// ---------------------------------------------------------------------------
// Medical read (shown in the free-agent Scout report)
// ---------------------------------------------------------------------------

export interface MedicalRead {
  grade: 'clean' | 'minor' | 'flagged' | 'red_flag';
  /** Durability tier label, e.g. "Injury-prone". */
  label: string;
  /** What the tier means for injury odds. */
  riskDetail: string;
  /** What the injury log shows for the last two seasons. */
  history: string;
  /** What his history means going forward: recurring parts, faster decline. */
  outlook?: string[];
}

export function medicalRead(
  p: Pick<Player, 'id' | 'scoutingLabel' | 'injuryLog' | 'injury'> & Partial<Pick<Player, 'position'>>,
  season: number,
): MedicalRead {
  const tier = durabilityTier(p);
  const info = DURABILITY_TIERS.find(t => t.tier === tier)!;
  const pct = Math.round(Math.abs(info.mult - 1) * 100);
  const riskDetail =
    info.mult < 1 ? `Gets hurt about ${pct}% less often than a typical player.`
    : info.mult > 1 ? `Gets hurt about ${pct}% more often than a typical player.`
    : 'Gets hurt about as often as a typical player.';

  const recent = (p.injuryLog ?? []).filter(e => e.season >= season - 2);
  const weeks = recent.reduce((sum, e) => sum + e.weeks, 0);
  let history: string;
  if (recent.length === 0) {
    history = 'No injuries on record over the last two seasons.';
  } else {
    const worst = recent.reduce((a, b) => (b.weeks > a.weeks ? b : a));
    history = `${recent.length} injur${recent.length === 1 ? 'y' : 'ies'} and ${weeks} week${weeks === 1 ? '' : 's'} missed over the last two seasons (worst: ${injuryLabel(worst.type, worst.part)}, ${worst.season}).`;
  }
  if (p.injury && p.injury.weeksLeft > 0) {
    history += ` Currently out with a ${injuryLabel(p.injury.type, p.injury.part)} (${p.injury.weeksLeft} week${p.injury.weeksLeft === 1 ? '' : 's'} left).`;
  }

  const outlook = p.position ? injuryOutlook({ injuryLog: p.injuryLog, position: p.position }, season) : [];
  const grade: MedicalRead['grade'] =
    tier === 'fragile' ? 'red_flag'
    : tier === 'nagging' ? 'flagged'
    : weeks >= 8 || outlook.length > 0 ? 'minor'
    : 'clean';

  // A sturdy player can still carry real injuries. Say both, so the heading
  // doesn't contradict the warnings under it.
  const label = grade === 'minor' ? `${info.label}, but has injury history` : info.label;

  return { grade, label, riskDetail, history, ...(outlook.length ? { outlook } : {}) };
}
