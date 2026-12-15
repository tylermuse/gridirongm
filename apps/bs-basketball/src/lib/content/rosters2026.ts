/**
 * Server-only data access for the public 2026 roster reference pages
 * (/rosters/2026 and /rosters/2026/[team]).
 *
 * Reads the shipped BBGM roster file from /public/rosters at BUILD time and runs
 * it through the exact same converter the game uses on import
 * (`convertBbgmLeague`), so the overalls, positions and contracts shown on these
 * pages are the numbers a player actually gets when they start a league from
 * this roster. Uses node:fs — import ONLY from Server Components so the 7.6MB
 * JSON never reaches a client bundle.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  basketballTeamCapStatus,
  basketballMarketSalary,
  type BasketballPlayer,
  type BasketballTeam,
} from '@bs/sport-basketball';
import { convertBbgmLeague, type BbgmLeagueFile } from '../data/leagueImport';

export const ROSTER_FILE = 'BBGM_NBA_Roster_2026_Updated.json';
export const ROSTER_SEASON = 2026;
export const SITE = 'https://www.bs-basketball.com';

export interface RosterPlayer {
  id: string;
  name: string;
  pos: string;
  secondaryPos: string | null;
  age: number;
  height: string;
  ovr: number;
  pot: number;
  threePoint: number;
  finishing: number;
  passing: number;
  defense: number;
  rebounding: number;
  /** 2026-27 cap hit in dollars (0 if none). */
  salary: number;
  /** Estimated market value in dollars (what he'd ask as a free agent). */
  market: number;
  /** Last season of the contract, as "2029-30". */
  through: string | null;
  yearsLeft: number;
  college: string | null;
  draft: string | null;
  isRookie: boolean;
  injury: string | null;
  /** Games the injury is expected to keep him out (0 when healthy). */
  injuryGames: number;
  /** URL slug for /rosters/2026/players/[slug]. Name-based, so it survives trades. */
  slug: string;
  heightIn: number;
  weightLb: number | null;
  birthplace: string | null;
  jersey: string | null;
  /** The full BS Hoops rating set (0-100 scale; height/wingspan excluded). */
  ratings: PlayerRatings;
}

/** Skill ratings shown on the player pages, in display order. */
export const RATING_GROUPS: { title: string; keys: [keyof PlayerRatings, string][] }[] = [
  { title: 'Scoring', keys: [['threePoint', 'Three-point'], ['midRange', 'Mid-range'], ['finishing', 'Finishing'], ['postScoring', 'Post scoring'], ['freeThrow', 'Free throw']] },
  { title: 'Playmaking', keys: [['handles', 'Ball handling'], ['passing', 'Passing'], ['basketballIQ', 'Basketball IQ']] },
  { title: 'Defense & boards', keys: [['perimeterDefense', 'Perimeter defense'], ['interiorDefense', 'Interior defense'], ['steal', 'Steals'], ['block', 'Blocks'], ['rebounding', 'Rebounding']] },
  { title: 'Athleticism', keys: [['speed', 'Speed'], ['strength', 'Strength'], ['vertical', 'Vertical'], ['intangibles', 'Intangibles']] },
];

export interface PlayerRatings {
  threePoint: number; midRange: number; finishing: number; postScoring: number; freeThrow: number;
  handles: number; passing: number; basketballIQ: number;
  perimeterDefense: number; interiorDefense: number; steal: number; block: number; rebounding: number;
  speed: number; strength: number; vertical: number; intangibles: number;
}

export type CapTier = 'under-cap' | 'over-cap' | 'taxpayer' | 'first-apron' | 'second-apron';

