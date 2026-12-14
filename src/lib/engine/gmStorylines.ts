/**
 * GM storylines for Team Spotlight — the moves behind the record.
 *
 * The show used to talk about this week's numbers. The game is about being
 * the GM, so Marcus and Tony should talk about the GM's moves and how they
 * turned out, all read from this save's own data (never real-world history):
 *
 *  - the franchise arc: this season against the ones before it (last year's
 *    finish, playoff droughts, the deepest run of the GM's tenure);
 *  - the draft: a recent high pick (the QB above all) and how the team has
 *    done since he arrived — "missed the playoffs his rookie year, Super
 *    Bowl in year two";
 *  - free agency: the big signings, and whether they paid off (healthy but
 *    not producing, hurt, a bargain);
 *  - trades made this season or this past offseason;
 *  - coaching hires in their first season;
 *  - the cap: who is up for a new deal, what next season's books look like,
 *    and whether they can afford to keep everyone.
 *
 * Each storyline carries plain `facts` (the AI Spotlight writes from them)
 * and two template lines (the Spotlight's no-AI version).
 */
import type { Player, Team, PlayoffMatchup, SeasonSummary, NewsItem } from '@/types';
import { estimateSalary, capInflationFactor } from './salary';
import { teamArcs, type ArcKind } from './playerArcs';

export type StorylineKind = 'franchise' | 'draft' | 'freeAgency' | 'trade' | 'coaching' | 'cap' | 'player';

export interface GmStoryline {
  kind: StorylineKind;
  headline: string;
  icon: string;
  /** Plain facts, true for this save. */
  facts: string[];
  /** Template version: Marcus lays it out, Tony reacts. */
  marcus: string;
  tony: string;
  playerIds: string[];
  /** How much of a story it is (higher leads). */
  weight: number;
}

export interface GmStorylineInput {
  team: Team;
  roster: Player[];
  allTeams: Team[];
  season: number;
  phase: string;
  week?: number;
  seasonHistory?: SeasonSummary[];
  champions?: { season: number; teamId: string }[];
  playoffBracket?: PlayoffMatchup[] | null;
  playoffSeeds?: { AC: string[]; NC: string[] } | null;
  newsItems?: Pick<NewsItem, 'type' | 'season' | 'headline' | 'isUserTeam' | 'teamId'>[];
  /** The whole league, for player arcs (position ranks and the rookie races need everyone). Without it there are no player storylines. */
  allPlayers?: Player[];
}

type Result = SeasonSummary['userPlayoffResult'];
const RESULT_RANK: Record<Result, number> = { missed: 0, wildcard: 1, divisional: 2, conference: 3, runnerup: 4, champion: 5 };
const RESULT_TEXT: Record<Result, string> = {
  missed: 'missed the playoffs',
  wildcard: 'lost in the Wild Card round',
  divisional: 'lost in the Divisional round',
  conference: 'lost in the Conference Championship',
  runnerup: 'lost in the Championship game',
  champion: 'won the Championship',
};
/** "reached …" wording for a playoff round (by RESULT_RANK). */
const REACHED_TEXT = ['', 'the playoffs', 'the Divisional round', 'the Conference Championship', 'the Championship game', 'a title'];

const OFFSEASON = new Set(['resigning', 'draft', 'freeAgency']);
const name = (p: Player) => `${p.firstName} ${p.lastName}`;
const money = (m: number) => `$${(Math.round(m * 10) / 10).toFixed(1).replace(/\.0$/, '')}M`;
const ordinal = (n: number) => {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
};
const YEAR_WORDS = ['', 'rookie', 'second', 'third', 'fourth', 'fifth'];

