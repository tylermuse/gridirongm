/**
 * The college league's data model (BUILD-SPEC section 6).
 *
 * Everything here is plain data: it is what the Dexie tables hold and what the
 * cloud snapshot serializes. Modules under lib/league use relative imports
 * only, so the root test suite can load them.
 */
import type { PersonalityTrait, PlayerRatings, PlayerStats, Position, ScoringPlay, SubPosition } from '@bs/sport-football/types';

/** GR is a fifth-year player: since June 2026 everyone gets five seasons in five years, and there are no redshirts. */
export type ClassYear = 'FR' | 'SO' | 'JR' | 'SR' | 'GR';
export const CLASS_YEARS: readonly ClassYear[] = ['FR', 'SO', 'JR', 'SR', 'GR'];
export const ELIGIBILITY_SEASONS = 5;
/** How a class year is shown on screen. */
export const classLabel = (c: ClassYear) => (c === 'GR' ? '5th' : c);

/** Satisfies SimPlayer from @bs/sport-football, so the game engines take it as is. */
export interface CollegePlayer {
  /** Short and league-local (decision 12). Never leaves this save. */
  id: string;
  firstName: string;
  lastName: string;
  position: Position;
  subPosition?: SubPosition;
  age: number;
  ratings: PlayerRatings;
  potential: number;
  /** Program id, or null once he has left. */
  teamId: string | null;
  classYear: ClassYear;
  /** Seasons of competition already used. */
  seasonsPlayed: number;
  homeState: string;
  /** Recruiting rank as a prospect. Never changes. */
  stars: 2 | 3 | 4 | 5;
  /** His national rank as a recruit, for players who came through recruiting. */
  recruitRank?: number;
  injury: { type: string; weeksLeft: number } | null;
  /** 0-100. Drives portal entry later. */
  mood: number;
  personality?: PersonalityTrait;
  discipline?: number;
  /** This season's NIL allocation, in $K. */
  nil?: number;
  jerseyNumber?: number;
  height?: string;
  weight?: number;
  awards?: { award: string; season: number }[];
  /** True for a player from the real roster file, false or absent for a generated one. */
  real?: boolean;
  /** uuid, minted the first time he is exported in a draft class (section 9). */
  exportId?: string;
  /** Set while he is in the transfer portal (teamId is null then). */
  portal?: { from: string; why: PortalMove['why']; /** The day of the window he makes up his mind. */ decides: number; /** Programs that have offered him a place. */ offers: string[] };
  /** Set once he has transferred in. */
  transfer?: { from: string; season: number };
  /** Set when he has left college football. He stays in the league's records (teamId null) if he went to the draft or won an award. */
  departed?: { season: number; reason: 'draft' | 'graduated' | 'left'; programId: string; draftGrade?: number };
}

/** A program inside a league. Identity strings are copied from the programs data file so a league survives a later rename there. */
export interface Program {
  id: string;
  school: string;
  nickname: string;
  abbreviation: string;
  primaryColor: string;
  secondaryColor: string;
  conference: string;
  state: string;
  /** 0-100. Moves slowly with results. */
  prestige: number;
  /** One list of player ids per position, best first. The sim is handed the dressed two-deep cut from this (decision 13). */
  depthChart: Record<Position, string[]>;
  baseFormation: '3-4' | '4-3' | 'Nickel';
  /** The coaching staff. Leagues from when the player was his own head coach have none at his program; `staffOf` fills it. Absent in leagues made before coaches existed. */
  staff?: Partial<Record<StaffRole, Coach>>;
}

export type StaffRole = 'HC' | 'OC' | 'DC' | 'QB' | 'RB' | 'WR' | 'OL' | 'DL' | 'LB' | 'DB';
export interface Coach {
  name: string;
  age: number;
  /** 0-100: how well he teaches. */
  dev: number;
  /** 0-100: how well he recruits. */
  rec: number;
  /** The first season he works in this job. */
  since: number;
  /** Head coaches: record in this job, and seasons in a row well under expectations. */
  wins?: number;
  losses?: number;
  under?: number;
}
/** One head-coaching change. */
export interface CoachMove {
  programId: string;
  /** Who left the job, and why. 'you' means the player took it. */
  out: string;
  why: 'fired' | 'retired' | 'left' | 'you';
  in: string;
  /** Where the new man came from, if he was coaching in the league. */
  from?: string;
  fromRole?: StaffRole;
  /** The season's record that went with it. */
  record?: [number, number];
}
/** The player's own job. */
export interface CoachState {
  /** The first season he coaches his current program. */
  since: number;
  /** Seasons in a row well under expectations. */
  under: number;
  /** Set in the winter he is fired: he must take one of the offers. */
  fired?: boolean;
  /** Programs offering him their job this winter. */
  offers: string[];
  /** Staff changes he has made this winter. */
  hires: number;
  /** Jobs he has left. */
  jobs: { programId: string; from: number; to: number; wins: number; losses: number; fired?: boolean }[];
}