export interface RosterTeam {
  slug: string;
  abbrev: string;
  city: string;
  name: string;
  fullName: string;
  conference: string;
  division: string;
  color: string;
  secondaryColor: string;
  logoUrl?: string;
  /** 2025-26 final record. */
  lastRecord: { won: number; lost: number } | null;
  /** 2026-27 record so far (the file is refreshed weekly in-season). */
  record: { won: number; lost: number } | null;
  players: RosterPlayer[];
  payroll: number;
  cap: number;
  taxLine: number;
  firstApron: number;
  secondApron: number;
  capTier: CapTier;
  avgAge: number;
  /** Mean OVR of the top 8 — the rotation-quality number the game's own AI uses. */
  top8: number;
  /** 1 = deepest top-8 in the league. */
  strengthRank: number;
  expiringMoney: number;
  /** Future picks this team owns from other teams, e.g. "2027 R1 (from PHX)". */
  picksIn: string[];
  /** Own future picks currently owned by another team. */
  picksOut: string[];
}

export interface LeagueSummary {
  teams: RosterTeam[];
  playerCount: number;
  starCount: number; // 85+ OVR
  freeAgentCount: number;
  cap: number;
  taxLine: number;
  firstApron: number;
  secondApron: number;
}

const seasonLabel = (s: number) => `${s}-${String((s + 1) % 100).padStart(2, '0')}`;

function heightStr(inches: number): string {
  return `${Math.floor(inches / 12)}'${Math.round(inches % 12)}"`;
}

function capTierFor(payroll: number, s: ReturnType<typeof basketballTeamCapStatus>): CapTier {
  if (payroll > s.secondApron) return 'second-apron';
  if (payroll > s.firstApron) return 'first-apron';
  if (payroll > s.taxThreshold) return 'taxpayer';
  if (payroll > s.cap) return 'over-cap';
  return 'under-cap';
}

export const CAP_TIER_LABEL: Record<CapTier, string> = {
  'under-cap': 'Under the cap',
  'over-cap': 'Over the cap',
  taxpayer: 'Taxpayer',
  'first-apron': 'Above 1st apron',
  'second-apron': 'Above 2nd apron',
};

interface RawPlayer {
  college?: string;
  draft?: { year?: number; round?: number; pick?: number };
  weight?: number;
  born?: { year?: number; loc?: string };
  stats?: { jerseyNumber?: string }[];
  injury?: { type?: string; gamesRemaining?: number };
}

export function slugify(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’.]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

let cached: LeagueSummary | null = null;