/** The season's stat line in words, by position ("3,412 passing yards, 24 TDs, 9 INTs"). */
export function seasonLine(p: Player, s = p.stats): string | null {
  if (!s || !s.gamesPlayed) return null;
  const n = (v: number) => v.toLocaleString('en-US');
  const td = (v: number) => `${v} TD${v === 1 ? '' : 's'}`;
  const int = (v: number) => `${v} INT${v === 1 ? '' : 's'}`;
  switch (p.position) {
    case 'QB': return `${n(s.passYards)} passing yards, ${td(s.passTDs)}, ${int(s.interceptions)}`;
    case 'RB': return `${n(s.rushYards)} rushing yards, ${td(s.rushTDs)}`;
    case 'WR': case 'TE': return `${s.receptions} catches, ${n(s.receivingYards)} yards, ${td(s.receivingTDs)}`;
    case 'DL': case 'LB': return `${s.tackles} tackles, ${s.sacks} sacks`;
    case 'CB': case 'S': return `${s.tackles} tackles, ${int(s.defensiveINTs ?? 0)}, ${s.passDeflections ?? 0} pass breakups`;
    case 'OL': return `${s.sacksAllowed ?? 0} sacks allowed`;
    case 'K': return `${s.fieldGoalsMade}/${s.fieldGoalAttempts} on field goals`;
    default: return `${s.gamesPlayed} games`;
  }
}

/** Starter at his position (top of the depth chart; top two at WR/CB, top five on the line). */
function isStarter(team: Team, p: Player): boolean {
  const chart = team.depthChart?.[p.position] ?? [];
  const slots = p.position === 'OL' ? 5 : p.position === 'WR' || p.position === 'CB' || p.position === 'DL' ? 3 : p.position === 'LB' || p.position === 'S' ? 2 : 1;
  const idx = chart.indexOf(p.id);
  return idx >= 0 && idx < slots;
}

/** Where the team is in this season's playoffs: the deepest round it has
 *  reached (RESULT_RANK scale), whether it's out, and whether it's done. */
function currentPlayoffs(input: GmStorylineInput): { rank: number; final: Result | null; live: boolean } | null {
  const { team, playoffBracket, playoffSeeds } = input;
  if (!playoffBracket?.length) return null;
  const mine = playoffBracket.filter(m => m.homeTeamId === team.id || m.awayTeamId === team.id);
  if (!mine.length) {
    const seeded = playoffSeeds && [...(playoffSeeds.AC ?? []), ...(playoffSeeds.NC ?? [])].includes(team.id);
    return seeded ? null : { rank: 0, final: 'missed', live: false };
  }
  const deepest = Math.max(...mine.map(m => m.round));
  // Round 1 = wild card (1), 2 = divisional (2), 3 = conference (3), 4 = championship (4).
  let rank = Math.min(4, deepest);
  const lost = mine.find(m => m.winnerId && m.winnerId !== team.id);
  const champ = mine.find(m => m.round === 4 && m.winnerId === team.id);
  if (champ) return { rank: 5, final: 'champion', live: false };
  if (lost) {
    const final: Result = (['wildcard', 'wildcard', 'divisional', 'conference', 'runnerup'] as Result[])[lost.round] ?? 'wildcard';
    return { rank: RESULT_RANK[final], final, live: false };
  }
  // A bye: seeded into round 2 without a round-1 game.
  if (rank < 1) rank = 1;
  return { rank, final: null, live: true };
}

/** Seasons before this one, run by this GM with this team (oldest first). */
function priorSeasons(input: GmStorylineInput): SeasonSummary[] {
  const { team, season } = input;
  // seasonHistory's season-end row for the current season is written when
  // the offseason starts; "prior" always means before the season being
  // talked about.
  return (input.seasonHistory ?? [])
    .filter(s => s.season < season && (s.userTeamId ? s.userTeamId === team.id : true))
    .sort((a, b) => a.season - b.season);
}

