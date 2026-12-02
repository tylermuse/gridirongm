/**
 * The 138 programs. Every identity string (school, nickname, abbreviation,
 * conference, colours) lives in programs.json and nowhere else, so a rename
 * or a realignment is a data change.
 *
 * Real school and conference names, as plain text (Tyler, 2026-12-01). No
 * logos, wordmarks or mascot art anywhere in this app.
 *
 * Built from the CollegeFootballData program list (2026 season membership) by
 * scripts/college/build-college-roster.mjs, then scripts/college/pack-roster.mjs.
 *
 * This module is imported by the league engine, which root-level tests load
 * too, so it uses relative imports only (no "@/").
 */
import data from './programs.json';

export interface ProgramIdentity {
  /** Short and stable; used in URLs and saves. */
  id: string;
  school: string;
  nickname: string;
  abbreviation: string;
  conference: string;
  /** Two-letter US state, for recruiting geography. */
  state: string;
  primaryColor: string;
  secondaryColor: string;
  /** Starting prestige, 25 to 95, from the average recruiting stars on the program's real roster (scripts/college/pack-roster.mjs). */
  prestige: number;
}

export const PROGRAMS: readonly ProgramIdentity[] = data;

/** Conference names in display order: most members first, independents last. */
export const CONFERENCES: readonly string[] = [...new Set(PROGRAMS.map(p => p.conference))].sort((a, b) => {
  const indA = /independent/i.test(a), indB = /independent/i.test(b);
  if (indA !== indB) return indA ? 1 : -1;
  const size = (c: string) => PROGRAMS.filter(p => p.conference === c).length;
  return size(b) - size(a) || a.localeCompare(b);
});

export function programById(id: string): ProgramIdentity | undefined {
  return PROGRAMS.find(p => p.id === id);
}