/** One row per program per season. Kept apart from Program so a week of games does not rewrite depth charts. */
export interface Standing {
  programId: string;
  season: number;
  wins: number;
  losses: number;
  conferenceWins: number;
  conferenceLosses: number;
  pointsFor: number;
  pointsAgainst: number;
}

/** Only non-zero stat fields are stored. */
export type PlayerSeasonStats = { playerId: string; season: number; teamId: string } & Partial<PlayerStats>;

/** A game's leader in one category: [playerId, category, yards, touchdowns]. */
export type GameLeader = [string, 'pass' | 'rush' | 'rec', number, number];

/** One side's compact line, kept for every played game. */
export interface GameTeamLine {
  passYards: number;
  rushYards: number;
  interceptions: number;
  leaders: GameLeader[];
}

/** The full record of a game: every player's line and the scoring summary. Kept only for the user's games (about 15 KB each). */
export interface BoxScore {
  /** The game's id. */
  id: string;
  season: number;
  playerStats: Record<string, Partial<PlayerStats>>;
  scoringPlays: ScoringPlay[];
}

/** One scheduled game. Once played it also holds the score and each side's compact line. */
export interface Game {
  id: string;
  season: number;
  /** 1 to REGULAR_SEASON_WEEKS. */
  week: number;
  homeId: string;
  awayId: string;
  /** Counts in the conference standings. */
  conference: boolean;
  /** A rivalry game (lib/data/rivalries.json). */
  rivalry?: boolean;
  played: boolean;
  homeScore: number;
  awayScore: number;
  home?: GameTeamLine;
  away?: GameTeamLine;
  /** Postseason games only. Regular-season games have none. */
  kind?: 'title' | 'playoff' | 'bowl';
  /** What the game is called: "SEC championship", "Quarterfinal", "Bowl game". */
  label?: string;
  /** Playoff round, 1 for the first. */
  round?: number;
  /** Played at a neutral site: no home edge. `homeId` is then just the better seed. */
  neutral?: boolean;
  homeSeed?: number;
  awaySeed?: number;
}

export type PlayoffFormatId = 'cfp12' | 'cfp24';

/** An award handed out at the end of a season. */
export interface AwardRow { award: string; playerId: string; programId: string }

/** Where a season's postseason stands. Lives on the league's meta row. */
export interface PostseasonState {
  format: PlayoffFormatId;
  /** 0 = conference title games next, 1.. = that playoff round next. */
  stage: number;
  /** Conference to its champion's program id. */
  champions: Record<string, string>;
  /** The committee's final ranking after the title games: every program, best first. */
  ranking: string[];
  /** The playoff field, best seed first. */
  seeds: string[];
  /** Who is in each slot of the round about to be played; '' is an empty slot (its neighbour has a bye). */
  bracket: string[];
  championId?: string;
  awards?: AwardRow[];
}

/**
 * Where the league is in its year. 'offseason' is the moment after the
 * national championship; each offseason step after it is its own phase, so a
 * league reloaded halfway through the offseason picks up at the same step.
 */
export type LeaguePhase = 'preseason' | 'regular' | 'postseason' | 'offseason' | 'departures' | 'portal' | 'development' | 'incoming';

/** One finished season, kept for good. */
export interface HistoryRow {
  season: number;
  championId: string;
  /** The final ranking's top 25, program ids. */
  top25: string[];
  /** Awards with the winner's name, since he may no longer be in the league. */
  awards: (AwardRow & { name: string })[];
  /** Every program's regular-season record: [wins, losses]. */
  records: Record<string, [number, number]>;
}

/** What the offseason did to the user's program, for the offseason page. Replaced each year. */
/** Shares of a program's yearly NIL money, in percent, adding up to 100. */
export interface NilSplit { retain: number; portal: number; recruits: number }

/** One player's trip through the transfer portal. */
export interface PortalMove {
  playerId: string;
  name: string;
  position: Position;
  overall: number;
  from: string;
  /** Where he ended up: a program, his old one if he came back, null if he left the game. Absent while he is still deciding. */
  to?: string | null;
  why: 'playing time' | 'bigger program' | 'unhappy' | 'fresh start' | 'money' | 'coaching change';
  day?: number;
}