function franchiseArc(input: GmStorylineInput): GmStoryline | null {
  const { team, season } = input;
  const prior = priorSeasons(input);
  if (!prior.length) return null;
  const now = currentPlayoffs(input);
  const gp = team.record.wins + team.record.losses + (team.record.ties ?? 0);
  const last = prior[prior.length - 1];
  const facts: string[] = [];
  let weight = 1;
  const rec = `${team.record.wins}-${team.record.losses}${team.record.ties ? `-${team.record.ties}` : ''}`;
  const lastRec = `${last.userRecord.wins}-${last.userRecord.losses}`;
  if (last.season === season - 1) facts.push(`Last season (${last.season}) they went ${lastRec} and ${RESULT_TEXT[last.userPlayoffResult]}.`);
  facts.push(`This GM has run the team for ${prior.length} completed season${prior.length === 1 ? '' : 's'} before this one.`);

  // Turnaround (or collapse) in the win column, once the season has a body of games.
  if (gp >= 8 && last.season === season - 1) {
    const delta = team.record.wins - last.userRecord.wins;
    if (Math.abs(delta) >= 3) {
      facts.push(delta > 0
        ? `They are ${rec} now: ${delta} more wins than last season's ${lastRec}.`
        : `They are ${rec} now, after going ${lastRec} last season.`);
      weight += Math.abs(delta) >= 5 ? 2 : 1;
    }
  }

  let headline = `${season} vs. Last Year`;
  let tonyAngle = '';
  if (now && now.rank >= 1) {
    const before = prior.filter(s => RESULT_RANK[s.userPlayoffResult] >= now.rank);
    const reached = REACHED_TEXT[now.rank];
    if (!before.length && now.rank >= 2) {
      facts.push(`This is the first time in this GM's ${prior.length + 1} seasons the team has reached ${reached}.`);
      headline = now.rank >= 5 ? 'First Title of the Era' : `Deepest Run Yet`;
      weight += now.rank + 1;
      tonyAngle = `First time this GM has had them in ${reached}. That's the whole job.`;
    } else if (before.length) {
      const lastTime = before[before.length - 1].season;
      if (season - lastTime >= 3) {
        facts.push(`The last time they reached ${reached} was ${lastTime}.`);
        weight += 2;
      } else {
        facts.push(`They also reached ${reached} in ${before.map(s => s.season).join(', ')}.`);
      }
    }
    // Ended a drought.
    let drought = 0;
    for (let i = prior.length - 1; i >= 0 && prior[i].userPlayoffResult === 'missed'; i--) drought++;
    if (drought >= 2) {
      facts.push(`Before this season they had missed the playoffs ${drought} straight years.`);
      weight += 2;
      if (!tonyAngle) tonyAngle = `${drought} straight years out of the playoffs, and now look at them.`;
    } else if (drought === 1 && !tonyAngle) {
      tonyAngle = `They weren't even in the tournament last year.`;
      weight += 1;
    }
  } else if (now && now.final === 'missed') {
    let drought = 1;
    for (let i = prior.length - 1; i >= 0 && prior[i].userPlayoffResult === 'missed'; i--) drought++;
    if (drought >= 2) {
      facts.push(`That makes ${drought} straight seasons without a playoff trip under this GM.`);
      headline = 'The Playoff Drought';
      weight += drought;
      tonyAngle = `${drought} years and no playoffs. At some point that lands on the front office.`;
    } else if (RESULT_RANK[last.userPlayoffResult] >= 1) {
      facts.push(`They were a playoff team last season and missed this year.`);
      headline = 'Missed the Cut';
      weight += 2;
      tonyAngle = `Playoff team last year, home in January this year. That's a step back.`;
    }
  }
  const titles = (input.champions ?? []).filter(c => c.teamId === team.id && c.season < season).map(c => c.season);
  if (titles.length) facts.push(`They won the title in ${titles.join(', ')} under this GM.`);
  if (facts.length < 2) return null;

  const marcus = facts.slice(0, 2).join(' ');
  const tony = tonyAngle || (team.record.wins >= last.userRecord.wins
    ? `Whatever they changed from last year, it's working.`
    : `Same front office, worse team. Somebody has to explain that.`);
  return { kind: 'franchise', headline, icon: '📈', facts, marcus, tony, playerIds: [], weight };
}

