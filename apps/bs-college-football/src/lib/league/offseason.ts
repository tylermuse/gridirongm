/**
 * The offseason (docs/college/NEXT-BUILD.md step 10a, rules in section 5.1).
 *
 * Four steps, each one call to advanceOffseason and each its own phase, so a
 * league reloaded mid-offseason resumes where it was:
 *
 *   offseason ─ departures ─▶ departures ─ portal opens ─▶ portal (ten days)
 *             ─ development ─▶ development ─ signing day ─▶ incoming
 *             ─ new season ─▶ preseason
 *
 * Awards were handed out when the champion was crowned. The incoming class is
 * the recruiting class: signingDay() signs it and turns it into freshmen.
 */
import { applyPatch, mergePatches } from './patch';
import { coachOf, coachingBonus, runCarousel, staffOf, takeJob, teachingScore } from './coaches';
import { defaultRetention } from './nil';
import { PORTAL_DAYS, openPortal, portalDay } from './portal';
import { openRecruiting } from './recruiting';
import { generateRecruitClass } from './recruits';
import { signingDay } from './signing';
import { POSITION_WEIGHTS, recalculateOvr } from '@bs/sport-football/players/ratings';
import { POSITIONS, type PlayerRatings, type Position } from '@bs/sport-football/types';
import { awardScore } from './awards';
import { depthChartOf } from './createLeague';
import { gaussian, rngFor, type Rng } from './random';
import { buildSchedule } from './schedule';
import {
  DEVELOPMENT_GAIN, DEVELOPMENT_JUMP, DEVELOPMENT_STALL_CHANCE, DRAFT_EXPORT_SIZE, DRAFT_GRADE_SPECIALIST_CAP, DRAFT_GRADE_WEIGHTS, DRAFT_SLOTS,
  GAME_HISTORY_SEASONS, fifthYearReturn, LEAVE_SPORT_CHANCE, PRESTIGE_MAX_STEP, declareChance,
} from './tuning';
import {
  CLASS_YEARS,
  type ClassYear, type CollegePlayer, type HistoryRow, type LeagueMeta, type LeaguePatch, type LeagueState, type OffseasonSummary,
  type PlayerSeasonStats, type Program, type Standing,
} from './types';

/** What the next call will do, for the button. Null outside the offseason. */
export function nextOffseasonLabel(meta: LeagueMeta): string | null {
  switch (meta.phase) {
    case 'offseason': return 'Departures';
    case 'departures': return 'Transfer portal opens';
    case 'portal': return meta.portal && !meta.portal.closed ? `Portal day ${meta.portal.day + 1} of ${PORTAL_DAYS}` : 'Player development';
    case 'development': return 'Signing day';
    case 'incoming': return `Start the ${meta.season + 1} season`;
    default: return null;
  }
}

/**
 * One line on what the offseason step that just ran did to the user's program, for the bar at the top of
 * every page: without it, pressing "Continue" away from the Offseason page looks like nothing happened.
 */
export function lastOffseasonResult(state: LeagueState): { text: string; href: string; link: string } | null {
  const { meta } = state;
  const summary = meta.offseason;
  if (!summary) return null;
  const offseasonPage = { href: '/league/offseason', link: 'See what changed' };
  switch (meta.phase) {
    case 'departures': {
      const drafted = summary.left.filter(p => p.reason === 'draft').length;
      return { text: `Departures done: ${summary.left.length} of your players left${drafted ? `, ${drafted} for the pro draft` : ''}.`, ...offseasonPage };
    }
    case 'portal': {
      if (!meta.portal) return null;
      const out = summary.portal?.left.filter(m => m.to !== m.from).length ?? 0, joined = summary.portal?.joined.length ?? 0;
      const day = meta.portal.closed ? 'The portal has closed' : meta.portal.day === 0 ? 'The transfer portal is open' : `Portal day ${meta.portal.day} of ${PORTAL_DAYS} done`;
      const moved = meta.portal.day === 0 && !meta.portal.closed ? `${out} of your players ${out === 1 ? 'has' : 'have'} gone in.` : `${out} of your players ${out === 1 ? 'has' : 'have'} left and ${joined} ${joined === 1 ? 'has' : 'have'} transferred in.`;
      return { text: `${day}: ${moved}`, href: '/league/portal', link: 'Open the portal' };
    }
    case 'development': {
      const up = summary.developed.filter(d => d.to > d.from);
      const best = up[0];
      const who = best ? state.players.find(p => p.id === best.playerId) : undefined;
      const top = best && who ? ` The biggest jump was ${who.firstName} ${who.lastName}, ${best.from} to ${best.to} OVR.` : '';
      return { text: `Player development done: ${up.length} of your ${summary.developed.length} players improved, and everyone moved up a class.${top}`, ...offseasonPage };
    }
    case 'incoming': {
      const rank = summary.signing?.classes.find(c => c.programId === meta.userProgramId)?.rank;
      return { text: `Signing day done: ${summary.arrived.length} new players joined your roster${rank ? `, the No. ${rank} class in the country` : ''}.`, href: '/league/signing-day', link: 'See your class' };
    }
    default: return null;
  }
}

