/**
 * AI Spotlight — shared pre-fetch cache for AI-generated commentary.
 *
 * useAiSpotlightPrefetch (mounted in GameShell, so it runs on every in-game
 * page) calls fetchAiSpotlight() as soon as a sim lands on a spotlight-worthy
 * moment. By the time the user opens the dashboard the result is usually
 * cached; if it isn't, the dashboard waits for it instead of showing the
 * template and swapping text mid-read.
 *
 * Supports narrative-specific moments:
 *  - preseason: offseason recap (draft picks, FA signings, trades)
 *  - tradeDeadline: midseason assessment, trade suggestions
 *  - playoffsStart: end-of-regular-season playoffs preview
 *  - seasonOver: elimination or championship wrap-up
 *  - weekly: standard weekly analysis (default)
 */

import { computeTradeNeeds } from '@/lib/spotlight/tradeNeeds';
import { buildGmStorylines } from '@/lib/engine/gmStorylines';
import type { Team, Player, NewsItem, PlayoffMatchup, DraftSelection, SeasonSummary } from '@/types';

export type NarrativeMoment = 'preseason' | 'tradeDeadline' | 'playoffsStart' | 'seasonOver' | 'weekly';

export interface AiSpotlightTopic {
  headline: string;
  icon: string;
  exchanges: { speakerId: 'stats' | 'hottake' | 'fans' | 'player'; text: string; playerName?: string }[];
  teamIds: string[];
  playerIds: string[];
}

interface CacheEntry {
  key: string;
  topics: AiSpotlightTopic[] | null;
  loading: boolean;
  /** True from request start until the stream ends (topics may still be arriving). */
  streaming: boolean;
  error: boolean;
  promise: Promise<void> | null;
}

const cache: CacheEntry = {
  key: '',
  topics: null,
  loading: false,
  streaming: false,
  error: false,
  promise: null,
};

// Subscribers get notified when cache state changes
type Listener = () => void;
const listeners = new Set<Listener>();

function notify() {
  listeners.forEach(fn => fn());
}

