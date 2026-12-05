import type { GameResult, Player, PlayerRatings, PlayerStats, Position, Team } from '@/types';
import { emptyRecord, emptyStats, POSITIONS, generateGuaranteed, DEFAULT_LEAGUE_SETTINGS } from '@/types';
import { estimateSalary, LEAGUE_MINIMUM_SALARY } from '@/lib/engine/salary';
import { LEAGUE_TEAMS } from './teams';
import { realHeadCoachesFromFile, type RealHeadCoachEntry } from './realHeadCoaches';
import type { RealRosterStatus } from '@/lib/engine/rosterTiers';
import { flagRealPlayersWithoutPhoto } from './photoBackfill';

function uuid(): string {
  return crypto.randomUUID();
}

/**
 * Convert a (year, round, pick-in-round) imported draft pick into the
 * overall pick number used everywhere else in the engine. The in-engine
 * draft path already stores overall in player.draftPick, so we normalize
 * imports to match — otherwise R3 pick 18 would display as "Draft #18"
 * alongside another R1 pick 18.
 *
 * Round sizes are hardcoded for years where we have authoritative data
 * (e.g. the 2026 NFL roster file with its full draft applied). For other
 * years we fall back to the standard 32-per-round approximation, which is
 * off for comp picks but matches the convention used by FBGM displays.
 */
const DRAFT_ROUND_SIZES: Record<number, number[]> = {
  // [R1, R2, R3, R4, R5, R6, R7] sizes for 2026 (matches Sharp Football's tracker)
  2026: [32, 32, 36, 40, 40, 33, 41],
};

function computeOverallPick(
  year: number | null | undefined,
  round: number | null | undefined,
  pickInRound: number | null | undefined,
): number | null {
  if (round == null || pickInRound == null || round < 1) return pickInRound ?? null;
  const sizes = year != null ? DRAFT_ROUND_SIZES[year] : undefined;
  if (sizes && sizes.length >= round) {
    let overall = pickInRound;
    for (let i = 0; i < round - 1; i++) overall += sizes[i];
    return overall;
  }
  // Fallback: standard 32-per-round (ignores comp picks for older years)
  return (round - 1) * 32 + pickInRound;
}

interface FbgmRating {
  pos?: string;
  ovr?: number;
  pot?: number;
  season?: number;
  spd?: number;
  stre?: number;
  elu?: number;
  endu?: number;
  thv?: number;
  thp?: number;
  tha?: number;
  hnd?: number;
  bsc?: number;
  rbk?: number;
  pbk?: number;
  tck?: number;
  pcv?: number;
  prs?: number;
  rns?: number;
  kpw?: number;
  kac?: number;
  ppw?: number;
  pac?: number;
}

interface FbgmTeam {
  tid: number;
  cid: number;
  did: number;
  region: string;
  name: string;
  abbrev: string;
  colors?: string[];
  imgURL?: string;
  /** FBGM depth chart: position key (QB, RB, …, K, P, KR, PR) → pids in
   *  depth order. Real exports list the whole roster under every key. */
  depth?: Record<string, number[]>;
}

/** One entry of the current FBGM `contracts` history (exports since 2026):
 *  a deal starting in `start` with one salary per season in `amounts`
 *  (thousands). Older files used a single `contract: { amount, exp }`. */
interface FbgmContractEntry {
  start?: number;
  amounts?: number[];
  amount?: number;
  exp?: number;
  type?: string;
}

interface FbgmPlayer {
  pid: number;
  tid: number;
  firstName: string;
  lastName: string;
  imgURL?: string;
  /** Real jersey number (FBGM keeps it as a string, e.g. "78"); also on the latest stats row */
  jerseyNumber?: string | number;
  stats?: Array<{ jerseyNumber?: string | number }>;
  born?: { year?: number };
  draft?: { year?: number; pick?: number; round?: number; tid?: number; originalTid?: number };
  contract?: { amount?: number; exp?: number };
  contracts?: FbgmContractEntry[];
  injury?: { type?: string | { description?: string; name?: string; abbreviation?: string }; gamesRemaining?: number };
  /** BS-only: where the player really is when not on the club's active roster
   *  ('ps' practice squad, 'ir' injured reserve), from ESPN's roster groups
   *  (written by scripts/weekly_roster_update.py). Absent = active. */
  bsRosterStatus?: string;
  ratings?: FbgmRating[];
  /** Set of every team-id the player has accumulated stats for (career history). */
  statsTids?: number[];
  /** Move history: drafts, trades, signings, godMode edits. */
  transactions?: Array<{ season?: number; phase?: number; tid?: number; type?: string; fromTid?: number }>;
}

/** The player's real number from an FBGM file (top-level, else his latest stats row); undefined when absent or not 0-99. */
function fbgmJerseyNumber(p: FbgmPlayer): number | undefined {
  const raw = p.jerseyNumber ?? [...(p.stats ?? [])].reverse().find(s => s.jerseyNumber != null)?.jerseyNumber;
  const n = typeof raw === 'number' ? raw : parseInt(String(raw ?? ''), 10);
  return Number.isInteger(n) && n >= 0 && n <= 99 ? n : undefined;
}

interface FbgmDraftPick {
  tid: number;            // current owner (may differ from originalTid for traded picks)
  originalTid: number;    // original owner
  round: number;
  pick?: number;          // 0 if order not yet determined
  season: number;
  dpid?: number;          // FBGM internal id
}

/** An unplayed game in FBGM's `schedule` (`day` is the week for football). */
interface FbgmScheduledGame {
  day: number;
  homeTid: number;
  awayTid: number;
}

/** BS-only block written by scripts/build_midseason_start.py: every completed
 *  real game so far with its final score and per-player box line (BS stat
 *  keys, keyed by FBGM pid). The file's `schedule` holds the rest of the slate. */
interface FbgmRealSeason {
  season: number;
  asOf?: string;
  games: Array<{
    week: number;
    homeTid: number;
    awayTid: number;
    homeScore: number;
    awayScore: number;
    playerStats?: Record<string, Partial<PlayerStats>>;
  }>;
}