/** 0 to 100: how a pro team would rate him today. OVR mostly, then upside, then what he did this season. */
export function draftGrades(state: LeagueState): Map<string, number> {
  const season = state.meta.season;
  const stats = new Map<string, PlayerSeasonStats>();
  for (const row of state.playerSeasonStats) if (row.season === season) stats.set(row.playerId, row);
  const winPct = new Map<string, number>();
  for (const s of state.standings) if (s.season === season) winPct.set(s.programId, s.wins + s.losses ? s.wins / (s.wins + s.losses) : 0);
  const eligible = state.players.filter(p => p.teamId && (p.classYear === 'JR' || p.classYear === 'SR' || p.classYear === 'GR'));
  const scores = new Map(eligible.map(p => [p.id, awardScore(p, stats.get(p.id), winPct.get(p.teamId!) ?? 0)]));
  // Production is his standing among eligible players at his position, 0 to 100. A share of the position's best score
  // would not do: linemen have no stats, so every lineman scored close to the best and they flooded the class.
  const byPosition = new Map<Position, CollegePlayer[]>();
  for (const p of eligible) { if (!byPosition.has(p.position)) byPosition.set(p.position, []); byPosition.get(p.position)!.push(p); }
  const production = new Map<string, number>();
  for (const group of byPosition.values()) {
    group.sort((a, b) => scores.get(a.id)! - scores.get(b.id)! || b.id.localeCompare(a.id));
    group.forEach((p, i) => production.set(p.id, group.length > 1 ? (i / (group.length - 1)) * 100 : 100));
  }
  // Ratings run a point or two higher at some positions than others (linemen and backs high, safeties and linebackers
  // low). Scouts compare a player with others at his position, so each position's average is levelled to the league's.
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  const leagueOvr = mean(eligible.map(p => p.ratings.overall)), leaguePot = mean(eligible.map(p => p.potential));
  const level = new Map<Position, { ovr: number; pot: number }>();
  for (const [position, group] of byPosition) level.set(position, { ovr: leagueOvr - mean(group.map(p => p.ratings.overall)), pot: leaguePot - mean(group.map(p => p.potential)) });
  const grades = new Map<string, number>();
  for (const p of eligible) {
    const adjust = level.get(p.position)!;
    let grade = DRAFT_GRADE_WEIGHTS.overall * (p.ratings.overall + adjust.ovr) + DRAFT_GRADE_WEIGHTS.potential * (p.potential + adjust.pot)
      + DRAFT_GRADE_WEIGHTS.production * production.get(p.id)!;
    if (p.position === 'K' || p.position === 'P') grade = Math.min(grade, DRAFT_GRADE_SPECIALIST_CAP);
    grades.set(p.id, Math.round(grade * 10) / 10);
  }
  return grades;
}

