/**
 * Shared types and helpers for the public NBA trade machine (/trade-machine).
 * No server imports, so the client component and the API route both use it.
 *
 * The verdicts come from the game itself: the API route builds the real
 * 2026-27 league from the same roster file a new BS Hoops league starts from,
 * and runs the Trade Center's own evaluator (src/lib/trade evaluateTrade): the
 * same salary-matching and apron rules, player and pick values, and AI front
 * office acceptance a player meets inside the game.
 */

export interface TMPlayer {
  id: string;
  name: string;
  pos: string;
  ovr: number;
  pot: number;
  age: number;
  /** 2026-27 cap hit in dollars. */
  salary: number;
  yearsLeft: number;
  /** The game's trade value (PTS), for sorting and the asset bars. */
  value: number;
  injury: string | null;
}

export interface TMPick {
  id: string;
  label: string;
  value: number;
}

export interface TMTeam {
  abbrev: string;
  slug: string;
  city: string;
  name: string;
  color: string;
  record: string | null;
  payroll: number;
  capTier: string;
  players: TMPlayer[];
  picks: TMPick[];
}

export interface TMData {
  season: number;
  seasonLabel: string;
  cap: number;
  taxLine: number;
  firstApron: number;
  secondApron: number;
  teams: TMTeam[];
}

export interface TMSide {
  team: string;      // abbrev
  players: string[]; // player ids
  picks: string[];   // pick ids
}

export interface TMTeamVerdict {
  abbrev: string;
  accepts: boolean;
  salaryOk: boolean;
  reasoning: string;
  valueIn: number;
  valueOut: number;
  salaryOut: number;
  salaryIn: number;
  maxSalaryIn: number;
  payrollAfter: number;
  capTierAfter: string;
}

export interface TMVerdict {
  legal: boolean;
  /** Both front offices say yes. */
  bothAccept: boolean;
  summary: string;
  warnings: string[];
  teams: TMTeamVerdict[];
}

export const MAX_ASSETS_PER_SIDE = 8;

export function money(n: number): string {
  const m = n / 1e6;
  return `$${m >= 10 ? m.toFixed(1) : m.toFixed(2)}M`;
}

/** Trade machine URL for a deal, so it can be shared and reloaded. */
export function tradeQuery(a: TMSide, b: TMSide): string {
  const q = new URLSearchParams();
  q.set('a', a.team.toLowerCase());
  q.set('b', b.team.toLowerCase());
  if (a.players.length) q.set('ap', a.players.join(','));
  if (a.picks.length) q.set('ak', a.picks.join(','));
  if (b.players.length) q.set('bp', b.players.join(','));
  if (b.picks.length) q.set('bk', b.picks.join(','));
  return q.toString();
}

export function parseTradeQuery(q: URLSearchParams): { a: TMSide; b: TMSide } | null {
  const a = q.get('a');
  const b = q.get('b');
  if (!a || !b) return null;
  const list = (k: string) => (q.get(k) ?? '').split(',').filter(Boolean).slice(0, MAX_ASSETS_PER_SIDE);
  return {
    a: { team: a.toUpperCase(), players: list('ap'), picks: list('ak') },
    b: { team: b.toUpperCase(), players: list('bp'), picks: list('bk') },
  };
}

/** Readable text colour on a team-colour background. */
export function textOn(hex: string): string {
  const h = hex.replace('#', '');
  if (h.length !== 6) return '#fff';
  const [r, g, b] = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.45 ? '#111827' : '#fff';
}