/** Recent high picks still on the roster (the QB first), and how they've done. */
function draftArc(input: GmStorylineInput): GmStoryline[] {
  const { team, roster, season, allTeams } = input;
  const offseason = OFFSEASON.has(input.phase);
  const prior = priorSeasons(input);
  const teams = Math.max(1, allTeams.length);
  const picks = roster
    .filter(p => !p.retired && p.acquiredVia === 'draft' && p.draftYear != null && p.draftPick != null
      && (p.draftTeamId == null || p.draftTeamId === team.id))
    .filter(p => {
      const yearIn = season - (p.draftYear as number) + 1;
      return yearIn >= 1 && yearIn <= 3 && (p.draftPick as number) <= teams * 1.5;
    })
    .sort((a, b) => Number(b.position === 'QB' && isStarter(team, b)) - Number(a.position === 'QB' && isStarter(team, a))
      || (a.draftPick as number) - (b.draftPick as number))
    .slice(0, 2);

  return picks.flatMap(p => {
    const draftYear = p.draftYear as number;
    const yearIn = season - draftYear + 1;
    // Before a down is played, a rookie has no "year one" yet.
    if (yearIn === 1 && !offseason && p.stats.gamesPlayed === 0 && input.phase !== 'preseason') return [];
    const pick = p.draftPick as number;
    const round = p.draftRound ?? Math.ceil(pick / teams);
    const starter = isStarter(team, p);
    const facts: string[] = [];
    const yearWord = YEAR_WORDS[yearIn] ?? `${ordinal(yearIn)}`;
    facts.push(`${p.position} ${name(p)} is in his ${yearWord === 'rookie' ? 'rookie season' : `${yearWord} season`}; this GM drafted him ${ordinal(pick)} overall (round ${round}) in ${draftYear}.`);
    facts.push(`He is ${starter ? 'the starter' : 'not the starter'} at ${p.position}, ${p.ratings.overall} OVR now with ${p.potential} potential.`);
    const firstOvr = p.ratingHistory?.find(r => r.season <= draftYear)?.overall ?? p.ratingHistory?.[0]?.overall;
    if (firstOvr != null && p.ratings.overall - firstOvr >= 4) facts.push(`He has gone from ${firstOvr} OVR to ${p.ratings.overall} since the draft.`);
    const line = seasonLine(p);
    if (line && !offseason) facts.push(`This season: ${line} in ${p.stats.gamesPlayed} games.`);
    const rookieLog = p.seasonLog?.find(l => l.season === draftYear);
    if (yearIn >= 2 && rookieLog) {
      const rl = seasonLine(p, rookieLog.stats);
      if (rl) facts.push(`As a rookie in ${draftYear}: ${rl}.`);
    }
    // The team around him: his rookie year vs. now.
    const rookieTeam = prior.find(s => s.season === draftYear);
    const now = currentPlayoffs(input);
    let weight = (pick <= 10 ? 3 : pick <= teams ? 2 : 1) + (p.position === 'QB' && starter ? 3 : 0);
    let tony = '';
    if (rookieTeam && yearIn >= 2) {
      facts.push(`In his rookie year the team went ${rookieTeam.userRecord.wins}-${rookieTeam.userRecord.losses} and ${RESULT_TEXT[rookieTeam.userPlayoffResult]}.`);
      if (now && now.rank > RESULT_RANK[rookieTeam.userPlayoffResult] && now.rank >= 2 && starter) {
        facts.push(`Now, in year ${yearIn}, he has them in ${REACHED_TEXT[now.rank]}.`);
        weight += now.rank + 2;
        tony = `Year ${yearIn} and he's got them in ${REACHED_TEXT[now.rank]}. That pick is already a home run.`;
      }
    }
    if (!tony) {
      tony = starter
        ? (p.ratings.overall >= 70 ? `You take a guy ${ordinal(pick)} overall to be this. He's this.` : `${ordinal(pick)} overall buys you some patience. Not forever.`)
        : `${ordinal(pick)} overall and he's not starting? That's a pick they need to get right.`;
    }
    const marcus = facts.slice(0, line && !offseason ? 3 : 2).join(' ');
    return [{
      kind: 'draft' as const,
      headline: p.position === 'QB' ? `The ${draftYear} QB Pick` : `${name(p)}: Year ${yearIn}`,
      icon: '🎓',
      facts, marcus, tony, playerIds: [p.id], weight,
    }];
  });
}