function departures(state: LeagueState, rng: Rng): LeaguePatch {
  const { meta } = state;
  const season = meta.season;
  const programsById = new Map(state.programs.map(p => [p.id, p]));
  const grades = draftGrades(state);
  const draftRank = new Map([...grades].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([id], i) => [id, i + 1]));

  const fifth = fifthYearReturn(meta, state.history.filter(h => h.season < season).length);
  const leaving = new Map<string, 'draft' | 'graduated' | 'left'>();
  for (const p of state.players) {
    if (!p.teamId) continue;
    const rank = draftRank.get(p.id) ?? Infinity;
    const draftable = rank <= DRAFT_SLOTS;
    if (p.classYear === 'GR') leaving.set(p.id, draftable ? 'draft' : 'graduated');
    else if (draftable && rng() < declareChance(rank)) leaving.set(p.id, 'draft');
    else if (p.classYear === 'SR' && rng() >= fifth) leaving.set(p.id, 'graduated');
    else if (rng() < LEAVE_SPORT_CHANCE) leaving.set(p.id, 'left');
  }

  // The draft class: the best of everyone turning pro, drafted or not. They stay in the save so the class can be exported.
  const inClass = new Set(
    state.players.filter(p => grades.has(p.id) && (leaving.get(p.id) === 'draft' || leaving.get(p.id) === 'graduated'))
      .sort((a, b) => grades.get(b.id)! - grades.get(a.id)! || a.id.localeCompare(b.id)).slice(0, DRAFT_EXPORT_SIZE).map(p => p.id),
  );
  const kept: CollegePlayer[] = [];
  const deletePlayers: string[] = [];
  const left: OffseasonSummary['left'] = [];
  for (const p of state.players) {
    const reason = leaving.get(p.id);
    if (!reason) continue;
    const draftGrade = grades.get(p.id);
    if (p.teamId === meta.userProgramId) {
      left.push({ name: `${p.firstName} ${p.lastName}`, position: p.position, classYear: p.classYear, overall: p.ratings.overall, reason, ...(reason === 'draft' ? { draftGrade } : {}) });
    }
    // The draft class and award winners stay in the league's records; everyone else is removed with his stats.
    if (inClass.has(p.id) || p.awards?.length) {
      kept.push({ ...p, teamId: null, injury: null, departed: { season, reason, programId: p.teamId!, ...(draftGrade !== undefined ? { draftGrade } : {}) } });
    } else {
      deletePlayers.push(p.id);
    }
  }
  const gone = new Set(deletePlayers);
  const deletePlayerStats = state.playerSeasonStats.filter(s => gone.has(s.playerId)).map(s => ({ playerId: s.playerId, season: s.season }));
  const programs = state.programs.map(program => {
    const depthChart = { ...program.depthChart };
    for (const position of POSITIONS) depthChart[position] = (depthChart[position] ?? []).filter(id => !leaving.has(id));
    return { ...program, depthChart };
  });

  const ps = meta.postseason;
  const nameOf = new Map(state.players.map(p => [p.id, `${p.firstName} ${p.lastName}`]));
  const history: HistoryRow = {
    season, championId: ps?.championId ?? '', top25: (ps?.ranking ?? []).slice(0, 25),
    awards: (ps?.awards ?? []).map(a => ({ ...a, name: nameOf.get(a.playerId) ?? '' })),
    records: Object.fromEntries(state.standings.filter(s => s.season === season).map(s => [s.programId, [s.wins, s.losses] as [number, number]])),
  };
  left.sort((a, b) => b.overall - a.overall);
  void programsById;
  // The coaching carousel: firings, retirements, hires, and any job offers for the player.
  const carousel = runCarousel({ ...state, programs }, history.records, rngFor(meta.seed, season, 0, 'carousel'));
  // Winter: the coach's players ask for NIL money. His staff pays the best first; he can change that before the portal opens.
  const retained = defaultRetention(state, state.players.filter(p => p.teamId && !leaving.has(p.id)));
  return {
    meta: { ...meta, phase: 'departures', offseason: { season, left, developed: [], arrived: [] }, coach: carousel.coach, carousel: { season, moves: carousel.moves } },
    programs: carousel.programs, players: [...kept, ...retained], deletePlayers, deletePlayerStats, history: [history],
  };
}

const RATING_KEYS = ['speed', 'strength', 'agility', 'awareness', 'stamina', 'throwing', 'catching', 'carrying', 'blocking', 'tackling', 'coverage', 'passRush', 'kicking'] as const;