export function subscribeAiSpotlight(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getAiSpotlightState() {
  return { key: cache.key, topics: cache.topics, loading: cache.loading, streaming: cache.streaming, error: cache.error };
}

export function buildCacheKey(teamId: string, season: number, week: number, wins: number, losses: number, phase: string) {
  return `${teamId}-s${season}-w${week}-${wins}-${losses}-${phase}`;
}

/** Detect narrative moment from game state */
export function detectNarrativeMoment(
  phase: string,
  week: number,
  tradeDeadlineWeek: number,
  playoffBracket: PlayoffMatchup[] | null,
  userTeamId: string,
  playoffSeeds?: { AC: string[]; NC: string[] } | null,
): NarrativeMoment {
  // 1. START OF SEASON: preseason phase or week 1 of regular season
  if (phase === 'preseason') return 'preseason';
  if (phase === 'regular' && week === 1) return 'preseason';

  // 2. TRADE DEADLINE: at or just past the deadline week
  if (phase === 'regular' && week >= tradeDeadlineWeek && week <= tradeDeadlineWeek + 1) {
    return 'tradeDeadline';
  }

  // 3. END OF REGULAR SEASON for non-playoff teams:
  //    If we're past week 18 in regular season, or entering playoffs and user team didn't make it
  if (phase === 'regular' && week >= 18) {
    // Check if user missed playoffs (seeds don't include them)
    if (playoffSeeds) {
      const allSeeds = [...(playoffSeeds.AC ?? []), ...(playoffSeeds.NC ?? [])];
      if (!allSeeds.includes(userTeamId)) return 'seasonOver';
    }
  }

  // 4. PLAYOFFS START: entered playoffs and user team is still active
  if (phase === 'playoffs' && playoffBracket) {
    const userLost = playoffBracket.some(m =>
      m.winnerId &&
      (m.homeTeamId === userTeamId || m.awayTeamId === userTeamId) &&
      m.winnerId !== userTeamId
    );
    const champGame = playoffBracket.find(m => m.round === 4 && m.winnerId);
    const userWonChamp = champGame?.winnerId === userTeamId;

    // 5. ELIMINATED or WON CHAMPIONSHIP
    if (userWonChamp) return 'seasonOver';
    if (userLost) return 'seasonOver';

    // Check if user team didn't make playoffs at all
    if (playoffSeeds) {
      const allSeeds = [...(playoffSeeds.AC ?? []), ...(playoffSeeds.NC ?? [])];
      if (!allSeeds.includes(userTeamId)) return 'seasonOver';
    }

    return 'playoffsStart';
  }
  if (phase === 'playoffs') return 'playoffsStart';

  // 6. OFFSEASON: entering re-signing/draft/FA
  if (phase === 'resigning' || phase === 'draft' || phase === 'freeAgency') {
    return 'seasonOver';
  }

  return 'weekly';
}

/**
 * Where the user's team stands in the playoff bracket. Shared by the dashboard
 * and the GameShell prefetcher so both build the same fetch options (and so the
 * same cache key — a mismatch would mean two LLM calls for one moment).
 *   nextOpponentId : who the user plays next (null when out / champion / not set yet)
 *   bracketReady   : false in the window where the user won round N but round
 *                    N+1 isn't populated yet — never fetch then (5/22 stale-opponent bug)
 */
export function userPlayoffState(phase: string, playoffBracket: PlayoffMatchup[] | null | undefined, teamId: string) {
  if (phase !== 'playoffs' || !playoffBracket) {
    return { nextOpponentId: null as string | null, eliminated: false, bracketReady: true, championshipDone: false };
  }
  const userGames = playoffBracket.filter(m =>
    m.winnerId && (m.homeTeamId === teamId || m.awayTeamId === teamId));
  const eliminated = userGames.some(m => m.winnerId && m.winnerId !== teamId);
  const championship = playoffBracket.find(m => m.id === 'championship');
  const championshipDone = !!championship?.winnerId;
  const nextGame = playoffBracket.find(m =>
    !m.winnerId &&
    m.homeTeamId && m.awayTeamId &&
    (m.homeTeamId === teamId || m.awayTeamId === teamId));
  const nextOpponentId = nextGame
    ? (nextGame.homeTeamId === teamId ? nextGame.awayTeamId! : nextGame.homeTeamId!)
    : null;
  const bracketReady = eliminated || championshipDone || nextOpponentId !== null;
  return { nextOpponentId, eliminated, bracketReady, championshipDone };
}

export interface FetchOptions {
  team: Team;
  roster: Player[];
  allTeams: Team[];
  allPlayers: Player[];
  season: number;
  week: number;
  phase: string;
  narrative: NarrativeMoment;
  newsItems?: NewsItem[];
  draftResults?: DraftSelection[];
  playoffBracket?: PlayoffMatchup[] | null;
  playoffSeeds?: { AC: string[]; NC: string[] } | null;
  champions?: { season: number; teamId: string }[];
  /** Season-end summaries (the GM storylines compare this season to them). */
  seasonHistory?: SeasonSummary[];
  tradeDeadlineWeek?: number;
  // Resolved next-round opponent for the user team, when the render site has
  // gated on a stable bracket transition. Belt-and-suspenders against the
  // 5/22 Marcus Cole / Tony Blaze stale-opponent bug — the AI was naming
  // the just-eliminated opponent because firstRoundOpponent was still in
  // the prompt and the bracket derivation here ran during a transition
  // window where the next matchup hadn't been committed yet. The render
  // site is the only place that knows the bracket is stable; require it to
  // tell us so explicitly.
  nextOpponentId?: string | null;
}

/**
 * Build the grounding payload Marcus & Tony see for a team. Shared by the
 * Spotlight episode generator and the Call-In chat so both speak from the
 * same facts.
 */
export function buildSpotlightTeamData(opts: FetchOptions): Record<string, unknown> {
  const { team, roster, allTeams, allPlayers, season, week, phase, narrative } = opts;
  const gp = team.record.wins + team.record.losses;
  let userPlayoffWins = 0;
  if (phase === 'playoffs' && opts.playoffBracket) {
    const userGames = opts.playoffBracket.filter(m => m.winnerId && (m.homeTeamId === team.id || m.awayTeamId === team.id));
    userPlayoffWins = userGames.filter(m => m.winnerId === team.id).length;
  }

  const activeRoster = roster.filter(p => !p.retired);
  const topPlayers = [...activeRoster].sort((a, b) => b.ratings.overall - a.ratings.overall).slice(0, 10);
  const injured = activeRoster.filter(p => p.injury).sort((a, b) => b.ratings.overall - a.ratings.overall).slice(0, 3);
  const youngStars = activeRoster.filter(p => p.age <= 25 && p.potential >= 75).sort((a, b) => b.potential - a.potential).slice(0, 3);

  const allTeamsPpg = allTeams.map(t => ({ id: t.id, ppg: t.record.pointsFor / Math.max(1, t.record.wins + t.record.losses) })).sort((a, b) => b.ppg - a.ppg);
  const allTeamsDefPpg = allTeams.map(t => ({ id: t.id, oppPpg: t.record.pointsAgainst / Math.max(1, t.record.wins + t.record.losses) })).sort((a, b) => a.oppPpg - b.oppPpg);
  const ppgRank = gp > 0 ? allTeamsPpg.findIndex(t => t.id === team.id) + 1 : 0;
  const defRank = gp > 0 ? allTeamsDefPpg.findIndex(t => t.id === team.id) + 1 : 0;

  // Build player data with clear acquisition context
  const mapPlayer = (p: Player) => {
    // Determine how THIS TEAM acquired the player (not how they entered the league)
    let howAcquired: string;
    const draftedByThisTeam = p.draftTeamId === team.id;
    if (p.acquiredVia === 'trade') {
      howAcquired = `traded for${p.acquiredSeason ? ` in ${p.acquiredSeason}` : ''}`;
    } else if (p.acquiredVia === 'free-agency') {
      howAcquired = `signed in free agency${p.acquiredSeason ? ` in ${p.acquiredSeason}` : ''}`;
    } else if (p.acquiredVia === 'draft' && draftedByThisTeam) {
      howAcquired = `drafted by this team${p.draftRound ? ` in round ${p.draftRound}` : ''}${p.draftYear ? ` (${p.draftYear})` : ''}`;
    } else if (p.acquiredVia === 'draft' && !draftedByThisTeam) {
      howAcquired = 'original roster';
    } else {
      howAcquired = 'original roster';
    }

    return {
      name: `${p.firstName} ${p.lastName}`,
      pos: p.position,
      ovr: p.ratings.overall,
      age: p.age,
      potential: p.potential,
      salary: p.contract.salary,
      yearsLeft: p.contract.yearsLeft,
      howAcquired,
      stats: {
        passYds: p.stats.passYards, passTDs: p.stats.passTDs,
        rushYds: p.stats.rushYards, rushTDs: p.stats.rushTDs,
        recYds: p.stats.receivingYards, recTDs: p.stats.receivingTDs,
        tackles: p.stats.tackles, sacks: p.stats.sacks, ints: p.stats.interceptions,
      },
    };
  };

  // Starting QB — use depth chart if available, fall back to highest OVR
  const qbDepthChart = team.depthChart?.QB ?? [];
  const allQBs = activeRoster.filter(p => p.position === 'QB').sort((a, b) => {
    const aIdx = qbDepthChart.indexOf(a.id);
    const bIdx = qbDepthChart.indexOf(b.id);
    if (aIdx >= 0 && bIdx >= 0) return aIdx - bIdx; // depth chart order
    if (aIdx >= 0) return -1;
    if (bIdx >= 0) return 1;
    return b.ratings.overall - a.ratings.overall;
  });
  const startingQB = allQBs[0] ?? null;
  const backupQB = allQBs[1] ?? null;

  const gamesPlayed = team.record.wins + team.record.losses;
  const winPct = gamesPlayed > 0 ? Math.round((team.record.wins / gamesPlayed) * 1000) / 10 : 0;
  const ppg = gamesPlayed > 0 ? Math.round(team.record.pointsFor / gamesPlayed * 10) / 10 : 0;
  const oppPpg = gamesPlayed > 0 ? Math.round(team.record.pointsAgainst / gamesPlayed * 10) / 10 : 0;
  const pointDiff = team.record.pointsFor - team.record.pointsAgainst;

  const teamData: Record<string, unknown> = {
    team: {
      name: team.name, city: team.city,
      wins: team.record.wins, losses: team.record.losses, ties: team.record.ties ?? 0,
      record: `${team.record.wins}-${team.record.losses}${team.record.ties ? `-${team.record.ties}` : ''}`,
      winPct: `${winPct}%`,
      conference: team.conference,
      streak: team.record.streak,
      pointsFor: team.record.pointsFor, pointsAgainst: team.record.pointsAgainst,
      pointDiff: pointDiff > 0 ? `+${pointDiff}` : `${pointDiff}`,
      ppg, oppPpg,
    },
    rankings: { ppgRank: `${ppgRank} of ${allTeams.length}`, defRank: `${defRank} of ${allTeams.length}` },
    season, week, phase,
    // Narrative trend data — helps AI reference how things have changed over the season
    ...(gamesPlayed >= 6 ? {
      trendNarrative: (() => {
        const trends: string[] = [];
        // Team win streak / skid
        if (team.record.streak >= 3) trends.push(`Currently on a ${team.record.streak}-game winning streak.`);
        else if (team.record.streak <= -3) trends.push(`Currently on a ${Math.abs(team.record.streak)}-game losing streak.`);

        // QB trend: compare INTs per game in early season vs recent
        if (startingQB && startingQB.stats.gamesPlayed >= 4) {
          const totalINTs = startingQB.stats.interceptions;
          const totalTDs = startingQB.stats.passTDs;
          const gp = startingQB.stats.gamesPlayed;
          const intRate = totalINTs / gp;
          const tdRate = totalTDs / gp;
          if (intRate >= 1.5) trends.push(`${startingQB.firstName} ${startingQB.lastName} is averaging ${intRate.toFixed(1)} INTs per game — a major concern.`);
          else if (intRate <= 0.5 && tdRate >= 2) trends.push(`${startingQB.firstName} ${startingQB.lastName} has been elite — ${tdRate.toFixed(1)} TDs per game with only ${intRate.toFixed(1)} INTs.`);

          // TD:INT ratio as narrative
          const ratio = totalINTs > 0 ? (totalTDs / totalINTs) : totalTDs;
          if (ratio < 1.0) trends.push(`QB TD-to-INT ratio is ${ratio.toFixed(1)} — he's turning the ball over more than he's scoring.`);
          else if (ratio >= 3.0) trends.push(`QB TD-to-INT ratio is an elite ${ratio.toFixed(1)}.`);
        }

        // Scoring trend
        if (gamesPlayed >= 8) {
          const ppgVal = team.record.pointsFor / gamesPlayed;
          if (ppgVal >= 28) trends.push(`Offense is averaging ${ppgVal.toFixed(1)} PPG — one of the most explosive in the league.`);
          else if (ppgVal <= 16) trends.push(`Offense struggling at just ${ppgVal.toFixed(1)} PPG.`);
        }

        return trends.length > 0 ? trends.join(' ') : null;
      })(),
    } : {}),
    capSpace: `$${Math.round((team.salaryCap - team.totalPayroll) * 10) / 10}M`,
    capPct: `${Math.round(team.totalPayroll / team.salaryCap * 100)}%`,
    startingQB: startingQB ? { ...mapPlayer(startingQB), depthChartPosition: 'starter (QB1)' } : null,
    backupQB: backupQB ? { ...mapPlayer(backupQB), depthChartPosition: 'backup (QB2)', ovrGap: startingQB ? startingQB.ratings.overall - backupQB.ratings.overall : 0, qbCompetition: backupQB && startingQB && Math.abs(startingQB.ratings.overall - backupQB.ratings.overall) <= 5 ? 'close — potential QB competition' : null } : null,
    topPlayers: topPlayers.map(mapPlayer),
    injured: injured.map(p => ({ name: `${p.firstName} ${p.lastName}`, pos: p.position, ovr: p.ratings.overall, injury: p.injury?.type, weeksLeft: p.injury?.weeksLeft })),
    youngStars: youngStars.map(p => ({ name: `${p.firstName} ${p.lastName}`, pos: p.position, ovr: p.ratings.overall, age: p.age, potential: p.potential })),
  };

  // The GM's moves and how they turned out (draft picks, signings, trades,
  // coaching hires, the cap), read from this save's history. Biggest first.
  const storylines = buildGmStorylines({
    team, roster: activeRoster, allTeams, allPlayers, season, phase, week,
    seasonHistory: opts.seasonHistory, champions: opts.champions,
    playoffBracket: opts.playoffBracket, playoffSeeds: opts.playoffSeeds, newsItems: opts.newsItems,
  });
  if (storylines.length) {
    teamData.gmStorylines = storylines.slice(0, 5).map(s => ({ kind: s.kind, headline: s.headline, facts: s.facts }));
  }

  // Add narrative-specific context
  if (narrative === 'preseason') {
    // The offseason's moves are read off the ROSTER, not off store state that
    // the season rollover has already cleared: startNewSeason() resets
    // draftResults to [] and replaces newsItems with fresh preseason news, and
    // FA signings / trades made in the offseason are stamped with the season
    // that just ENDED (acquiredSeason = season - 1) while the draft class is
    // stamped with the new one. The old `acquiredSeason === season` filter +
    // empty draftResults had the preseason show telling a GM who made a dozen
    // moves and seven picks that he'd done nothing (Tyler 10/29, Vikings).
    const thisOffseason = (p: Player) => p.acquiredSeason != null && p.acquiredSeason >= season - 1;

    // Offseason transactions for the user's team (news, when it survived)
    const offseasonNews = (opts.newsItems ?? [])
      .filter(n => n.isUserTeam && (n.type === 'trade' || n.type === 'signing' || n.type === 'release'))
      .map(n => ({ type: n.type, headline: n.headline, week: n.week }));

    // Draft picks this season: draftResults when present, else the rookies on
    // the roster from this draft class (draftYear === the new season).
    const fromResults = (opts.draftResults ?? [])
      .filter(dr => dr.teamId === team.id)
      .map(dr => {
        const p = allPlayers.find(pl => pl.id === dr.playerId);
        return p ? { name: `${p.firstName} ${p.lastName}`, pos: p.position, ovr: p.ratings.overall, potential: p.potential, round: dr.round, pick: dr.overallPick } : null;
      })
      .filter(Boolean);
    // (The draft stamps draftYear/draftPick/acquiredVia but not draftTeamId or
    // draftRound — a rookie from this class still on the roster was drafted
    // here, and the round comes from the overall pick.)
    const teamsInLeague = Math.max(1, allTeams.length);
    const fromRoster = activeRoster
      .filter(p => p.acquiredVia === 'draft' && p.draftYear === season && (p.draftTeamId == null || p.draftTeamId === team.id))
      .sort((a, b) => (a.draftPick ?? 999) - (b.draftPick ?? 999))
      .map(p => ({ name: `${p.firstName} ${p.lastName}`, pos: p.position, ovr: p.ratings.overall, potential: p.potential,
        round: p.draftRound ?? (p.draftPick ? Math.ceil(p.draftPick / teamsInLeague) : undefined), pick: p.draftPick ?? undefined }));
    teamData.draftPicks = fromResults.length ? fromResults : fromRoster;

    // Free agents signed and players traded for this offseason
    const recentSignings = activeRoster.filter(p => p.acquiredVia === 'free-agency' && thisOffseason(p)).map(mapPlayer);
    const recentTrades = activeRoster.filter(p => p.acquiredVia === 'trade' && thisOffseason(p)).map(mapPlayer);
    teamData.freeAgencySignings = recentSignings;
    teamData.tradeAcquisitions = recentTrades;

    // offseasonMoves: the news when there is any, otherwise a summary built
    // from the roster so the writer never sees an empty list it reads as
    // "no moves".
    teamData.offseasonMoves = offseasonNews.length ? offseasonNews : [
      ...recentSignings.map(p => ({ type: 'signing', headline: `Signed ${p.pos} ${p.name} (${p.ovr} OVR) in free agency` })),
      ...recentTrades.map(p => ({ type: 'trade', headline: `Acquired ${p.pos} ${p.name} (${p.ovr} OVR) by trade` })),
      ...(teamData.draftPicks as { name: string; pos: string; round?: number }[]).map(d => ({ type: 'draft', headline: `Drafted ${d.pos} ${d.name}${d.round ? ` in round ${d.round}` : ''}` })),
    ];
    teamData.offseasonMoveCount = { signings: recentSignings.length, trades: recentTrades.length, draftPicks: (teamData.draftPicks as unknown[]).length };
  }

  if (narrative === 'tradeDeadline') {
    teamData.tradeDeadlineWeek = opts.tradeDeadlineWeek ?? 12;
    // Trades made this season
    const seasonTrades = (opts.newsItems ?? [])
      .filter(n => n.isUserTeam && n.type === 'trade' && n.season === season)
      .map(n => n.headline);
    teamData.tradesThisSeason = seasonTrades;

    // Roster needs: where each starting group ranks in the league, and real
    // players on non-contenders who'd be an upgrade at the biggest holes.
    teamData.tradeNeeds = computeTradeNeeds(team, allTeams, allPlayers);
  }

  if (narrative === 'playoffsStart') {
    // Conference standings
    const confTeams = allTeams.filter(t => t.conference === team.conference);
    const confSorted = [...confTeams].sort((a, b) => {
      const wa = a.record.wins / Math.max(1, a.record.wins + a.record.losses);
      const wb = b.record.wins / Math.max(1, b.record.wins + b.record.losses);
      return wb - wa;
    });
    teamData.conferenceStandings = confSorted.slice(0, 7).map((t, i) => ({
      seed: i + 1, name: `${t.city} ${t.name}`, record: `${t.record.wins}-${t.record.losses}`, isUser: t.id === team.id,
    }));

    if (opts.playoffSeeds) {
      const conf = team.conference as 'AC' | 'NC';
      const userSeed = (opts.playoffSeeds[conf]?.indexOf(team.id) ?? -1) + 1;
      const madePlayoffs = userSeed > 0 && userSeed <= 7;
      teamData.madePlayoffs = madePlayoffs;
      teamData.userSeed = madePlayoffs ? userSeed : null;

      // First round opponent — ONLY surface in the pre-Wild-Card preview.
      // After the user wins round 1, this entry would still resolve to the
      // (now-defeated) wild-card opponent and the AI would confidently name
      // it as the next showdown. 5/22 stale-opponent bug — gate on
      // userPlayoffWins === 0 so the field disappears the moment the user
      // advances.
      if (userSeed > 0 && userSeed <= 7 && opts.playoffBracket && userPlayoffWins === 0) {
        const firstGame = opts.playoffBracket.find(m =>
          m.round === 1 && (m.homeTeamId === team.id || m.awayTeamId === team.id));
        if (firstGame) {
          const oppId = firstGame.homeTeamId === team.id ? firstGame.awayTeamId : firstGame.homeTeamId;
          const opp = allTeams.find(t => t.id === oppId);
          if (opp) {
            const oppRoster = allPlayers.filter(p => p.teamId === opp.id && !p.retired);
            const oppStar = [...oppRoster].sort((a, b) => b.ratings.overall - a.ratings.overall)[0];
            teamData.firstRoundOpponent = {
              name: `${opp.city} ${opp.name}`, record: `${opp.record.wins}-${opp.record.losses}`,
              star: oppStar ? `${oppStar.firstName} ${oppStar.lastName} (${oppStar.position}, ${oppStar.ratings.overall} OVR)` : null,
            };
          }
        }
      }
    }

    // Playoff stage tag — keeps the spotlight content aligned with where the
    // user actually is in the bracket. Without this the AI re-uses the
    // pre-playoffs preview after every win.
    if (opts.playoffBracket) {
      const ROUND_LABELS = ['', 'Wild Card', 'Divisional', 'Conference Championship', 'Championship'];
      const currentRoundIndex = userPlayoffWins + 1;
      const stageLabel = ROUND_LABELS[Math.min(currentRoundIndex, 4)] ?? 'Playoffs';
      teamData.playoffStage = {
        roundJustWon: ROUND_LABELS[userPlayoffWins] || null,
        nextRound: stageLabel,
        winsSoFar: userPlayoffWins,
      };

      // The actual game they just won — opponent + score. Without it the model
      // only knew "Wild Card" and invented the opponent (named the Raiders
      // after a win over the Bills).
      const lastWin = opts.playoffBracket
        .filter(m => m.winnerId === team.id && m.homeScore != null && m.awayScore != null)
        .sort((a, b) => b.round - a.round)[0];
      if (lastWin) {
        const isHome = lastWin.homeTeamId === team.id;
        const opp = allTeams.find(t => t.id === (isHome ? lastWin.awayTeamId : lastWin.homeTeamId));
        const us = isHome ? lastWin.homeScore! : lastWin.awayScore!;
        const them = isHome ? lastWin.awayScore! : lastWin.homeScore!;
        if (opp) {
          teamData.lastPlayoffWin = {
            round: ROUND_LABELS[lastWin.round] ?? `Round ${lastWin.round}`,
            opponent: `${opp.city} ${opp.name}`,
            score: `${team.city} ${us}, ${opp.city} ${them}`,
          };
        }
      }

      // Surface the upcoming opponent so the AI talks about THIS matchup,
      // not the wild-card opener anymore. Prefer the explicit nextOpponentId
      // when the render site supplied it — that's the authoritative answer
      // from a gated bracket-stable state. Fall back to bracket derivation
      // only when nextOpponentId is undefined (e.g., callers that haven't
      // been migrated). 5/22 stale-opponent fix.
      let nextOppId: string | null = null;
      let nextOppRoundIdx = 0;
      if (typeof opts.nextOpponentId === 'string' && opts.nextOpponentId) {
        nextOppId = opts.nextOpponentId;
        const nextGame = opts.playoffBracket.find(m =>
          !m.winnerId &&
          ((m.homeTeamId === team.id && m.awayTeamId === nextOppId) ||
            (m.awayTeamId === team.id && m.homeTeamId === nextOppId)));
        nextOppRoundIdx = nextGame?.round ?? Math.min(userPlayoffWins + 1, 4);
      } else if (opts.nextOpponentId === null) {
        // Render site explicitly told us there's no next matchup (eliminated
        // or championship done) — skip nextPlayoffOpponent entirely.
        nextOppId = null;
      } else {
        const nextGame = opts.playoffBracket.find(m =>
          !m.winnerId && (m.homeTeamId === team.id || m.awayTeamId === team.id));
        if (nextGame) {
          nextOppId = nextGame.homeTeamId === team.id ? nextGame.awayTeamId : nextGame.homeTeamId;
          nextOppRoundIdx = nextGame.round;
        }
      }
      if (nextOppId) {
        const opp = allTeams.find(t => t.id === nextOppId);
        if (opp) {
          const oppRoster = allPlayers.filter(p => p.teamId === opp.id && !p.retired);
          const oppStar = [...oppRoster].sort((a, b) => b.ratings.overall - a.ratings.overall)[0];
          teamData.nextPlayoffOpponent = {
            round: ROUND_LABELS[nextOppRoundIdx] ?? `Round ${nextOppRoundIdx}`,
            name: `${opp.city} ${opp.name}`,
            record: `${opp.record.wins}-${opp.record.losses}`,
            star: oppStar ? `${oppStar.firstName} ${oppStar.lastName} (${oppStar.position}, ${oppStar.ratings.overall} OVR)` : null,
          };
        }
      }
    }
  }

  if (narrative === 'seasonOver') {
    // Determine result
    const bracket = opts.playoffBracket ?? [];
    const championship = bracket.find(m => m.id === 'championship');
    const wonChampionship = championship?.winnerId === team.id;
    const madeChampionship = championship && (championship.homeTeamId === team.id || championship.awayTeamId === team.id);

    // User's playoff record
    const userGames = bracket.filter(m => m.winnerId && (m.homeTeamId === team.id || m.awayTeamId === team.id));
    const userWins = userGames.filter(m => m.winnerId === team.id).length;
    const userLosses = userGames.filter(m => m.winnerId && m.winnerId !== team.id).length;

    // Find who eliminated them
    const eliminationGame = userGames.find(m => m.winnerId !== team.id);
    const eliminatedById = eliminationGame?.winnerId;
    const eliminatedBy = eliminatedById ? allTeams.find(t => t.id === eliminatedById) : null;

    const roundNames = ['', 'Wild Card', 'Divisional', 'Conference Championship', 'Championship'];
    const eliminationRound = eliminationGame ? roundNames[eliminationGame.round] ?? 'Playoffs' : null;

    // Dynasty check
    const champCount = (opts.champions ?? []).filter(c => c.teamId === team.id).length;

    // Key acquisitions that contributed this season
    const keyAcquisitions = activeRoster
      .filter(p => p.acquiredVia && p.acquiredVia !== 'initial' && p.ratings.overall >= 70)
      .sort((a, b) => b.ratings.overall - a.ratings.overall)
      .slice(0, 5)
      .map(mapPlayer);

    teamData.seasonResult = {
      wonChampionship, madeChampionship: !!madeChampionship,
      playoffRecord: `${userWins}-${userLosses}`,
      eliminatedBy: eliminatedBy ? `${eliminatedBy.city} ${eliminatedBy.name}` : null,
      eliminationRound,
      championshipCount: champCount,
    };
    teamData.keyAcquisitions = keyAcquisitions;

    // Season trades
    const seasonTrades = (opts.newsItems ?? [])
      .filter(n => n.isUserTeam && n.type === 'trade' && n.season === season)
      .map(n => n.headline);
    teamData.tradesThisSeason = seasonTrades;
  }
  return teamData;
}

/** The cache key fetchAiSpotlight uses for these options (exported so the dashboard can tell a current result from a stale one). */
export function aiSpotlightCacheKey(opts: Pick<FetchOptions, 'team' | 'season' | 'week' | 'phase' | 'narrative' | 'playoffBracket' | 'nextOpponentId'>): string {
  const { team, season, week, phase, narrative } = opts;
  // During playoffs, both `narrative` (playoffsStart) and `week` (frozen at
  // 18) are static across rounds, so without a round-aware suffix the cache
  // would serve the wild-card preview after a divisional win. Tag the key
  // with the user's completed playoff games so each round refetches.
  // Also tag with the resolved next-opponent id (when supplied) so a stale
  // prior-round cache entry can't re-render with the wrong team even if the
  // win count happens to match — 5/22 stale-opponent guard.
  let cacheNarrative: string = narrative;
  if (phase === 'playoffs' && opts.playoffBracket) {
    const userGames = opts.playoffBracket.filter(m => m.winnerId && (m.homeTeamId === team.id || m.awayTeamId === team.id));
    const userPlayoffWins = userGames.filter(m => m.winnerId === team.id).length;
    const userPlayoffLosses = userGames.filter(m => m.winnerId && m.winnerId !== team.id).length;
    const oppKey = opts.nextOpponentId ? `-no${opts.nextOpponentId}` : '';
    cacheNarrative = `${narrative}-pw${userPlayoffWins}-pl${userPlayoffLosses}${oppKey}`;
  }
  return buildCacheKey(team.id, season, week, team.record.wins, team.record.losses, `${phase}-${cacheNarrative}`);
}

export function fetchAiSpotlight(opts: FetchOptions): Promise<void> {
  const { team, roster, narrative } = opts;

  const gp = team.record.wins + team.record.losses;
  // Allow preseason (gp=0) and seasonOver
  if (gp === 0 && narrative !== 'preseason' && narrative !== 'seasonOver') return Promise.resolve();

  const key = aiSpotlightCacheKey(opts);
  if (key === cache.key && (cache.topics || cache.loading)) return cache.promise ?? Promise.resolve();

  cache.key = key;
  cache.topics = null;
  cache.loading = true;
  cache.streaming = true;
  cache.error = false;
  notify();

  const teamData = buildSpotlightTeamData(opts);

  // Build a pool of fallback player names from the user roster.
  // The AI sometimes forgets to set playerName on player exchanges — we
  // backfill with a real player from the team so the UI never shows "Player".
  const rosterPool = roster
    .filter(p => !p.retired && p.ratings.overall >= 65)
    .map(p => `${p.firstName} ${p.lastName}`);
  let fallbackIdx = 0;
  function pickFallbackName(): string {
    if (rosterPool.length === 0) return 'Team Captain';
    const name = rosterPool[fallbackIdx % rosterPool.length];
    fallbackIdx++;
    return name;
  }

  type RawTopic = {
    headline: string;
    icon: string;
    exchanges: { speakerId: 'stats' | 'hottake' | 'fans' | 'player'; text: string; playerName?: string }[];
  };

  // Player-voice signals. The AI occasionally returns a hashtag-laden,
  // emoji-heavy social post tagged as Marcus/Tony — Tyler caught one
  // attributed to Marcus saying "Gonna rise and grind this offseason!
  // #RedBirds #NextLevel". Hashtags + hype emojis are PLAYER signals,
  // not commentator voice. Reroute mis-tagged exchanges before render
  // so the misclassification can't slip through even if the prompt drifts.
  const HASHTAG_RE = /#[A-Za-z][A-Za-z0-9]+/;
  const HYPE_EMOJI_RE = /[💯🔥💪🙏👀😤😈🦅🐻🦁🦌🐯🐅⚡️]/u;
  function looksLikePlayerVoice(text: string): boolean {
    return HASHTAG_RE.test(text) || HYPE_EMOJI_RE.test(text);
  }

  function adaptTopic(t: RawTopic): AiSpotlightTopic {
    return {
      headline: t.headline,
      icon: t.icon,
      exchanges: t.exchanges.map(e => {
        // Reroute commentator exchanges that read like player social posts.
        if ((e.speakerId === 'stats' || e.speakerId === 'hottake') && looksLikePlayerVoice(e.text)) {
          return {
            ...e,
            speakerId: 'player' as const,
            playerName: e.playerName && e.playerName.trim() !== '' && e.playerName !== 'Player'
              ? e.playerName
              : pickFallbackName(),
          };
        }
        if (e.speakerId === 'player' && (!e.playerName || e.playerName === 'Player' || e.playerName.trim() === '')) {
          return { ...e, playerName: pickFallbackName() };
        }
        return { ...e, playerName: e.playerName };
      }),
      teamIds: [team.id],
      playerIds: [] as string[],
    };
  }

  // Streaming pipeline. Topics arrive one at a time via NDJSON; each one is
  // pushed into cache.topics and broadcast to subscribers immediately. The
  // promise we return resolves on the FIRST topic so SpotlightPopup's gate
  // flips early — perceived load drops from "wait for full output" to
  // "wait for one topic".
  const accumulated: AiSpotlightTopic[] = [];
  let firstSignal: (() => void) | null = null;
  const firstSignalPromise = new Promise<void>((resolve) => {
    firstSignal = resolve;
  });
  const triggerFirstSignal = () => {
    if (firstSignal) {
      firstSignal();
      firstSignal = null;
    }
  };

  const streamPromise = (async () => {
    try {
      const res = await fetch('/api/spotlight?stream=1', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ teamData, narrative }),
      });
      if (!res.ok || !res.body) {
        throw new Error('API error');
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      let sawError = false;

      // Read the response as NDJSON. Each line is a {type, ...} event. We
      // bail out if the cache key changed mid-stream — a newer fetch has
      // taken over and any further updates would clobber it.
      let streamDone = false;
      while (!streamDone) {
        const { value, done } = await reader.read();
        if (done) {
          streamDone = true;
          break;
        }
        buf += decoder.decode(value, { stream: true });

        let nl = buf.indexOf('\n');
        while (nl !== -1) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          nl = buf.indexOf('\n');
          if (!line) continue;

          if (cache.key !== key) {
            try { await reader.cancel(); } catch { /* ignore */ }
            return;
          }

          let evt: { type?: string; data?: unknown; message?: string };
          try {
            evt = JSON.parse(line);
          } catch {
            continue;
          }

          if (evt.type === 'topic' && evt.data) {
            const adapted = adaptTopic(evt.data as RawTopic);
            accumulated.push(adapted);
            cache.topics = [...accumulated];
            cache.loading = accumulated.length === 0; // false now
            notify();
            triggerFirstSignal();
          } else if (evt.type === 'error') {
            sawError = true;
            // Surface server-side failures to the browser console so they're
            // diagnosable without Vercel log access.
            console.warn(
              '[AI Spotlight] stream error:',
              (evt as { message?: string }).message,
              (evt as { details?: unknown }).details,
            );
          }
          // 'done' is implicit at stream end; nothing to do here.
        }
      }

      if (cache.key !== key) return;
      cache.streaming = false;

      if (accumulated.length === 0) {
        cache.loading = false;
        cache.error = true;
        cache.key = '';
        notify();
      } else {
        cache.loading = false;
        cache.error = sawError;
        notify();
      }
    } catch {
      if (cache.key !== key) return;
      cache.loading = false;
      cache.streaming = false;
      cache.error = true;
      cache.key = '';
      notify();
    } finally {
      // Belt-and-suspenders: if no topic ever arrived, still flip the popup
      // gate so it doesn't hang. Home page templates will fill in the gap.
      triggerFirstSignal();
    }
  })();

  // Settle on first topic or full completion — whichever lands first.
  // Subscribers continue to get notified for later topics via notify().
  cache.promise = Promise.race([firstSignalPromise, streamPromise]);
  return cache.promise;
}