/** The last season of his contract. (yearsLeft counts the season being
 *  played until the rollover; a deal signed this offseason starts next season.) */
const contractEnd = (p: Player, season: number) => season + p.contract.yearsLeft - (p.contract.offseasonSigned ? 0 : 1);

/** Signed this past offseason (or during this season). */
const signedRecently = (p: Player, season: number) => p.acquiredSeason != null && p.acquiredSeason >= season - 1;

function freeAgencyArc(input: GmStorylineInput): GmStoryline[] {
  const { team, roster, season } = input;
  const offseason = OFFSEASON.has(input.phase);
  const teamGames = team.record.wins + team.record.losses + (team.record.ties ?? 0);
  const infl = capInflationFactor(team.salaryCap);
  const signings = roster
    .filter(p => !p.retired && p.acquiredVia === 'free-agency' && signedRecently(p, season) && p.contract.salary >= team.salaryCap * 0.02)
    .sort((a, b) => b.contract.salary - a.contract.salary)
    .slice(0, 2);
  const now = currentPlayoffs(input);
  return signings.flatMap(p => {
    const facts: string[] = [];
    facts.push(`They signed ${p.position} ${name(p)} in free agency for ${money(p.contract.salary)} a year, through ${contractEnd(p, season)}.`);
    let verdict: 'hurt' | 'bust' | 'hit' | 'tbd' = 'tbd';
    const market = estimateSalary(p.ratings.overall, p.position, p.age, p.potential, infl, p.subPosition);
    const line = seasonLine(p);
    if (input.phase === 'preseason' || (teamGames === 0 && !offseason)) {
      facts.push(`He's ${p.ratings.overall} OVR at age ${p.age}.`);
    } else if (!offseason) {
      const gp = p.stats.gamesPlayed;
      if (p.injury || (teamGames >= 4 && gp < teamGames * 0.5)) {
        verdict = 'hurt';
        facts.push(`He has played ${gp} of ${teamGames} games${p.injury ? ` and is out now (${p.injury.type}, ${p.injury.weeksLeft} more week${p.injury.weeksLeft === 1 ? '' : 's'})` : ''}.`);
      } else {
        if (line) facts.push(`This season: ${line} in ${gp} games.`);
        const starter = isStarter(team, p);
        if (!starter) facts.push(`He isn't starting at ${p.position}.`);
        if (!starter || p.contract.salary > market * 1.35) {
          verdict = 'bust';
          facts.push(`At ${p.ratings.overall} OVR, his play has been worth about ${money(market)} a year, not ${money(p.contract.salary)}.`);
        } else if (p.contract.salary <= market * 0.9 || p.ratings.overall >= 80) {
          verdict = 'hit';
          facts.push(`At ${p.ratings.overall} OVR he's playing up to the deal (market value about ${money(market)}).`);
        }
      }
      if (now && now.final && now.final !== 'champion' && verdict === 'bust') {
        facts.push(`The season ended (${RESULT_TEXT[now.final]}) without him making the difference they paid for.`);
      }
      const after = contractEnd(p, season) - season;
      if (after >= 1 && verdict === 'bust') {
        facts.push(`He's still owed ${money(p.contract.salary)} a year for ${after} more season${after === 1 ? '' : 's'} after this one, which squeezes next year's cap.`);
      }
    }
    const weight = 1 + (p.contract.salary >= team.salaryCap * 0.06 ? 2 : 1) + (verdict === 'bust' ? 3 : verdict === 'hit' ? 2 : verdict === 'hurt' ? 1 : 0);
    const tony = verdict === 'bust' ? `${money(p.contract.salary)} a year for that? That's the one I'd want back.`
      : verdict === 'hit' ? `Best money they spent all offseason. I'll say it.`
        : verdict === 'hurt' ? `You can't grade a guy in the trainer's room. But they're paying him either way.`
          : `That's real money. He has to be a difference-maker, not just a nice add.`;
    return [{
      kind: 'freeAgency' as const,
      headline: verdict === 'bust' ? `Is ${p.lastName} Worth It?` : verdict === 'hit' ? `${p.lastName} Paying Off` : `The ${p.lastName} Signing`,
      icon: '✍️',
      facts, marcus: facts.slice(0, 3).join(' '), tony, playerIds: [p.id], weight,
    }];
  });
}