/** The transfer window, league-wide. */
export interface PortalState {
  /** Days played, 0 to 10. */
  day: number;
  closed: boolean;
  entered: number;
  moved: number;
  returned: number;
  leftSport: number;
  /** The biggest moves so far, best player first. */
  news: PortalMove[];
}

export interface OffseasonSummary {
  season: number;
  left: { name: string; position: Position; classYear: ClassYear; overall: number; reason: 'draft' | 'graduated' | 'left'; draftGrade?: number }[];
  developed: { playerId: string; from: number; to: number }[];
  arrived: string[];
  prestige?: { from: number; to: number };
  /** Signing day, once the class has signed. */
  signing?: SigningDay;
  /** Your program in the transfer portal: who went in, and who came. */
  portal?: { left: PortalMove[]; joined: string[] };
  /** Your players who asked for NIL money this winter and were not paid. */
  unpaid?: number;
}

/** One program's recruiting class. */
export interface ClassRow {
  programId: string;
  /** 1 is the best class in the country. */
  rank: number;
  score: number;
  size: number;
  /** Signees with 5, 4, 3 and 2 stars. */
  stars: [number, number, number, number];
}

/** One announcement on signing day. */
export interface SigningNote {
  name: string;
  position: Position;
  stars: number;
  rank: number;
  /** Where he signed. */
  to: string;
  /** The program he had been committed to, when he flipped. */
  from?: string;
  /** The runner-up, for a prospect who decided on the day. */
  over?: string;
  /** Whether the coach was recruiting him. */
  yours?: boolean;
}

export interface SigningDay {
  season: number;
  classes: ClassRow[];
  /** The day's news, biggest name last. */
  notes: SigningNote[];
  /** Prospects who signed, and walk-ons added to fill out rosters. */
  signed: number;
  walkOns: number;
  flips: number;
}

export interface LeagueMeta {
  id: string;
  name: string;
  /** Season year, e.g. 2026 means the 2026 season. */
  season: number;
  week: number;
  phase: LeaguePhase;
  /** The program the player coaches. */
  userProgramId: string;
  /** Seed the league was created from. */
  seed: number;
  /** Next value for the short-id counter. */
  nextId: number;
  /** Where the starting rosters came from. */
  rosterSource: 'real' | 'generated';
  rosterLimit: number;
  createdAt: number;
  updatedAt: number;
  /** Which playoff this league uses. 'auto' (or absent) follows real life: 12 teams in 2026, 24 from 2027. */
  playoffFormat?: 'auto' | PlayoffFormatId;
  postseason?: PostseasonState;
  offseason?: OffseasonSummary;
  portal?: PortalState;
  /** How the coach splits his NIL money. Absent means the default. */
  nilSplit?: NilSplit;
  /** The player's job: tenure, job security and offers. Absent in leagues made before coaches existed. */
  coach?: CoachState;
  /** The last winter's head-coaching changes. */
  carousel?: { season: number; moves: CoachMove[] };
  /** Bumped when the stored shape changes, so old saves can be migrated. */
  schemaVersion: number;
}

export const PRIORITY_KEYS = ['playingTime', 'proximity', 'prestige', 'nil', 'coachStability', 'proPipeline'] as const;
export type RecruitPriority = (typeof PRIORITY_KEYS)[number];

/**
 * A high school prospect in this year's class. He is a row of his own until
 * signing day, when a signed recruit becomes a CollegePlayer with the same id
 * and the rest are deleted.
 *
 * Kept small on purpose: about 3,200 of these are saved every season. His full
 * ratings are not stored. They are rebuilt from the league's seed and his id
 * (recruitRatings), and `overall` is what that rebuild gives.
 */
export interface Recruit {
  id: string;
  firstName: string;
  lastName: string;
  position: Position;
  homeState: string;
  height: string;
  weight: number;
  /** Public, and only roughly right: set from a noisy read of how good he is. */
  stars: 2 | 3 | 4 | 5;
  /** Public national rank in his class, 1 is best. Noisy in the same way. */
  rank: number;
  /** Public rank among prospects at his position. */
  positionRank: number;
  /** Hidden. The level his ratings are generated around. */
  talent: number;
  /** Hidden. His true overall as a freshman. */
  overall: number;
  /** Hidden. */
  potential: number;
  /** Hidden until scouted. What he cares about, in PRIORITY_KEYS order; the six weights sum to 100. */
  priorities: number[];
  /** Programs in the race for him, at most 12. A program's board is the prospects whose list it is on. */
  considering: Suitor[];
  /** A commitment is soft until signing day. */
  committedTo: string | null;
  /** The program he was committed to before he flipped. */
  flippedFrom?: string;
  /** Hidden. The first week he is ready to commit. */
  decides: number;
}