export function getLeague2026(): LeagueSummary {
  if (cached) return cached;
  const filePath = path.join(process.cwd(), 'public', 'rosters', ROSTER_FILE);
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as BbgmLeagueFile & {
    teams: { tid: number; abbrev?: string; disabled?: boolean; seasons?: { season?: number; won?: number; lost?: number }[] }[];
  };
  const league = convertBbgmLeague(raw);
  const season = league.season;

  // Last completed season's record per abbreviation, straight from the file,
  // plus the in-progress 2026-27 record (BBGM season 2027) once the weekly
  // refresh bakes one in.
  const recordByAbbrev = new Map<string, { won: number; lost: number }>();
  const currentByAbbrev = new Map<string, { won: number; lost: number }>();
  for (const t of raw.teams) {
    if (t.disabled || !t.abbrev) continue;
    const played = (t.seasons ?? []).filter(s => (s.won ?? 0) + (s.lost ?? 0) > 0 && (s.season ?? 0) <= ROSTER_SEASON);
    const last = played[played.length - 1];
    if (last) recordByAbbrev.set(t.abbrev, { won: last.won ?? 0, lost: last.lost ?? 0 });
    const cur = (t.seasons ?? []).find(s => s.season === ROSTER_SEASON + 1);
    if (cur && (cur.won ?? 0) + (cur.lost ?? 0) > 0) currentByAbbrev.set(t.abbrev, { won: cur.won ?? 0, lost: cur.lost ?? 0 });
  }

  const abbrevById = new Map(league.teams.map(t => [t.id, t.abbreviation] as const));
  const picksIn = new Map<string, string[]>();
  const picksOut = new Map<string, string[]>();
  for (const p of league.draftPickOwnership) {
    if (p.season <= season) continue; // current draft already happened
    const owner = abbrevById.get(p.ownerTeamId) ?? '?';
    const orig = abbrevById.get(p.originalTeamId) ?? '?';
    const label = `${p.season} R${p.round}`;
    picksIn.set(owner, [...(picksIn.get(owner) ?? []), `${label} (from ${orig})`]);
    picksOut.set(orig, [...(picksOut.get(orig) ?? []), `${label} (to ${owner})`]);
  }
  const pickSort = (a: string, b: string) => a.localeCompare(b);

  const toRow = (p: BasketballPlayer): RosterPlayer => {
    const idx = Number(String(p.id).replace('player-', ''));
    const rp = (raw.players[idx] ?? {}) as RawPlayer;
    const years = p.contract?.years ?? [];
    const cur = years.find(y => y.season === season);
    const last = years.length ? Math.max(...years.map(y => y.season)) : null;
    const r = p.ratings;
    const d = rp.draft;
    return {
      id: String(p.id),
      name: `${p.firstName} ${p.lastName}`.trim(),
      pos: p.sportData.position,
      secondaryPos: p.sportData.secondaryPosition ?? null,
      age: p.age,
      height: heightStr(r.height),
      ovr: r.overall,
      pot: p.development.potential,
      threePoint: r.threePoint,
      finishing: r.finishing,
      passing: r.passing,
      defense: Math.round((r.perimeterDefense + r.interiorDefense) / 2),
      rebounding: r.rebounding,
      salary: cur ? cur.baseSalary + cur.proratedBonus : 0,
      market: basketballMarketSalary(p, { season }),
      through: last != null ? seasonLabel(last) : null,
      yearsLeft: years.filter(y => y.season >= season).length,
      college: rp.college && rp.college.trim() ? rp.college.trim() : null,
      draft: d && (d.round ?? 0) > 0 && d.year ? `${d.year} R${d.round} #${d.pick}` : null,
      isRookie: d?.year === season,
      injury: p.injury ? p.injury.type : null,
      injuryGames: p.injury ? Math.max(0, Math.round(rp.injury?.gamesRemaining ?? 0)) : 0,
      slug: '', // assigned below, once every name is known
      heightIn: r.height,
      weightLb: rp.weight && rp.weight > 0 ? rp.weight : null,
      birthplace: rp.born?.loc && rp.born.loc.trim() ? rp.born.loc.trim() : null,
      jersey: rp.stats?.length ? rp.stats[rp.stats.length - 1].jerseyNumber ?? null : null,
      ratings: {
        threePoint: r.threePoint, midRange: r.midRange, finishing: r.finishing, postScoring: r.postScoring, freeThrow: r.freeThrow,
        handles: r.handles, passing: r.passing, basketballIQ: r.basketballIQ,
        perimeterDefense: r.perimeterDefense, interiorDefense: r.interiorDefense, steal: r.steal, block: r.block, rebounding: r.rebounding,
        speed: r.speed, strength: r.strength, vertical: r.vertical, intangibles: r.intangibles,
      },
    };
  };

  const teams: RosterTeam[] = league.teams.map((t: BasketballTeam) => {
    const roster = t.playerIds.map(id => league.players[id]).filter(Boolean);
    const status = basketballTeamCapStatus(roster, season);
    const rows = roster.map(toRow).sort((a, b) => b.ovr - a.ovr || b.pot - a.pot);
    const top = rows.slice(0, 8);
    return {
      slug: t.abbreviation.toLowerCase(),
      abbrev: t.abbreviation,
      city: t.city,
      name: t.name,
      fullName: `${t.city} ${t.name}`,
      conference: t.sportData.conference,
      division: t.sportData.division,
      color: t.primaryColor,
      secondaryColor: t.secondaryColor,
      logoUrl: t.logoUrl,
      lastRecord: recordByAbbrev.get(t.abbreviation) ?? null,
      record: currentByAbbrev.get(t.abbreviation) ?? null,
      players: rows,
      payroll: status.payroll,
      cap: status.cap,
      taxLine: status.taxThreshold,
      firstApron: status.firstApron,
      secondApron: status.secondApron,
      capTier: capTierFor(status.payroll, status),
      avgAge: rows.length ? rows.reduce((s, p) => s + p.age, 0) / rows.length : 0,
      top8: top.length ? top.reduce((s, p) => s + p.ovr, 0) / top.length : 0,
      strengthRank: 0,
      expiringMoney: rows.filter(p => p.yearsLeft === 1).reduce((s, p) => s + p.salary, 0),
      picksIn: (picksIn.get(t.abbreviation) ?? []).sort(pickSort),
      picksOut: (picksOut.get(t.abbreviation) ?? []).sort(pickSort),
    };
  });

  [...teams].sort((a, b) => b.top8 - a.top8).forEach((t, i) => { t.strengthRank = i + 1; });

  // Name slugs; a shared name gets the team abbreviation so both pages exist.
  const allRows = teams.flatMap(t => t.players.map(p => ({ p, t })));
  const count = new Map<string, number>();
  for (const { p } of allRows) { const b = slugify(p.name); count.set(b, (count.get(b) ?? 0) + 1); }
  for (const { p, t } of allRows) {
    const b = slugify(p.name) || p.id;
    p.slug = (count.get(b) ?? 0) > 1 ? `${b}-${t.slug}` : b;
  }
  teams.sort((a, b) => a.fullName.localeCompare(b.fullName));

  const any = teams[0];
  cached = {
    teams,
    playerCount: teams.reduce((s, t) => s + t.players.length, 0),
    starCount: teams.reduce((s, t) => s + t.players.filter(p => p.ovr >= 85).length, 0),
    freeAgentCount: league.freeAgentIds.length,
    cap: any.cap,
    taxLine: any.taxLine,
    firstApron: any.firstApron,
    secondApron: any.secondApron,
  };
  return cached;
}