function tradeArc(input: GmStorylineInput): GmStoryline | null {
  const { team, roster, season } = input;
  const offseason = OFFSEASON.has(input.phase);
  const acquired = roster
    .filter(p => !p.retired && p.acquiredVia === 'trade' && signedRecently(p, season))
    .sort((a, b) => b.ratings.overall - a.ratings.overall)
    .slice(0, 2);
  const news = (input.newsItems ?? [])
    .filter(n => n.isUserTeam && (!n.teamId || n.teamId === team.id) && n.type === 'trade' && n.season >= season - 1)
    .slice(-3)
    .map(n => n.headline);
  if (!acquired.length && !news.length) return null;
  const facts: string[] = news.map(h => `Trade: ${h}`);
  for (const p of acquired) {
    const line = seasonLine(p);
    facts.push(`They traded for ${p.position} ${name(p)} (${p.ratings.overall} OVR, ${money(p.contract.salary)} a year)${line && !offseason ? `; this season: ${line} in ${p.stats.gamesPlayed} games` : ''}.`);
  }
  const star = acquired[0];
  return {
    kind: 'trade',
    headline: star ? `The ${star.lastName} Trade` : 'Grading the Trades',
    icon: '🔁',
    facts,
    marcus: facts.slice(0, 2).join(' '),
    tony: star && star.ratings.overall >= 75 ? `That's the GM going and getting his guy. I love that move.` : `Trades are about what you gave up, too. I'm not sold yet.`,
    playerIds: acquired.map(p => p.id),
    weight: 1 + news.length + (star ? Math.max(0, Math.round((star.ratings.overall - 65) / 5)) : 0),
  };
}

function coachingArc(input: GmStorylineInput): GmStoryline | null {
  const { team, season } = input;
  const offseason = OFFSEASON.has(input.phase);
  const prior = priorSeasons(input);
  const last = prior.find(s => s.season === season - 1);
  const newcomers = (team.coaches ?? []).filter(c => (c.role === 'HC' || c.role === 'OC' || c.role === 'DC') && c.yearsWithTeam === 0);
  const news = (input.newsItems ?? [])
    .filter(n => n.isUserTeam && (!n.teamId || n.teamId === team.id) && n.season >= season - 1 && /\b(hired|promote)/i.test(n.headline) && /coach|coordinator|HC|OC|DC/i.test(n.headline))
    .slice(-2)
    .map(n => n.headline);
  if (!newcomers.length && !news.length) return null;
  const facts: string[] = [...news];
  const roleName = { HC: 'head coach', OC: 'offensive coordinator', DC: 'defensive coordinator' } as Record<string, string>;
  for (const c of newcomers) {
    const scheme = c.role === 'OC' || (c.role === 'HC' && c.offensiveScheme) ? c.offensiveScheme : c.defensiveScheme;
    facts.push(`${c.firstName} ${c.lastName} is in his first season as ${roleName[c.role]} (${c.ovr} OVR${scheme ? `, runs a ${scheme} scheme` : ''}).`);
  }
  const gp = team.record.wins + team.record.losses;
  const hc = newcomers.find(c => c.role === 'HC');
  if (hc && last && gp >= 4 && !offseason) {
    facts.push(`The team went ${last.userRecord.wins}-${last.userRecord.losses} last season; under ${hc.lastName} they are ${team.record.wins}-${team.record.losses}.`);
  }
  const better = last ? team.record.wins / Math.max(1, gp) > last.userRecord.wins / Math.max(1, last.userRecord.wins + last.userRecord.losses) : null;
  const lead = hc ?? newcomers[0];
  return {
    kind: 'coaching',
    headline: hc ? `Year One: ${hc.lastName}` : lead ? `New ${lead.role}: ${lead.lastName}` : 'The New Staff',
    icon: '📋',
    facts,
    marcus: facts.slice(0, 2).join(' '),
    tony: gp < 4 || better == null ? `New staff, new voice. Give it a month and we'll know if the hire was right.`
      : better ? `The hire is working. You can see the difference on Sundays.` : `New coach, same results. That hire is on the GM.`,
    playerIds: [],
    weight: (hc ? 4 : 2) + news.length,
  };
}