/** How many OVR points a player gains on moving up to `next`. Wide on purpose: some jump, some stall. */
export function developmentGain(rng: Rng, next: ClassYear, overall: number, potential: number): number {
  const mean = DEVELOPMENT_GAIN[next] ?? 0;
  const jumpChance = next === 'GR' ? DEVELOPMENT_JUMP.chance / 3 : DEVELOPMENT_JUMP.chance;
  const jumpMean = (DEVELOPMENT_JUMP.least + DEVELOPMENT_JUMP.most) / 2;
  // The ordinary case is centred so that jumps and stalls leave the class average where the table says.
  const usual = (mean - jumpChance * jumpMean - DEVELOPMENT_STALL_CHANCE * -0.5) / (1 - jumpChance - DEVELOPMENT_STALL_CHANCE);
  const roll = rng();
  let gain: number;
  if (roll < jumpChance) gain = DEVELOPMENT_JUMP.least + Math.floor(rng() * (DEVELOPMENT_JUMP.most - DEVELOPMENT_JUMP.least + 1));
  else if (roll < jumpChance + DEVELOPMENT_STALL_CHANCE) gain = rng() < 0.5 ? 0 : -1;
  else gain = Math.round(gaussian(rng, usual, 1.8));
  // Growth slows as he nears his potential.
  const room = potential - overall;
  if (gain > room) gain = Math.round(Math.max(0, room) + (gain - Math.max(0, room)) * 0.3);
  return gain;
}

function development(state: LeagueState, rng: Rng): LeaguePatch {
  const { meta } = state;
  const developed: OffseasonSummary['developed'] = [];
  const players: CollegePlayer[] = [];
  // Coaches get their own stream of random numbers, so they do not disturb the rest of development.
  const coachRng = rngFor(meta.seed, meta.season, 0, 'coaching');
  const staffs = new Map(state.programs.map(program => [program.id, staffOf(state, program)]));
  for (const p of state.players) {
    if (!p.teamId) continue;
    const next = CLASS_YEARS[Math.min(CLASS_YEARS.length - 1, CLASS_YEARS.indexOf(p.classYear) + 1)];
    const staff = staffs.get(p.teamId);
    const gain = developmentGain(rng, next, p.ratings.overall, p.potential) + (staff ? coachingBonus(coachRng, teachingScore(staff, p.position)) : 0);
    const ratings = { ...p.ratings } as unknown as Record<string, number>;
    const weights = POSITION_WEIGHTS[p.position] as Record<string, number>;
    for (const key of RATING_KEYS) if ((weights[key] ?? 0) > 0 || key === 'stamina') ratings[key] = Math.max(20, Math.min(99, ratings[key] + gain));
    ratings.overall = recalculateOvr(ratings as unknown as PlayerRatings, p.position);
    const grown: CollegePlayer = {
      ...p, classYear: next, seasonsPlayed: p.seasonsPlayed + 1, age: p.age + 1,
      ratings: ratings as unknown as PlayerRatings, potential: Math.max(p.potential, ratings.overall),
    };
    players.push(grown);
    if (p.teamId === meta.userProgramId) developed.push({ playerId: p.id, from: p.ratings.overall, to: grown.ratings.overall });
  }
  developed.sort((a, b) => (b.to - b.from) - (a.to - a.from));
  return { meta: { ...meta, phase: 'development', offseason: { ...meta.offseason!, developed } }, players };
}

/** Signing day: the recruiting class signs and becomes next season's freshmen. */
function incoming(state: LeagueState, rng: Rng): LeaguePatch {
  const { meta } = state;
  const { players, deleteRecruits, summary, nextId } = signingDay(state, rng);
  const arrived = players.filter(p => p.teamId === meta.userProgramId).sort((a, b) => b.ratings.overall - a.ratings.overall).map(p => p.id);
  return { meta: { ...meta, phase: 'incoming', nextId, offseason: { ...meta.offseason!, arrived, signing: summary } }, players, deleteRecruits };
}