interface FbgmLeagueFile {
  teams: FbgmTeam[];
  players: FbgmPlayer[];
  gameAttributes?: {
    season?: number;
    confs?: Array<{ cid: number; name: string }>;
    divs?: Array<{ did: number; cid: number; name: string }>;
    /** FBGM's cap in thousands (default 200000 = $200M). */
    salaryCap?: number;
  };
  draftPicks?: FbgmDraftPick[];
  schedule?: FbgmScheduledGame[];
  bsRealSeason?: FbgmRealSeason;
  /** BS-only: the real current head coach per team, keyed by the file's team
   *  abbreviation (written weekly by scripts/weekly_roster_update.py). */
  bsCoaches?: Record<string, RealHeadCoachEntry>;
  /** BS-only: set to 'upload' by readUploadedLeagueFile for a file the player
   *  brought from their own Football GM league. Uploaded leagues keep the
   *  player's FBGM depth chart; our curated roster files keep the ratings-
   *  sorted depth they've always used. */
  bsSource?: 'upload';
}

function clamp(value: number, min = 20, max = 99): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

function avg(values: number[], fallback = 50): number {
  const valid = values.filter((v) => Number.isFinite(v));
  if (valid.length === 0) return fallback;
  return valid.reduce((sum, v) => sum + v, 0) / valid.length;
}

function normalizeHexColor(color: string | undefined, fallback: string): string {
  if (!color) return fallback;
  const trimmed = color.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed;
  return fallback;
}

/** Relative luminance (0-1) — used to detect white/near-white team colors
 *  that render invisible against the light page background. */