/** Next season's books: what's committed, who's up for a new deal, and
 *  whether they can keep everyone. */
export function capOutlook(input: GmStorylineInput): GmStoryline | null {
  const { team, roster } = input;
  if (input.phase === 'preseason' || input.phase === 'freeAgency') return null;
  const active = roster.filter(p => !p.retired);
  const expiring = active.filter(p => p.contract.yearsLeft <= 1 && !p.contract.offseasonSigned);
  const committedPlayers = active.filter(p => p.contract.yearsLeft >= 2 || p.contract.offseasonSigned);
  const committed = committedPlayers.reduce((s, p) => s + p.contract.salary, 0)
    + (team.deadCap ?? []).filter(d => !d.isCoaching && d.yearsLeft >= 2).reduce((s, d) => s + d.amount, 0);
  const cap = team.salaryCap;
  const space = cap - committed;
  const infl = capInflationFactor(cap);
  const key = expiring
    .filter(p => p.ratings.overall >= 65)
    .sort((a, b) => b.ratings.overall - a.ratings.overall)
    .slice(0, 4)
    .map(p => ({ p, ask: estimateSalary(p.ratings.overall, p.position, p.age, p.potential, infl, p.subPosition) }));
  if (!key.length && space > cap * 0.15) return null;
  const facts: string[] = [];
  facts.push(`About ${money(committed)} of next season's ${money(cap)} cap is already committed, leaving roughly ${money(space)} before re-signing anyone.`);
  if (key.length) {
    facts.push(`Up for new contracts: ${key.map(({ p, ask }) => `${p.position} ${name(p)} (${p.ratings.overall} OVR, age ${p.age}, likely asks about ${money(ask)} a year)`).join('; ')}.`);
    const total = key.reduce((s, k) => s + k.ask, 0);
    let fits = 0, run = 0;
    for (const k of key) { if (run + k.ask <= space) { run += k.ask; fits++; } }
    const one = key.length === 1;
    if (total <= space * 0.8) facts.push(one ? `They can afford to keep him.` : `They can afford to keep all of them.`);
    else if (fits === 0) facts.push(one ? `They can't afford to keep him without clearing money first.` : `They can't afford to keep any of them without clearing money first.`);
    else if (fits < key.length) facts.push(`Keeping all of them would cost about ${money(total)}; they have room for about ${fits} of the ${key.length} without cutting or restructuring someone.`);
    else facts.push(one ? `Keeping him (about ${money(total)}) would use up nearly all of that room.` : `Keeping all of them (about ${money(total)}) would use up nearly all of that room.`);
  }
  // Who's eating the cap next season.
  // The free agents they paid this year, still on next year's books.
  const fa = committedPlayers
    .filter(p => p.acquiredVia === 'free-agency' && signedRecently(p, input.season) && p.contract.salary >= cap * 0.04)
    .sort((a, b) => b.contract.salary - a.contract.salary)
    .slice(0, 2);
  if (fa.length) facts.push(`Next year's books still carry this year's free-agent money: ${fa.map(p => `${name(p)} (${money(p.contract.salary)})`).join(' and ')}.`);
  const tight = space < cap * 0.08 || (key.length > 0 && key.reduce((s, k) => s + k.ask, 0) > space);
  return {
    kind: 'cap',
    headline: tight ? 'The Cap Crunch' : 'Next Year\'s Books',
    icon: '💰',
    facts,
    marcus: facts.slice(0, 2).join(' '),
    tony: tight
      ? (key[0] ? `So somebody's walking. If it's ${key[0].p.lastName}, that's a problem.` : `That's a tight offseason. Somebody's getting cut.`)
      : `That's room to be aggressive. No excuses this offseason.`,
    playerIds: key.map(k => k.p.id),
    weight: (tight ? 4 : 2) + key.length,
  };
}

