/**
 * Team needs for the mock draft, read from a roster: how strong each team is at
 * each of the five positions compared with the rest of the league.
 * Pure, relative imports only (shared by pages, the browser and unit tests).
 */

export type Pos = 'PG' | 'SG' | 'SF' | 'PF' | 'C';
export const POSITIONS: readonly Pos[] = ['PG', 'SG', 'SF', 'PF', 'C'];
export const POS_LABEL: Record<Pos, string> = {
  PG: 'Point guard',
  SG: 'Shooting guard',
  SF: 'Small forward',
  PF: 'Power forward',
  C: 'Center',
};

/** 0 = set, 1 = could use depth, 2 = need, 3 = biggest kind of need. */
export type NeedLevel = 0 | 1 | 2 | 3;
export const NEED_LABEL: Record<NeedLevel, string> = { 0: 'Set', 1: 'Depth', 2: 'Need', 3: 'Major need' };

export interface NeedsPlayer {
  name: string;
  pos: string;
  secondaryPos: string | null;
  age: number;
  ovr: number;
}

export interface DepthPlayer {
  name: string;
  ovr: number;
  age: number;
  /** The position the roster lists him at, which can differ from the slot he fills here. */
  listed: string;
  /** He plays the position next door and is only covering here because nobody else is listed. */
  cover: boolean;
}

export interface PositionNeed {
  pos: Pos;
  level: NeedLevel;
  starter: DepthPlayer | null;
  backup: DepthPlayer | null;
  /** 1 = strongest in the league at the position, 30 = weakest. */
  leagueRank: number;
  /** The starter is 32 or older, which raised the level by one. */
  aging: boolean;
}

export interface TeamNeeds {
  abbrev: string;
  byPos: Record<Pos, PositionNeed>;
  /** Biggest need first. */
  ordered: PositionNeed[];
}

/** A player at his second position is worth a little less there. */
const SECONDARY_PENALTY = 4;
/** A player covering the position next to his own is worth less again. */
const NEIGHBOR_PENALTY = 7;
/** What a slot nobody can fill counts as. */
const REPLACEMENT_OVR = 55;
const AGING_STARTER = 32;

/** Who can cover a position when the roster lists nobody else at it. */
const NEIGHBORS: Record<Pos, readonly Pos[]> = { PG: ['SG'], SG: ['PG', 'SF'], SF: ['SG', 'PF'], PF: ['SF', 'C'], C: ['PF'] };

interface Depth { starter: DepthPlayer | null; backup: DepthPlayer | null; strength: number }

function depthAt(players: readonly NeedsPlayer[], pos: Pos, primaryStarters: ReadonlySet<string>): Depth {
  const byValue = (a: { value: number; name: string }, b: { value: number; name: string }) => b.value - a.value || a.name.localeCompare(b.name);
  const pool = players
    .flatMap(p => {
      if (p.pos === pos) return [{ name: p.name, age: p.age, ovr: p.ovr, listed: p.pos, cover: false, value: p.ovr }];
      // A second position only counts for a player who is not already starting at his first.
      if (p.secondaryPos === pos && !primaryStarters.has(p.name)) return [{ name: p.name, age: p.age, ovr: p.ovr, listed: p.pos, cover: false, value: p.ovr - SECONDARY_PENALTY }];
      return [];
    })
    .sort(byValue);
  // Rosters list one position a player, so a team can show nobody behind a starter. A reserve
  // from the position next door fills the gap, at a discount, before the slot counts as empty.
  if (pool.length < 2) {
    const cover = players
      .filter(p => NEIGHBORS[pos].includes(p.pos as Pos) && !primaryStarters.has(p.name) && !pool.some(x => x.name === p.name))
      .map(p => ({ name: p.name, age: p.age, ovr: p.ovr, listed: p.pos, cover: true, value: p.ovr - NEIGHBOR_PENALTY }))
      .sort(byValue);
    pool.push(...cover.slice(0, 2 - pool.length));
  }
  const [first, second] = pool;
  const strip = (p: typeof first | undefined): DepthPlayer | null => (p ? { name: p.name, ovr: p.ovr, age: p.age, listed: p.listed, cover: p.cover } : null);
  return {
    starter: strip(first),
    backup: strip(second),
    strength: (first?.value ?? REPLACEMENT_OVR) * 0.7 + (second?.value ?? REPLACEMENT_OVR) * 0.3,
  };
}

function levelForRank(rank: number, teams: number): NeedLevel {
  const share = rank / teams;
  if (share > 0.77) return 3;
  if (share > 0.5) return 2;
  if (share > 0.25) return 1;
  return 0;
}

/** Needs for every team at once (a need is relative to the league). */
export function computeNeeds(teams: readonly { abbrev: string; players: readonly NeedsPlayer[] }[]): Record<string, TeamNeeds> {
  const depth = new Map<string, Record<Pos, Depth>>();
  for (const t of teams) {
    const primaryStarters = new Set<string>();
    for (const pos of POSITIONS) {
      const top = t.players.filter(p => p.pos === pos).sort((a, b) => b.ovr - a.ovr || a.name.localeCompare(b.name))[0];
      if (top) primaryStarters.add(top.name);
    }
    depth.set(t.abbrev, Object.fromEntries(POSITIONS.map(pos => [pos, depthAt(t.players, pos, primaryStarters)])) as Record<Pos, Depth>);
  }

  const rank = new Map<string, number>();
  for (const pos of POSITIONS) {
    [...teams]
      .sort((a, b) => depth.get(b.abbrev)![pos].strength - depth.get(a.abbrev)![pos].strength || a.abbrev.localeCompare(b.abbrev))
      .forEach((t, i) => rank.set(`${t.abbrev}:${pos}`, i + 1));
  }

  const out: Record<string, TeamNeeds> = {};
  for (const t of teams) {
    const byPos = {} as Record<Pos, PositionNeed>;
    for (const pos of POSITIONS) {
      const d = depth.get(t.abbrev)![pos];
      const leagueRank = rank.get(`${t.abbrev}:${pos}`)!;
      const base = levelForRank(leagueRank, teams.length);
      const aging = !!d.starter && d.starter.age >= AGING_STARTER && base < 3;
      byPos[pos] = { pos, level: (aging ? base + 1 : base) as NeedLevel, starter: d.starter, backup: d.backup, leagueRank, aging };
    }
    const ordered = [...POSITIONS].map(pos => byPos[pos]).sort((a, b) => b.level - a.level || b.leagueRank - a.leagueRank);
    out[t.abbrev] = { abbrev: t.abbrev, byPos, ordered };
  }
  return out;
}

/** Just the levels, the small shape the draft engine and the browser need. */
export type NeedLevels = Record<string, Record<Pos, NeedLevel>>;

export function needLevels(needs: Record<string, TeamNeeds>): NeedLevels {
  return Object.fromEntries(
    Object.values(needs).map(t => [t.abbrev, Object.fromEntries(POSITIONS.map(pos => [pos, t.byPos[pos].level])) as Record<Pos, NeedLevel>]),
  );
}