function colorLuminance(hex: string): number {
  const m = /^#([0-9a-fA-F]{6})$/.exec(hex);
  if (!m) return 0.5;
  const r = parseInt(m[1].slice(0, 2), 16) / 255;
  const g = parseInt(m[1].slice(2, 4), 16) / 255;
  const b = parseInt(m[1].slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Conference name → BS conference. Real FBGM exports name them "American
 *  Conference" / "National Conference"; NFL roster files use "AFC" / "NFC".
 *  Anything else (custom names) falls back to order: first conf AC, rest NC. */
export function mapConference(name: string | undefined, index: number): Team['conference'] {
  const n = (name ?? '').trim().toLowerCase();
  if (n === 'nfc' || n.startsWith('national') || n === 'nc') return 'NC';
  if (n === 'afc' || n.startsWith('american') || n === 'ac') return 'AC';
  return index === 0 ? 'AC' : 'NC';
}

/** The player's contract for `season` as `{ amount, exp }` (thousands; exp =
 *  year of free agency). Reads the legacy `contract` object, or the current
 *  FBGM `contracts` history: the latest deal that started by `season`, paying
 *  that season's amount and expiring the year after its last paid season. */
export function fbgmContract(
  player: Pick<FbgmPlayer, 'contract' | 'contracts'>,
  season: number,
): { amount?: number; exp?: number } | undefined {
  if (player.contract) return player.contract;
  const history = player.contracts;
  if (!Array.isArray(history) || history.length === 0) return undefined;
  const started = history.filter(c => (c.start ?? season) <= season);
  const deal = started.length > 0 ? started[started.length - 1] : history[0];
  if (Array.isArray(deal.amounts) && deal.amounts.length > 0) {
    const start = deal.start ?? season;
    const idx = Math.min(deal.amounts.length - 1, Math.max(0, season - start));
    return { amount: deal.amounts[idx], exp: start + deal.amounts.length };
  }
  return { amount: deal.amount, exp: deal.exp };
}

/** Only absolute image URLs survive import. FBGM exports use paths relative
 *  to play.football-gm.com (e.g. /img/logos-primary/BOS.svg) that 404 here. */
function absoluteImageUrl(url: string | undefined): string | undefined {
  if (!url) return undefined;
  return /^(https?:)?\/\//i.test(url) || url.startsWith('data:image/') ? url : undefined;
}

/** Display colors for a Football GM team, made safe to render on light UI. */
export function fbgmTeamColors(team: { abbrev: string; colors?: string[] }): { primaryColor: string; secondaryColor: string } {
  const template = LEAGUE_TEAMS.find((t) => t.abbreviation === team.abbrev);
  let primaryColor = normalizeHexColor(team.colors?.[0], template?.primaryColor ?? '#1E3A8A');
  let secondaryColor = normalizeHexColor(team.colors?.[1], template?.secondaryColor ?? '#E5E7EB');
  // Some FBGM rosters list white (#ffffff) as the primary color for teams
  // like the Colts or Dolphins. White-on-white rendering hides the entire
  // home side of the scoreboard. If primary is too light (luminance > 0.85),
  // swap with secondary so both render visibly.
  if (colorLuminance(primaryColor) > 0.85 && colorLuminance(secondaryColor) < 0.85) {
    [primaryColor, secondaryColor] = [secondaryColor, primaryColor];
  } else if (colorLuminance(primaryColor) > 0.85) {
    // Both colors too light — fall back to the BS Football template.
    primaryColor = template?.primaryColor ?? '#1E3A8A';
  }
  return { primaryColor, secondaryColor };
}

/** A team tile for the homepage picker, built from a Football GM file on the server. */
export interface PickerTeam {
  city: string;
  name: string;
  abbreviation: string;
  primaryColor: string;
  secondaryColor: string;
  logoUrl?: string;
  /** Current real record, e.g. "6-4". */
  record?: string;
}

export function fbgmPickerTeam(team: {
  region?: string; name?: string; abbrev: string; colors?: string[]; imgURL?: string;
  seasons?: { won?: number; lost?: number; tied?: number }[];
}): PickerTeam {
  const last = team.seasons?.[team.seasons.length - 1];
  const record = last && typeof last.won === 'number' && typeof last.lost === 'number' && last.won + last.lost + (last.tied ?? 0) > 0
    ? `${last.won}-${last.lost}${last.tied ? `-${last.tied}` : ''}`
    : undefined;
  return {
    city: team.region ?? '',
    name: team.name ?? '',
    abbreviation: team.abbrev,
    ...fbgmTeamColors(team),
    logoUrl: absoluteImageUrl(team.imgURL),
    record,
  };
}

/** Sort a position group by its order in the FBGM depth list (pids), then
 *  anyone the list doesn't mention by overall. FBGM lists the whole roster
 *  under every key, so only same-position players are kept here. */
export function orderByFbgmDepth<T extends { id: string; ratings: { overall: number } }>(
  group: T[],
  sourcePids: number[] | undefined,
): T[] {
  const byOvr = (a: T, b: T) => b.ratings.overall - a.ratings.overall;
  if (!Array.isArray(sourcePids) || sourcePids.length === 0) return [...group].sort(byOvr);
  const rank = new Map<string, number>();
  sourcePids.forEach((pid, i) => {
    const id = `player-${pid}`;
    if (!rank.has(id)) rank.set(id, i);
  });
  return [...group].sort((a, b) => {
    const ra = rank.get(a.id), rb = rank.get(b.id);
    if (ra != null && rb != null) return ra - rb;
    if (ra != null) return -1;
    if (rb != null) return 1;
    return byOvr(a, b);
  });
}

function mapDivision(name: string | undefined): Team['division'] {
  if (!name) return 'East';
  if (name.endsWith('North')) return 'North';
  if (name.endsWith('South')) return 'South';
  if (name.endsWith('West')) return 'West';
  return 'East';
}

function mapPosition(pos?: string): Position | null {
  const normalized = (pos ?? '').toUpperCase();
  if (normalized === 'QB') return 'QB';
  if (['RB', 'HB', 'FB'].includes(normalized)) return 'RB';
  if (['WR', 'KR', 'PR'].includes(normalized)) return 'WR';
  if (normalized === 'TE') return 'TE';
  if (['OL', 'C', 'G', 'T', 'OT', 'OG'].includes(normalized)) return 'OL';
  if (['DL', 'DE', 'DT', 'NT'].includes(normalized)) return 'DL';
  if (['LB', 'ILB', 'OLB', 'MLB'].includes(normalized)) return 'LB';
  if (normalized === 'CB') return 'CB';
  if (['S', 'FS', 'SS'].includes(normalized)) return 'S';
  if (normalized === 'K') return 'K';
  if (normalized === 'P') return 'P';
  return null;
}

function latestRatings(player: FbgmPlayer, season: number): FbgmRating | null {
  if (!player.ratings || player.ratings.length === 0) return null;
  const seasonRatings = player.ratings.filter((r) => (r.season ?? season) <= season);
  const pool = seasonRatings.length > 0 ? seasonRatings : player.ratings;
  return pool.reduce((best, current) =>
    (current.season ?? 0) > (best.season ?? 0) ? current : best,
  );
}

function mapRatings(ratings: FbgmRating): { ratings: PlayerRatings; potential: number; position: Position | null } {
  const position = mapPosition(ratings.pos);
  const overall = clamp(ratings.ovr ?? 50);
  const potential = clamp(ratings.pot ?? overall);
  const mapped: PlayerRatings = {
    overall,
    speed: clamp(ratings.spd ?? 50),
    strength: clamp(ratings.stre ?? 50),
    agility: clamp(ratings.elu ?? ratings.spd ?? 50),
    awareness: clamp(avg([ratings.ovr ?? 50, ratings.pot ?? 50])),
    stamina: clamp(ratings.endu ?? 60),
    throwing: clamp(avg([ratings.thv ?? 0, ratings.thp ?? 0, ratings.tha ?? 0], 20)),
    catching: clamp(ratings.hnd ?? 20),
    carrying: clamp(ratings.bsc ?? 20),
    blocking: clamp(avg([ratings.rbk ?? 0, ratings.pbk ?? 0], 20)),
    tackling: clamp(ratings.tck ?? 20),
    coverage: clamp(ratings.pcv ?? 20),
    passRush: clamp(avg([ratings.prs ?? 0, ratings.rns ?? 0], 20)),
    // K uses only kick ratings and P only punt ratings — averaging all four
    // halved every kicker (their ppw/pac are ~0), e.g. Aubrey 98/98 → 58.
    kicking: clamp(avg(
      position === 'K' ? [ratings.kpw ?? 0, ratings.kac ?? 0]
        : position === 'P' ? [ratings.ppw ?? 0, ratings.pac ?? 0]
        : [ratings.kpw ?? 0, ratings.kac ?? 0, ratings.ppw ?? 0, ratings.pac ?? 0],
      20,
    )),
  };
  return { ratings: mapped, potential, position };
}

function mapContract(
  contract: FbgmPlayer['contract'],
  season: number,
  draft?: FbgmPlayer['draft'],
): { salary: number; yearsLeft: number; guaranteed: number; totalYears: number } {
  const salary = Math.max(0.5, Math.round(((contract?.amount ?? 500) / 1000) * 10) / 10);
  // FBGM convention: `contract.exp` is the YEAR OF FREE AGENCY — the season
  // the player becomes a UFA (i.e., the year AFTER their final paid season).
  // So a 4-year rookie deal signed in 2024 has exp=2028 and the player plays
  // 2024-2027. yearsLeft at season=2026 = 2 (they play 2026 and 2027). Tyler
  // 5/1: previous +1 was incorrect — every contract was rendering one year
  // longer than reality. Pickens with exp=2027 should be 1yr left (final
  // year), not 2. Anyone with exp <= season is already a UFA going into
  // the offseason and is routed to the FA pool by the caller.
  const yearsLeft = Math.max(1, (contract?.exp ?? season + 1) - season);

  // Snapshot-bug guard: when a roster file is generated mid-offseason, the
  // freshly-drafted rookies sometimes serialize with the previous season's
  // expiry (or no contract at all). Without this fix every Day 3 rookie
  // showed up on a 1-year expiring deal — see tofftanaut 4/27 §4.1 reports.
  // If the player was drafted this season and the contract claims to expire
  // this season or earlier, assume the snapshot is wrong and stamp a
  // standard 4-year rookie deal at league minimum.
  if (draft?.year === season && yearsLeft <= 1) {
    return {
      salary: LEAGUE_MINIMUM_SALARY,
      yearsLeft: 4,
      guaranteed: generateGuaranteed(LEAGUE_MINIMUM_SALARY, 4),
      totalYears: 4,
    };
  }
  // Tyler 4/30: imported final-year-of-deal players had a synthesized
  // `guaranteed` value that turned cuts into surprise dead-cap hits. The
  // source FBGM file doesn't carry actual guaranteed money, so synthesizing
  // it as ~40% of salary was making fictitious obligations. For yearsLeft=1
  // there's no "future" year to anchor a guarantee against — keep it at 0
  // so a final-year veteran can be released without penalty.
  const guaranteed = yearsLeft === 1 ? 0 : generateGuaranteed(salary, yearsLeft);
  return { salary, yearsLeft, guaranteed, totalYears: yearsLeft };
}

export interface ImportedLeagueData {
  season: number;
  teams: Team[];
  players: Player[];
  /** IDs of imported players whose contracts already expired before the import
   *  season — these are real veterans who should populate the FA pool, not
   *  ghost-attach to whichever team they last played for. */
  freeAgentIds: string[];
  /** The real season so far, when the file carries one (NFL 2026 roster). A
   *  regular-season start picks up here instead of a generated Week 1. */
  realSeason?: RealSeasonState;
  /** Real head coaches keyed by team abbreviation, when the file carries them. */
  realHeadCoaches?: Record<string, RealHeadCoachEntry>;
  /** Players the file says are really on a club's practice squad or injured
   *  reserve rather than its active roster, keyed by player id. A league that
   *  picks up the real season uses it to seat the user's team at 53. */
  realRosterStatus?: Record<string, RealRosterStatus>;
}

export interface RealSeasonState {
  /** First week with an unplayed game — where the league picks up. */
  currentWeek: number;
  /** Date the real results were pulled (YYYY-MM-DD). */
  asOf?: string;
  /** Real completed games (played, with box lines) then the real remaining slate. */
  schedule: GameResult[];
}

/**
 * Build the real-season schedule from a file's `bsRealSeason` + `schedule`.
 * Undefined when the file has none, or when it doesn't hold together (unknown
 * team, nothing left to play) — the caller then generates a fresh season.
 */
function convertRealSeason(
  league: FbgmLeagueFile,
  season: number,
  teamByTid: Map<number, string>,
  playerIds: Set<string>,
): RealSeasonState | undefined {
  const real = league.bsRealSeason;
  if (!real || real.season !== season || !Array.isArray(real.games) || !league.schedule?.length) return undefined;

  const schedule: GameResult[] = [];
  const realGames = [...real.games].sort((a, b) => a.week - b.week);
  for (const g of realGames) {
    const homeTeamId = teamByTid.get(g.homeTid);
    const awayTeamId = teamByTid.get(g.awayTid);
    if (!homeTeamId || !awayTeamId) return undefined;
    // Box lines for players the import dropped (retired, duplicate stubs) go too.
    const playerStats: Record<string, Partial<PlayerStats>> = {};
    for (const [pid, line] of Object.entries(g.playerStats ?? {})) {
      if (playerIds.has(`player-${pid}`)) playerStats[`player-${pid}`] = line;
    }
    schedule.push({
      id: uuid(), week: g.week, season, homeTeamId, awayTeamId,
      homeScore: g.homeScore, awayScore: g.awayScore, played: true, playerStats,
    });
  }
  for (const g of league.schedule) {
    const homeTeamId = teamByTid.get(g.homeTid);
    const awayTeamId = teamByTid.get(g.awayTid);
    if (!homeTeamId || !awayTeamId) return undefined;
    schedule.push({
      id: uuid(), week: g.day, season, homeTeamId, awayTeamId,
      homeScore: 0, awayScore: 0, played: false, playerStats: {},
    });
  }
  const currentWeek = Math.min(...league.schedule.map(g => g.day));
  return { currentWeek, asOf: real.asOf, schedule };
}

export function convertFbgmLeague(league: FbgmLeagueFile): ImportedLeagueData {
  const season = league.gameAttributes?.season ?? new Date().getFullYear();
  const confById = new Map<number, Team['conference']>(
    (league.gameAttributes?.confs ?? []).map((conf, index) => [
      conf.cid,
      mapConference(conf.name, index),
    ]),
  );
  const divById = new Map<number, Team['division']>(
    (league.gameAttributes?.divs ?? []).map((div) => [div.did, mapDivision(div.name)]),
  );
  const templateByAbbrev = new Map(LEAGUE_TEAMS.map((team) => [team.abbreviation, team]));

  const teams = league.teams.map((team) => {
    const { primaryColor, secondaryColor } = fbgmTeamColors(team);
    const template = templateByAbbrev.get(team.abbrev);
    return {
      id: `team-${team.tid}`,
      city: team.region,
      name: team.name,
      abbreviation: team.abbrev,
      conference: confById.get(team.cid) ?? template?.conference ?? 'AC',
      division: divById.get(team.did) ?? template?.division ?? 'East',
      primaryColor,
      secondaryColor,
      logoUrl: absoluteImageUrl(team.imgURL),
      record: emptyRecord(),
      salaryCap: 300,
      totalPayroll: 0,
      roster: [],
      draftPicks: [],
    };
  });

  const teamByTid = new Map(league.teams.map((team) => [team.tid, `team-${team.tid}`]));

  // An uploaded Football GM league keeps its own contracts, rescaled from
  // FBGM's cap (default $200M) to ours ($300M) so cap room and the relative
  // price of a star carry over. Curated roster files are already in our money.
  const isUpload = league.bsSource === 'upload';
  const fbgmCap = league.gameAttributes?.salaryCap;
  const salaryScale = isUpload && typeof fbgmCap === 'number' && fbgmCap > 0
    ? (DEFAULT_LEAGUE_SETTINGS.salaryCap * 1000) / fbgmCap
    : 1;

  const players: Player[] = [];
  const expiredFreeAgentIds: string[] = [];
  const realRosterStatus: Record<string, RealRosterStatus> = {};
  for (const player of league.players) {
    // tid=-1 → free agent (or future draft prospect), tid=-3 → retired.
    // Include all tid=-1 players: current FAs go into the free-agent pool,
    // and future prospects (draft year > season) are picked up by the
    // draft engine when their year arrives. Skip retired and other
    // negative tids.
    const isFreeAgent = player.tid === -1;
    if (!isFreeAgent && (player.tid < 0 || !teamByTid.has(player.tid))) {
      continue;
    }

    const rating = latestRatings(player, season);
    if (!rating) continue;
    const { ratings, potential, position } = mapRatings(rating);
    if (!position) continue;

    const age = Math.max(20, season - (player.born?.year ?? season - 24));
    const draftYear = player.draft?.year ?? null;
    const experience = draftYear ? Math.max(0, season - draftYear) : Math.max(0, age - 22);

    // FA-routing guard: any player whose contract's `exp` (year of free
    // agency under FBGM convention) is at or before the import season
    // already became a UFA in this offseason — they should NOT show up
    // on a team's roster going into the regular season. Routes them to
    // the FA pool instead of leaving them dangling on their last team.
    // Tyler 5/1: previously the cutoff was `< season` plus a placeholder-
    // amount carve-out at exp === season. Under the corrected exp
    // convention the carve-out is unnecessary — exp <= season is always
    // already-FA. Donovan Wilson (exp=2026, on Cowboys roster in the
    // 2026 source file) lands in FA correctly under this rule.
    const fileContract = fbgmContract(player, season);
    const sourceContract = fileContract && salaryScale !== 1 && fileContract.amount != null
      ? { ...fileContract, amount: Math.max(LEAGUE_MINIMUM_SALARY * 1000, fileContract.amount * salaryScale) }
      : fileContract;
    const rawExp = sourceContract?.exp;
    const draftedThisSeason = player.draft?.year === season;
    const isExpiredFA = rawExp != null && rawExp <= season && !draftedThisSeason;

    // Cross-team ghost-tid guard — REMOVED (May 9 2026).
    //
    // The old correctedTid heuristic scanned a player's transactions array
    // for recent trade entries and overrode the player's tid when they
    // disagreed. This was added for Brian Robinson Jr (tid=28 in the source
    // JSON, but a 2026 trade tx showed tid=27/SF). However, after the
    // roster was reconciled against live sources (ESPN, Spotrac), every
    // player's tid is now manually maintained and authoritative. The
    // transactions array is NOT maintained and contains stale entries from
    // the original FBGM export. The override was misrouting 28 players
    // (Kaiir Elam to DAL, DeAndre Hopkins to KC, Trey Hendrickson to CIN,
    // Davante Adams to NYJ, etc.) — every one of them WRONG because the
    // tid was already correct and the transaction was outdated.
    //
    // The player's tid IS the source of truth. Trust it unconditionally.

    // Future draft prospects (tid=-1 with draft year beyond current season)
    // go into the players array but NOT the FA pool — the draft engine
    // discovers them by scanning all players for draftYear === targetYear.
    // Putting them in freeAgentIds would surface them on the FA page.
    const isFutureDraftProspect = isFreeAgent && draftYear != null && draftYear > season;

    // Current free agents (tid=-1, not future prospects) and expired-
    // contract players both go to the FA pool with league-min contracts.
    const isFA = (isFreeAgent && !isFutureDraftProspect) || isExpiredFA;

    const contract = (isFA || isFutureDraftProspect)
      ? { salary: LEAGUE_MINIMUM_SALARY, yearsLeft: 0, guaranteed: 0, totalYears: 0 }
      : mapContract(sourceContract, season, player.draft);

    const playerId = `player-${player.pid}`;
    // Only add current FAs to the freeAgentIds list — NOT future prospects
    if (isFA) expiredFreeAgentIds.push(playerId);
    else if (!isFutureDraftProspect && (player.bsRosterStatus === 'ps' || player.bsRosterStatus === 'ir')) {
      realRosterStatus[playerId] = player.bsRosterStatus;
    }

    players.push({
      id: playerId,
      firstName: player.firstName,
      lastName: player.lastName,
      position,
      age,
      experience,
      ratings,
      potential,
      stats: emptyStats(),
      careerStats: emptyStats(),
      contract,
      teamId: (isFA || isFutureDraftProspect)
        ? null
        : (teamByTid.get(player.tid) ?? null),
      draftYear,
      // FBGM source rosters store draft.pick as pick-in-round (e.g. 18 for the
      // 18th pick of the 3rd round). The in-engine draft path stores overall.
      // Normalize imports to overall so the Roster page's "Draft #N" display
      // doesn't show two players from different rounds with the same number.
      draftPick: computeOverallPick(draftYear, player.draft?.round, player.draft?.pick),
      // Persist round + drafting team so the Draft Results panel can find
      // historic picks (R1-R3 typically pre-applied in the source roster)
      // when the in-game draftResults array doesn't have an entry for that
      // overall pick.
      draftRound: player.draft?.round,
      draftTeamId: player.draft?.tid != null ? teamByTid.get(player.draft.tid) : undefined,
      retired: false,
      // Some source exports (FBGM/ESPN) carry injury.type as a status *object*
      // ({id,name,description,abbreviation}) rather than a plain string. Rendering
      // that object as a React child crashes the dashboard (React #31). Coerce to
      // a readable string here so imported rosters are always safe to render.
      injury: (() => {
        const rawType: unknown = player.injury?.type;
        const injuryType = typeof rawType === 'string'
          ? rawType
          : rawType && typeof rawType === 'object'
            ? String(
                (rawType as { description?: string }).description
                ?? (rawType as { name?: string }).name
                ?? (rawType as { abbreviation?: string }).abbreviation
                ?? 'Injured',
              )
            : undefined;
        return injuryType && injuryType !== 'Healthy'
          ? { type: injuryType, weeksLeft: Math.max(1, player.injury?.gamesRemaining ?? 1) }
          : null;
      })(),
      ratingHistory: [],
      onIR: false,
      mood: 60 + Math.floor(Math.random() * 30),
      photoUrl: absoluteImageUrl(player.imgURL),
      jerseyNumber: fbgmJerseyNumber(player),
    });
  }

  // Draft classes are typically stored as tid = -2 for upcoming draft years.
  // Pull all classes from current season forward so each draft year stays separate.
  const importedProspects: Player[] = [];
  for (const player of league.players) {
    if (player.tid !== -2) {
      continue;
    }
    const draftYear = player.draft?.year;
    if (!draftYear || draftYear < season) {
      continue;
    }
    const rating = latestRatings(player, season);
    if (!rating) continue;
    const { ratings, potential, position } = mapRatings(rating);
    if (!position) continue;
    const age = Math.max(20, season - (player.born?.year ?? season - 21));
    importedProspects.push({
      id: `player-${player.pid}`,
      firstName: player.firstName,
      lastName: player.lastName,
      position,
      age,
      experience: 0,
      ratings,
      potential,
      stats: emptyStats(),
      careerStats: emptyStats(),
      contract: { salary: 0, yearsLeft: 0, guaranteed: 0, totalYears: 0 },
      teamId: null,
      draftYear,
      draftPick: null,
      retired: false,
      injury: null,
      ratingHistory: [],
      onIR: false,
      mood: 70,
      photoUrl: absoluteImageUrl(player.imgURL),
      jerseyNumber: fbgmJerseyNumber(player),
    });
  }

  players.push(...importedProspects);

  // ── Fix stale / minimum-salary contracts for imported players ──────────
  // Roster files often update a player's team (tid) to reflect real FA moves
  // without also updating the contract object. This leaves good players on
  // league-minimum deals. Re-price any rostered player whose salary is
  // significantly below what their OVR warrants.
  // Uploaded leagues: the contracts are the player's own league history, not
  // stale data, so they are never re-priced.
  for (const p of isUpload ? [] : players) {
    if (!p.teamId || p.experience === 0) continue; // skip FAs and prospects
    const fair = estimateSalary(p.ratings.overall, p.position, p.age, p.potential);
    // Flag as stale: on a team, paid near the league minimum, but fair value is much higher
    if (p.contract.salary <= LEAGUE_MINIMUM_SALARY + 0.1 && fair > LEAGUE_MINIMUM_SALARY * 2) {
      const salary = Math.round(fair * 10) / 10;
      const yearsLeft = Math.max(1, p.contract.yearsLeft);
      p.contract = { salary, yearsLeft, guaranteed: generateGuaranteed(salary, yearsLeft), totalYears: yearsLeft };
    }
  }

  const rosterByTeamId = new Map<string, string[]>();
  const payrollByTeamId = new Map<string, number>();
  for (const player of players) {
    if (!player.teamId) continue;
    const roster = rosterByTeamId.get(player.teamId) ?? [];
    roster.push(player.id);
    rosterByTeamId.set(player.teamId, roster);
    payrollByTeamId.set(player.teamId, (payrollByTeamId.get(player.teamId) ?? 0) + player.contract.salary);
  }

  // Pre-compute draft picks from the source JSON. The file encodes real
  // ownership including trades (e.g. Dexter Lawrence's pick to CIN, Mauigoa
  // to NYG at 10) — previously the import ignored raw.draftPicks entirely
  // and hardcoded `rounds 1-7 × season / +1 / +2` for every team, so traded
  // picks reverted and already-consumed picks reappeared.
  //
  // Convention: group by current owner. For a given (year, round, ownerTid)
  // we use the source record and carry originalTid over. Any (team, year)
  // combo the source file DOESN'T cover falls back to the old synthesized
  // default — important for years beyond the file's horizon (e.g. 2029+
  // once a user plays past the file's range).
  const sourcePicks = league.draftPicks ?? [];
  const picksByOwner = new Map<string, Array<{ id: string; year: number; round: number; originalTeamId: string; ownerTeamId: string }>>();
  const yearsCoveredPerOwner = new Map<string, Set<number>>();
  for (const sp of sourcePicks) {
    const ownerId = teamByTid.get(sp.tid);
    if (!ownerId) continue; // unknown tid — skip defensively
    const originalId = teamByTid.get(sp.originalTid) ?? ownerId;
    const list = picksByOwner.get(ownerId) ?? [];
    list.push({
      id: uuid(),
      year: sp.season,
      round: sp.round,
      originalTeamId: originalId,
      ownerTeamId: ownerId,
    });
    picksByOwner.set(ownerId, list);
    // Track which (team, year) combos the source file provided so we don't
    // double-up by also synthesizing defaults for those years.
    const yrs = yearsCoveredPerOwner.get(ownerId) ?? new Set<number>();
    yrs.add(sp.season);
    yearsCoveredPerOwner.set(ownerId, yrs);
  }

  // Uploaded FBGM leagues keep the player's own depth chart (their starters),
  // keyed by team id. Curated roster files keep the ratings sort.
  const sourceDepthByTeamId = new Map<string, Record<string, number[]>>();
  if (league.bsSource === 'upload') {
    for (const t of league.teams) {
      const id = teamByTid.get(t.tid);
      if (id && t.depth && typeof t.depth === 'object') sourceDepthByTeamId.set(id, t.depth);
    }
  }

  const finalizedTeams = teams.map((team) => {
    const rosterIds = rosterByTeamId.get(team.id) ?? [];
    const teamPlayers = players.filter(p => p.teamId === team.id);
    const sourceDepth = sourceDepthByTeamId.get(team.id);
    const depthChart = POSITIONS.reduce<Record<Position, string[]>>((acc, pos) => {
      acc[pos] = orderByFbgmDepth(
        teamPlayers.filter(p => p.position === pos),
        sourceDepth?.[pos],
      ).map(p => p.id);
      return acc;
    }, {} as Record<Position, string[]>);

    // Merge source picks with synthesized defaults for uncovered years only.
    const sourceOwned = picksByOwner.get(team.id) ?? [];
    const covered = yearsCoveredPerOwner.get(team.id) ?? new Set<number>();
    const synthesized = [season, season + 1, season + 2]
      .filter(yr => !covered.has(yr))
      .flatMap((yr) =>
        [1, 2, 3, 4, 5, 6, 7].map((round) => ({
          id: uuid(),
          year: yr,
          round,
          originalTeamId: team.id,
          ownerTeamId: team.id,
        })),
      );

    return {
      ...team,
      roster: rosterIds,
      totalPayroll: Math.round((payrollByTeamId.get(team.id) ?? 0) * 10) / 10,
      draftPicks: [...sourceOwned, ...synthesized],
      depthChart,
      deadCap: [],
      franchiseTagUsed: false,
      revenue: { tickets: 0, merchandise: 0, tvDeal: 0, total: 0 },
    };
  });

  // Defensive guard: drop duplicate-player junk stubs. Some source roster
  // files (and community FBGM uploads) ship a real player plus a second
  // undrafted stub for the same person on the same team (e.g. two
  // "Michael Penix Jr." on ATL). The pid-keyed conversion above can't catch
  // these — the stubs carry distinct pids. Same tight rule as the v35 save
  // migration so legit same-name teammates (two real "Connor McGovern")
  // survive: only drop a stub that has a real same-name teammate.
  removeDuplicateStubs(finalizedTeams, players);
  flagRealPlayersWithoutPhoto(players);

  // Integrity validator — runs after the import is fully assembled. Catches
  // snapshot-generation bugs where the source roster file was serialized
  // mid-offseason or with stale team assignments. Logs everything as a
  // grouped console.warn (no throws — we don't want one bad pick to break
  // a 50MB import). Tofftanaut 4/27 §4.1: 49ers showing up on SEA, Day 3
  // picks on expiring deals, etc.
  validateImportedLeague(season, finalizedTeams, players);

  const realSeason = convertRealSeason(league, season, teamByTid, new Set(players.map(p => p.id)));

  const realHeadCoaches = realHeadCoachesFromFile(league.bsCoaches);

  return {
    season, teams: finalizedTeams, players, freeAgentIds: expiredFreeAgentIds, realSeason, realHeadCoaches,
    realRosterStatus: Object.keys(realRosterStatus).length > 0 ? realRosterStatus : undefined,
  };
}

/**
 * Remove duplicate-player junk stubs in place, and scrub the dropped ids
 * from team rosters + depth charts. A stub is an undrafted player (round
 * 0/undefined) with no pro experience; we only drop it when a same-team
 * teammate shares its last name + first-name 4-char prefix (catches the
 * Micheal/Michael spelling split) and that teammate is real (drafted or
 * experienced). Two real same-name teammates are both "real" → both kept.
 */
function removeDuplicateStubs(teams: Team[], players: Player[]): void {
  const norm = (s: string | undefined) => (s ?? '').trim().toLowerCase();
  const isStub = (p: Player) =>
    (p.draftRound == null || p.draftRound === 0) && (p.experience ?? 0) === 0;
  const isReal = (p: Player) =>
    (p.draftRound != null && p.draftRound >= 1) || (p.experience ?? 0) > 0;

  const groups = new Map<string, Player[]>();
  for (const p of players) {
    if (!p.teamId) continue;
    const key = `${norm(p.lastName)}|${p.teamId}`;
    const list = groups.get(key) ?? [];
    list.push(p);
    groups.set(key, list);
  }
  const dropIds = new Set<string>();
  for (const [, grp] of groups) {
    if (grp.length < 2) continue;
    for (const p of grp) {
      if (!isStub(p)) continue;
      const pf = norm(p.firstName).slice(0, 4);
      const hasRealTwin = grp.some(
        q => q.id !== p.id && isReal(q) && norm(q.firstName).slice(0, 4) === pf && pf.length > 0,
      );
      if (hasRealTwin) dropIds.add(p.id);
    }
  }
  if (dropIds.size === 0) return;

  for (let i = players.length - 1; i >= 0; i--) {
    if (dropIds.has(players[i].id)) players.splice(i, 1);
  }
  for (const t of teams) {
    t.roster = t.roster.filter(id => !dropIds.has(id));
    for (const pos of Object.keys(t.depthChart) as Position[]) {
      t.depthChart[pos] = (t.depthChart[pos] ?? []).filter(id => !dropIds.has(id));
    }
  }
}

function validateImportedLeague(season: number, teams: Team[], players: Player[]): void {
  const issues: string[] = [];

  // 1. No duplicate player IDs across the league
  const seen = new Set<string>();
  let dupCount = 0;
  for (const p of players) {
    if (seen.has(p.id)) dupCount++;
    seen.add(p.id);
  }
  if (dupCount > 0) issues.push(`${dupCount} duplicate player id(s)`);

  // 2. Every player's teamId references a real team
  const teamIds = new Set(teams.map(t => t.id));
  let orphans = 0;
  for (const p of players) {
    if (p.teamId && !teamIds.has(p.teamId)) orphans++;
  }
  if (orphans > 0) issues.push(`${orphans} players with unknown teamId`);

  // 3. Day 3 picks (rounds 4-7) shouldn't be on contracts that already
  //    expired — the mapContract guard should have caught these but log
  //    anything that slipped past so the snapshot bug stays visible.
  let badRookieDeals = 0;
  for (const p of players) {
    if (p.draftYear === season && (p.draftRound ?? 0) >= 4 && p.contract.yearsLeft <= 1) {
      badRookieDeals++;
    }
  }
  if (badRookieDeals > 0) issues.push(`${badRookieDeals} current-season Day 3 picks on 1-year contracts`);

  if (issues.length > 0) {
    // eslint-disable-next-line no-console
    console.warn('[leagueImport] integrity warnings:', issues.join(' · '));
  }
}

/** Thrown when the URL points to a BS Football native save export (the
 *  `{ state, version }` shape produced by Save/Load → Export) rather than
 *  an FBGM raw roster (`{ teams, players, gameAttributes, draftPicks }`).
 *  The FBGM importer can't ingest the native save shape — there's no
 *  conversion step that maps `state.teams` / `state.players` through the
 *  FBGM-rating normalization layer. Callers should surface a clearer
 *  message than the generic "Failed to load league file." (somedude4759
 *  5/27 attempted to URL-import the FSL-2 community save at
 *  https://raw.githubusercontent.com/SunsFan99/FSL-2/main/FSL-2104-Season/grid.json
 *  and silently fell back to a default league.) */
export class BsfNativeSaveImportError extends Error {
  /** The parsed native-save JSON ({ state, version }). Carried so the caller can
   *  route it straight into the running app instead of dead-ending on the error
   *  (§1.3 — somedude4759 5/29). Undefined only when constructed without it. */
  readonly nativeSave?: unknown;
  constructor(nativeSave?: unknown) {
    super(
      "This URL points to a BS Football save export, not an FBGM roster file. " +
      "BS Football saves can only be loaded via Save/Load → Import (not by URL). " +
      "Try downloading the file and opening it from the Save/Load menu.",
    );
    this.name = 'BsfNativeSaveImportError';
    this.nativeSave = nativeSave;
  }
}

export function looksLikeBsfNativeSave(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Record<string, unknown>;
  // BS-native save export shape: { state: {...}, version: N }, no top-level teams.
  return 'state' in obj && 'version' in obj && !('teams' in obj);
}

export async function loadLeagueFromUrl(url: string): Promise<ImportedLeagueData> {
  const data = await fetch(url, { cache: 'no-store' })
    .then((response) => {
      if (!response.ok) {
        throw new Error(`Failed to load league data: ${response.status}`);
      }
      return response.json() as Promise<unknown>;
    })
    .then((raw) => {
      if (looksLikeBsfNativeSave(raw)) {
        throw new BsfNativeSaveImportError(raw);
      }
      return convertFbgmLeague(raw as FbgmLeagueFile);
    });
  return data;
}

/** Thrown for an uploaded file that isn't a Football GM league or a BS save. */
export class LeagueFileUploadError extends Error {}

/** Result of reading a file the player picked on the new-league screen. */
export type UploadedLeagueFile =
  | { kind: 'native'; nativeSave: unknown }
  | { kind: 'fbgm'; league: ImportedLeagueData; url: string };

/** Read a league file the player uploaded: a Football GM export (`.json`, or
 *  the `.json.gz` FBGM writes by default) or a BS Football save backup.
 *
 *  For a Football GM league it returns the converted league plus a blob: URL
 *  holding the (decompressed, upload-tagged) JSON. newLeague() re-reads the
 *  league by URL, so the blob URL lets an upload ride the same path as a
 *  pasted link. The caller owns the URL and should revoke it when replaced. */
export async function readUploadedLeagueFile(file: Blob): Promise<UploadedLeagueFile> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const isGzip = bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
  let text: string;
  try {
    text = isGzip
      ? await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text()
      : new TextDecoder().decode(bytes);
  } catch {
    throw new LeagueFileUploadError('Could not unzip that file. Try exporting it again from Football GM.');
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new LeagueFileUploadError('That file is not a valid league file.');
  }
  if (looksLikeBsfNativeSave(raw)) return { kind: 'native', nativeSave: raw };
  const obj = raw as Partial<FbgmLeagueFile> | null;
  if (!obj || !Array.isArray(obj.teams) || !Array.isArray(obj.players) || obj.teams.length < 2) {
    throw new LeagueFileUploadError(
      'That doesn’t look like a Football GM league. In Football GM, go to Tools → Export League and upload that file.',
    );
  }
  const tagged: FbgmLeagueFile = { ...(obj as FbgmLeagueFile), bsSource: 'upload' };
  const league = convertFbgmLeague(tagged);
  if (league.players.filter(p => p.teamId).length < league.teams.length * 22) {
    throw new LeagueFileUploadError('That league doesn’t have enough players on its rosters to play games.');
  }
  const url = URL.createObjectURL(new Blob([JSON.stringify(tagged)], { type: 'application/json' }));
  return { kind: 'fbgm', league, url };
}

/** Light metadata pulled from a native save for the import-success toast. */
export interface NativeSaveMeta {
  season?: number;
  teamAbbr?: string;
  teamName?: string;
}

/** Route a detected BS-native save (from a URL import) into the running app.
 *
 *  A native save export is exactly the persisted autosave shape
 *  (`{ state, version }`), so loading it is the same operation Save/Load uses:
 *  write it to the `gridiron-gm-autosave` key, then let the caller reload — the
 *  persist middleware rehydrates and runs the normal save migrations on mount.
 *  Returns light metadata so the caller can explain what happened. Throws if the
 *  value isn't actually a native save (defensive — the caller already detected
 *  it via looksLikeBsfNativeSave). */
export async function loadNativeSaveIntoApp(nativeSave: unknown): Promise<NativeSaveMeta> {
  if (!looksLikeBsfNativeSave(nativeSave)) {
    throw new Error('Not a BS Football save export.');
  }
  const blob = JSON.stringify(nativeSave);
  const { setItem } = await import('@bs/core/storage');
  await setItem('gridiron-gm-autosave', blob);

  const state = (nativeSave as { state?: Record<string, unknown> }).state ?? {};
  const season = typeof state.season === 'number' ? state.season : undefined;
  const userTeamId = state.userTeamId as string | undefined;
  const teams = Array.isArray(state.teams)
    ? (state.teams as Array<{ id: string; abbreviation?: string; name?: string }>)
    : [];
  const team = teams.find(t => t.id === userTeamId);
  return { season, teamAbbr: team?.abbreviation, teamName: team?.name };
}