/** Tony's reaction to each arc. */
const ARC_TONY: Record<ArcKind, (n: string) => string> = {
  royRace: n => `Give ${n} the trophy now. This front office nailed that pick and everybody knows it.`,
  breakout: n => `${n} just went from a name on the depth chart to a problem for the whole league. Pay attention.`,
  comeback: n => `People wrote ${n} off a year ago. Look at him now. That's the best story on this roster.`,
  lastRide: n => `Enjoy ${n} while you can, because this might be it. Go win him one on the way out.`,
  contractYear: n => `${n} is playing for his next contract, and every big game makes that number go up.`,
  slump: n => `I don't want to hear about the résumé. ${n} has to be better than this, and he knows it.`,
};
/** How much of a show topic each arc is, on the same scale as the other storylines. */
const ARC_WEIGHT: Record<ArcKind, number> = { royRace: 5, breakout: 5, comeback: 4, slump: 4, lastRide: 3, contractYear: 2 };

/** Player arcs (Breakout, Comeback, Last Ride and the rest): the two biggest on this team. */
function playerArcStories(input: GmStorylineInput): GmStoryline[] {
  if (!input.allPlayers || OFFSEASON.has(input.phase)) return [];
  const withArcs = teamArcs(
    { season: input.season, phase: input.phase as never, players: input.allPlayers, teams: input.allTeams },
    input.team.id,
  );
  return withArcs.slice(0, 2).map(({ player: p, arcs }) => {
    const a = arcs[0];
    const line = seasonLine(p);
    const facts = [
      `${name(p)} (${p.position}, age ${p.age}, ${p.ratings.overall} overall): ${a.label}. ${a.detail}`,
      ...(line ? [`His season so far: ${line}.`] : []),
      ...arcs.slice(1).map(o => `Also: ${o.label}. ${o.detail}`),
    ];
    return {
      kind: 'player' as const,
      headline: `${name(p)}: ${a.label}`,
      icon: a.emoji,
      facts,
      marcus: facts.slice(0, 2).join(' '),
      tony: ARC_TONY[a.kind](name(p)),
      playerIds: [p.id],
      weight: ARC_WEIGHT[a.kind] + (isStarter(input.team, p) ? 1 : 0),
    };
  });
}

/**
 * Every storyline that's true for this team right now, biggest first.
 * The cap only leads late in the year (deadline on, playoffs, offseason).
 */
export function buildGmStorylines(input: GmStorylineInput): GmStoryline[] {
  const late = input.phase === 'playoffs' || OFFSEASON.has(input.phase) || (input.phase === 'regular' && (input.week ?? 0) >= 12);
  const out: GmStoryline[] = [];
  const push = (s: GmStoryline | null) => { if (s && s.facts.length) out.push(s); };
  push(franchiseArc(input));
  draftArc(input).forEach(push);
  freeAgencyArc(input).forEach(push);
  push(tradeArc(input));
  push(coachingArc(input));
  playerArcStories(input).forEach(push);
  const cap = capOutlook(input);
  if (cap) push(late ? cap : { ...cap, weight: Math.max(1, cap.weight - 4) });
  return out.sort((a, b) => b.weight - a.weight);
}