/** One program in the race for a prospect. Short keys: about 30,000 of these are saved. */
export interface Suitor {
  /** Program id. */
  p: string;
  /** His interest in that program, 0 to 100. */
  i: number;
  /** 1 once the program has offered a scholarship. He can only commit to a program that has. */
  o?: 1;
  /** 1 once he has visited. */
  v?: 1;
  /** The program's NIL offer, in $K a year. */
  n?: number;
}

/** What happened to one prospect on a coach's board, with the reason, for the recruiting page. */
export interface BoardEvent {
  week: number;
  recruitId: string;
  text: string;
  /** Change in his interest in the coach's program. 0 for news that is not a change. */
  delta: number;
}

/**
 * A coach's recruiting desk. The prospects on a board are not listed here:
 * they are the recruits whose `considering` list includes the program. Only
 * the user's program has a row; CPU programs need nothing saved.
 */
export interface RecruitingBoard {
  programId: string;
  /** The staff spends whatever points the coach leaves when the week is played. */
  auto: boolean;
  /** Points left to spend this week. */
  points: number;
  /** How well the staff has scouted a prospect, 1 to 3, by recruit id. */
  scouted: Record<string, number>;
  /** Actions already used on a prospect this week, as letters: c contact, p pitch. */
  done: Record<string, string>;
  /** Prospects visiting for this week's home game. */
  visits: string[];
  /** This week's actions and last week's results, newest last. */
  log: BoardEvent[];
}

/** A whole league in memory: what creation returns and what a snapshot holds. */
export interface LeagueState {
  meta: LeagueMeta;
  programs: Program[];
  standings: Standing[];
  players: CollegePlayer[];
  playerSeasonStats: PlayerSeasonStats[];
  games: Game[];
  boxScores: BoxScore[];
  history: HistoryRow[];
  /** This season's high school class. They sign after the season. */
  recruits: Recruit[];
  boards: RecruitingBoard[];
}

/**
 * A change to a league, as rows. Every engine function returns one of these:
 * the store applies it to the league in memory (patch.ts) and hands the same
 * object to saveChanges (db.ts), so memory and disk cannot drift apart.
 * Anything left out is not touched.
 */
export interface LeaguePatch {
  meta?: LeagueMeta;
  /** Rows to add or replace, matched by their key. */
  programs?: Program[];
  standings?: Standing[];
  players?: CollegePlayer[];
  playerSeasonStats?: PlayerSeasonStats[];
  games?: Game[];
  boxScores?: BoxScore[];
  history?: HistoryRow[];
  recruits?: Recruit[];
  boards?: RecruitingBoard[];
  /** Ids of recruits to remove (signed, or the class is over). */
  deleteRecruits?: string[];
  /** Ids of players to remove for good (graduated, cut). */
  deletePlayers?: string[];
  /** Stat rows to remove, by player and season. */
  deletePlayerStats?: { playerId: string; season: number }[];
  /** Ids of games and box scores to remove (old seasons). */
  deleteGames?: string[];
  deleteBoxScores?: string[];
}

/**
 * 2: `redshirted` removed from players. The NCAA replaced redshirts with five
 *    seasons in five years in June 2026 (docs/college/NEXT-BUILD.md).
 * 3: leagues have a schedule (`games`). An older league is given one when loaded.
 * 4: leagues have a recruiting class (`recruits`). An older league is given this season's when loaded.
 * 5: recruiting is open: prospects have programs after them and the coach has a board.
 */
export const SCHEMA_VERSION = 5;
export const DEFAULT_ROSTER_LIMIT = 85;

/** Players per position on a full 85-man roster. */
export const ROSTER_QUOTA: Record<Position, number> = {
  QB: 5, RB: 6, WR: 11, TE: 5, OL: 15, DL: 12, LB: 10, CB: 10, S: 7, K: 2, P: 2,
};

/** 12 games in 14 weeks, so every program has two open weeks. */
export const REGULAR_SEASON_WEEKS = 14;
export const GAMES_PER_PROGRAM = 12;

/**
 * Players per position who dress for a game: the two-deep the sim is handed
 * (BUILD-SPEC decision 13). The sim averages line play over every lineman it
 * is given and writes a stat line for every player it is given, so it never
 * gets all 85.
 */
export const DRESSED_QUOTA: Record<Position, number> = {
  QB: 2, RB: 4, WR: 7, TE: 3, OL: 8, DL: 8, LB: 6, CB: 5, S: 4, K: 1, P: 1,
};