export function getTeam2026(slug: string): RosterTeam | undefined {
  return getLeague2026().teams.find(t => t.slug === slug.toLowerCase());
}

export interface RankedPlayer extends RosterPlayer {
  team: RosterTeam;
  /** 1 = highest OVR at his primary position, league-wide. */
  posRank: number;
  posCount: number;
  /** 1 = highest OVR in the league. */
  leagueRank: number;
  /** 1 = highest OVR on his team. */
  teamRank: number;
}

let rankedCache: RankedPlayer[] | null = null;

/** Every rostered player with league, position and team ranks (by OVR, then POT). */
export function getPlayers2026(): RankedPlayer[] {
  if (rankedCache) return rankedCache;
  const league = getLeague2026();
  const byOvr = (a: RosterPlayer, b: RosterPlayer) => b.ovr - a.ovr || b.pot - a.pot || a.name.localeCompare(b.name);
  const all = league.teams.flatMap(team => team.players.map((p, i) => ({ ...p, team, posRank: 0, posCount: 0, leagueRank: 0, teamRank: i + 1 })));
  all.sort(byOvr).forEach((p, i) => { p.leagueRank = i + 1; });
  const byPos = new Map<string, RankedPlayer[]>();
  for (const p of all) byPos.set(p.pos, [...(byPos.get(p.pos) ?? []), p]);
  for (const list of byPos.values()) list.forEach((p, i) => { p.posRank = i + 1; p.posCount = list.length; });
  rankedCache = all;
  return all;
}

export function getPlayer2026(slug: string): RankedPlayer | undefined {
  return getPlayers2026().find(p => p.slug === slug);
}

export const POS_NAMES: Record<string, { one: string; many: string }> = {
  PG: { one: 'point guard', many: 'point guards' },
  SG: { one: 'shooting guard', many: 'shooting guards' },
  SF: { one: 'small forward', many: 'small forwards' },
  PF: { one: 'power forward', many: 'power forwards' },
  C: { one: 'center', many: 'centers' },
};

export function money(n: number): string {
  if (!n) return '—';
  return `$${(n / 1e6).toFixed(1)}M`;
}

