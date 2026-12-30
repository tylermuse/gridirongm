/**
 * What the public program pages say (docs/college/NEXT-BUILD.md step 22).
 *
 * Built on the server from the same files the game starts from. The pages give
 * counts from the real roster, never its names: the roster itself is only
 * loaded inside the game (BUILD-SPEC open decision A).
 */
import rosterJson from '../data/roster.json';
import rivalriesJson from '../data/rivalries.json';
import { PROGRAMS, type ProgramIdentity } from '../data/programs';
import { expectedWins } from '../league/coaches';
import { DEFAULT_SPLIT, nilTotal } from '../league/nil';

const roster = rosterJson as unknown as { programs: Record<string, [string, string, string, string, number, number, string, number, number][]> };
const rivalries = rivalriesJson as unknown as [string, string][];
const POSITION_ORDER = ['QB', 'RB', 'WR', 'TE', 'OL', 'DL', 'LB', 'CB', 'S', 'K', 'P'];

export interface ProgramPage {
  program: ProgramIdentity;
  /** 1 is the most prestigious program in the game. */
  prestigeRank: number;
  expects: number;
  /** Yearly NIL budget, in $K. */
  nil: number;
  rivals: ProgramIdentity[];
  conferenceMates: ProgramIdentity[];
  /** Players on the real 2026 roster the game starts from, before it keeps the best 85. */
  rosterSize: number;
  byPosition: [string, number][];
  /** Players the recruiting services rated four or five stars. */
  blueChips: number;
  /** The states most of the roster comes from. */
  homeStates: [string, number][];
}

const byPrestige = [...PROGRAMS].sort((a, b) => b.prestige - a.prestige || a.school.localeCompare(b.school));

export function programPage(id: string): ProgramPage | undefined {
  const program = PROGRAMS.find(p => p.id === id);
  if (!program) return undefined;
  const rows = roster.programs[id] ?? [];
  const count = (key: (row: (typeof rows)[number]) => string) => { const m = new Map<string, number>(); for (const row of rows) m.set(key(row), (m.get(key(row)) ?? 0) + 1); return m; };
  const positions = count(row => row[2]);
  const states = [...count(row => row[6])].filter(([state]) => state).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 3);
  const rivalIds = rivalries.filter(pair => pair.includes(id)).map(pair => (pair[0] === id ? pair[1] : pair[0]));
  return {
    program, prestigeRank: byPrestige.findIndex(p => p.id === id) + 1, expects: expectedWins(program.prestige), nil: nilTotal(program.prestige),
    rivals: rivalIds.map(r => PROGRAMS.find(p => p.id === r)).filter((p): p is ProgramIdentity => !!p),
    conferenceMates: PROGRAMS.filter(p => p.conference === program.conference && p.id !== id).sort((a, b) => a.school.localeCompare(b.school)),
    rosterSize: rows.length, byPosition: POSITION_ORDER.filter(pos => positions.has(pos)).map(pos => [pos, positions.get(pos)!]),
    blueChips: rows.filter(row => row[7] >= 4).length, homeStates: states,
  };
}

export const PROGRAM_COUNT = PROGRAMS.length;
export const NIL_DEFAULT_SPLIT = DEFAULT_SPLIT;
/** "$13.5M" from thousands of dollars. */
export const money = (k: number) => (k >= 1000 ? `$${(k / 1000).toFixed(k % 1000 ? 1 : 0)}M` : `$${k}K`);