function newSeason(state: LeagueState): LeaguePatch {
  const { meta } = state;
  const season = meta.season + 1;
  const roster = new Map<string, CollegePlayer[]>(state.programs.map(p => [p.id, []]));
  const healed: CollegePlayer[] = [];
  for (const p of state.players) {
    if (!p.teamId) continue;
    const player = p.injury ? { ...p, injury: null } : p;
    if (p.injury) healed.push(player);
    roster.get(p.teamId)?.push(player);
  }
  // Prestige follows results, slowly.
  const ranking = meta.postseason?.ranking ?? [];
  const place = new Map(ranking.map((id, i) => [id, i]));
  let userPrestige: OffseasonSummary['prestige'];
  const programs: Program[] = state.programs.map(program => {
    let prestige = program.prestige;
    if (place.has(program.id) && ranking.length > 1) {
      const earned = 95 - 70 * (place.get(program.id)! / (ranking.length - 1));
      prestige = Math.round(prestige + Math.max(-PRESTIGE_MAX_STEP, Math.min(PRESTIGE_MAX_STEP, (earned - prestige) * 0.25)));
    }
    if (program.id === meta.userProgramId) userPrestige = { from: program.prestige, to: prestige };
    // Depth charts: best first at every position, newcomers included.
    return { ...program, prestige, depthChart: depthChartOf(roster.get(program.id)!) };
  });
  const standings: Standing[] = programs.map(p => ({ programId: p.id, season, wins: 0, losses: 0, conferenceWins: 0, conferenceLosses: 0, pointsFor: 0, pointsAgainst: 0 }));
  // Trim: full box scores are for the current season only, compact game lines for a few seasons back.
  const deleteBoxScores = state.boxScores.map(b => b.id);
  const deleteGames = state.games.filter(g => g.season < season - GAME_HISTORY_SEASONS).map(g => g.id);
  // Old draft classes go too. Award winners stay for the record books.
  const deletePlayers = state.players.filter(p => p.departed && p.departed.season < season - GAME_HISTORY_SEASONS && !p.awards?.length).map(p => p.id);
  const goneIds = new Set(deletePlayers);
  const deletePlayerStats = state.playerSeasonStats.filter(s => goneIds.has(s.playerId)).map(s => ({ playerId: s.playerId, season: s.season }));
  // Next year's high school class replaces this year's. (Until signing day exists, nobody in the old class has signed.)
  const recruiting = generateRecruitClass(meta.seed, season, programs, state.players, meta.nextId);
  const patch: LeaguePatch = {
    meta: {
      ...meta, season, week: 0, phase: 'preseason', postseason: undefined, portal: undefined, nextId: recruiting.nextId,
      coach: meta.coach ? { ...meta.coach, offers: [], fired: undefined } : undefined,
      offseason: meta.offseason ? { ...meta.offseason, prestige: userPrestige } : undefined,
    },
    programs, standings, players: healed, deleteBoxScores, deleteGames, deletePlayers, deletePlayerStats,
    games: buildSchedule(programs, season, rngFor(meta.seed, season, 0, 'schedule')),
    recruits: recruiting.recruits, deleteRecruits: (state.recruits ?? []).map(r => r.id),
  };
  // Every program opens its board on the new class, from the rosters it now has.
  return mergePatches(patch, openRecruiting(applyPatch(state, patch)));
}

export interface OffseasonStep { patch: LeaguePatch; label: string }

/** Runs the next step of the offseason. Null outside it. */
export function advanceOffseason(state: LeagueState): OffseasonStep | null {
  const { meta } = state;
  const label = nextOffseasonLabel(meta);
  if (!label) return null;
  const rng = (tag: string) => rngFor(meta.seed, meta.season, 0, tag);
  switch (meta.phase) {
    case 'offseason': return { label, patch: departures(state, rng('departures')) };
    case 'departures': {
      // A fired coach who has not chosen takes the best job on offer.
      const coach = coachOf(state);
      const moved = coach.fired && coach.offers.length ? takeJob(state, coach.offers[0]) : null;
      if (moved && 'patch' in moved) {
        const after = applyPatch(state, moved.patch);
        return { label, patch: mergePatches(moved.patch, openPortal(after, rngFor(after.meta.seed, after.meta.season, 0, 'portal'))) };
      }
      return { label, patch: openPortal(state, rng('portal')) };
    }
    case 'portal': return { label, patch: meta.portal && !meta.portal.closed ? portalDay(state) : development(state, rng('development')) };
    case 'development': return { label, patch: incoming(state, rng('incoming')) };
    default: return { label, patch: newSeason(state) };
  }
}