/**
 * A short, data-driven front-office read for a team — cap position and what it
 * unlocks, age profile, the best young asset, the riskiest contract, and
 * expiring money. Every sentence is computed from the roster, so each team page
 * says something specific rather than boilerplate.
 */
export function teamOutlook(t: RosterTeam): string[] {
  const out: string[] = [];
  const gap = (n: number) => `$${(Math.abs(n) / 1e6).toFixed(1)}M`;
  switch (t.capTier) {
    case 'under-cap':
      out.push(`At ${money(t.payroll)} the ${t.name} sit ${gap(t.cap - t.payroll)} under the ${money(t.cap)} cap — one of the few teams that can sign a free agent outright with room, then still use the Room Exception (about $8.8M) afterward.`);
      break;
    case 'over-cap':
      out.push(`Payroll of ${money(t.payroll)} is over the cap but ${gap(t.taxLine - t.payroll)} below the tax line, so the full Non-Tax Mid-Level (about $15.5M) and the Bi-Annual are both available — just remember either one hard-caps the team at the first apron (${money(t.firstApron)}) for the season.`);
      break;
    case 'taxpayer':
      out.push(`At ${money(t.payroll)} the ${t.name} are ${gap(t.payroll - t.taxLine)} into the luxury tax. Only the smaller Tax MLE (about $6.1M) is on the table, and every extra dollar is taxed at $1.50 or more.`);
      break;
    case 'first-apron':
      out.push(`Payroll of ${money(t.payroll)} is above the first apron (${money(t.firstApron)}): no Bi-Annual, only the ~$6.1M Taxpayer MLE, and incoming trade salary is limited to 110% of outgoing plus $250K.`);
      break;
    case 'second-apron':
      out.push(`At ${money(t.payroll)} the ${t.name} are ${gap(t.payroll - t.secondApron)} over the second apron (${money(t.secondApron)}). That means no Mid-Level at all and strict 1-for-1 salary matching in trades — improving this roster runs through Bird rights, minimums, and the draft.`);
      break;
  }

  const ageWord = t.avgAge < 24.8 ? 'one of the younger rosters' : t.avgAge > 26.8 ? 'a veteran-heavy roster' : 'a roster in the middle of the age range';
  out.push(`The top-8 averages ${t.top8.toFixed(1)} OVR (#${t.strengthRank} of 30) with an average age of ${t.avgAge.toFixed(1)} — ${ageWord}.`);

  const young = t.players.filter(p => p.age <= 23).sort((a, b) => b.pot - a.pot)[0];
  if (young && young.pot >= 80) {
    out.push(`Best long-term asset: ${young.name} (${young.pos}, age ${young.age}), ${young.ovr} OVR now with ${young.pot} potential. Players 23 and under still carry positive expected growth every offseason in BS Hoops.`);
  }

  const risky = t.players
    .filter(p => p.salary > 0 && p.age >= 31 && p.salary - p.market > 5_000_000)
    .sort((a, b) => (b.salary - b.market) * b.yearsLeft - (a.salary - a.market) * a.yearsLeft)[0];
  if (risky) {
    out.push(`Contract to watch: ${risky.name} (age ${risky.age}) earns ${money(risky.salary)} against a market value near ${money(risky.market)}${risky.yearsLeft > 1 ? `, with ${risky.yearsLeft} seasons left` : ' on an expiring deal'}. Aging curves turn negative after 28, so his trade value is unlikely to be higher than it is today.`);
  }

  if (t.expiringMoney > 0) {
    out.push(`${money(t.expiringMoney)} of salary expires after ${seasonLabel(ROSTER_SEASON)} — useful as matching salary at the deadline or as next summer's flexibility.`);
  }
  if (t.picksIn.length || t.picksOut.length) {
    const bits = [];
    if (t.picksIn.length) bits.push(`owns ${t.picksIn.length} extra future pick${t.picksIn.length === 1 ? '' : 's'}`);
    if (t.picksOut.length) bits.push(`owes ${t.picksOut.length} of its own`);
    out.push(`On the draft-pick ledger the team ${bits.join(' and ')}.`);
  }
  return out;
}
