/**
 * GM storylines for the Hoops Team Spotlight — the moves behind the record.
 *
 * The game is about being the GM, so Marcus and Tony should talk about the
 * GM's moves and how they turned out, all read from this save's own data
 * (never real-world history):
 *
 *  - the franchise arc: this season against the ones before it in this
 *    league (last year's finish, playoff droughts, the deepest run yet);
 *  - the draft: a recent high pick and how the team has done since he
 *    arrived ("lottery as a rookie, conference finals in year two");
 *  - free agency: the big signings, and whether they paid off (healthy but
 *    out of the rotation, hurt, overpaid, a bargain);
 *  - trades made this season or this past offseason;
 *  - a head coach in his first season (or a hire this offseason);
 *  - the cap: who is up for a new deal, what next season's payroll looks
 *    like against the cap and the luxury tax, and whether they can keep them
 *    (Bird rights let a team go over the cap for its own players; the price
 *    is the tax).
 *
 * Each storyline carries plain `facts` (the AI call-in grounding) and two
 * template lines (the Spotlight / video show).
 */
import {
  basketballMarketSalary,
  basketballSalaryCap,
  basketballTaxThreshold,
  basketballTeamPayroll,
  type BasketballPlayer,
  type BasketballStats,
  type BasketballTeam,
} from '@bs/sport-basketball';
import type { BasketballLeagueState } from '../persistence/db';
import type { SeasonHistoryEntry, HistoryPlayerLine } from '../history/history';
import { getBracket } from '../playoffs';
import { getTransactions } from '../transactions';
import { regularSeasonStatsByPlayer } from '../stats/seasonStats';
import { getHeadCoach, coachData, coachOverall, coachScheme, SCHEME_LABELS } from '../coaching/coaches';
import { teamDeadCap } from '../roster/deadCap';

export type StorylineKind = 'franchise' | 'draft' | 'freeAgency' | 'trade' | 'coaching' | 'cap';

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

/** Result scale: 0 missed, 1 first round, 2 conf semis, 3 conf finals, 4 Finals, 5 title. */
const RESULT_TEXT = [
  'missed the playoffs',
  'lost in the first round',
  'lost in the conference semifinals',
  'lost in the conference finals',
  'lost in the Finals',
  'won the title',
];
const REACHED_TEXT = ['', 'the playoffs', 'the conference semifinals', 'the conference finals', 'the Finals', 'a title'];
const YEAR_WORDS = ['', 'rookie', 'second', 'third'];

const name = (p: BasketballPlayer) => `${p.firstName} ${p.lastName}`;
const money = (d: number) => `$${(Math.round(d / 100_000) / 10).toFixed(1).replace(/\.0$/, '')}M`;
const ordinal = (n: number) => {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
};
const one = (n: number) => (Math.round(n * 10) / 10).toFixed(1);

interface Ctx {
  league: BasketballLeagueState;
  team: BasketballTeam;
  roster: BasketballPlayer[];
  season: number;
  offseason: boolean;
  /** This season's regular-season totals by player (box scores, else the archived season line). */
  statsOf: (p: BasketballPlayer) => { gp: number; gs: number; min: number; pts: number; reb: number; ast: number };
  prior: { season: number; wins: number; losses: number; result: number }[];
  /** This season's playoff result so far (null: not decided / not started). */
  now: { rank: number; final: boolean } | null;
  teamGames: number;
}

const salaryFor = (p: BasketballPlayer, season: number) => {
  const y = p.contract?.years.find(yr => yr.season === season);
  return y ? y.baseSalary + y.proratedBonus : 0;
};
const lastContractSeason = (p: BasketballPlayer) => (p.contract?.years.length ? Math.max(...p.contract.years.map(y => y.season)) : 0);

function line(s: { gp: number; pts: number; reb: number; ast: number }): string | null {
  if (!s.gp) return null;
  return `${one(s.pts / s.gp)} points, ${one(s.reb / s.gp)} rebounds and ${one(s.ast / s.gp)} assists a game in ${s.gp} games`;
}

function seasonResult(entry: SeasonHistoryEntry, teamId: string): number {
  if (entry.champion === teamId) return 5;
  return entry.playoffRound?.[teamId] ?? 0;
}

function buildCtx(league: BasketballLeagueState): Ctx | null {
  const team = (league.teams as BasketballTeam[]).find(t => t.id === league.userTeamId);
  if (!team) return null;
  const players = league.players as Record<string, BasketballPlayer>;
  const roster = team.playerIds.map(id => players[id]).filter((p): p is BasketballPlayer => !!p);
  const season = league.currentSeason;
  const offseason = league.currentPhase === 'offseason';
  const history = (league.seasonHistory ?? {}) as Record<number, SeasonHistoryEntry>;

  const box = regularSeasonStatsByPlayer(league);
  const archived = new Map<string, HistoryPlayerLine>((history[season]?.playerLines ?? []).map(l => [l.id, l]));
  const statsOf = (p: BasketballPlayer) => {
    const s = box.get(p.id) as BasketballStats | undefined;
    if (s && s.gamesPlayed) return { gp: s.gamesPlayed, gs: s.gamesStarted ?? 0, min: s.minutes ?? 0, pts: s.points, reb: s.totalRebounds, ast: s.assists };
    const a = archived.get(p.id);
    return a ? { gp: a.gp, gs: -1, min: -1, pts: a.pts, reb: a.reb, ast: a.ast } : { gp: 0, gs: 0, min: 0, pts: 0, reb: 0, ast: 0 };
  };

  const prior = Object.values(history)
    .filter(h => h && h.season < season)
    .flatMap(h => {
      const rec = h.teamRecords?.find(r => r.teamId === team.id);
      return rec ? [{ season: h.season, wins: rec.wins, losses: rec.losses, result: seasonResult(h, team.id) }] : [];
    })
    .sort((a, b) => a.season - b.season);

  // This season's playoffs: the archive once the offseason has written it,
  // else the live bracket.
  let now: Ctx['now'] = null;
  if (history[season]?.playoffRound) {
    now = { rank: seasonResult(history[season], team.id), final: true };
  } else {
    const b = getBracket(league);
    const series = b?.rounds.flat() ?? [];
    const mine = series.filter(s => s.teamA === team.id || s.teamB === team.id);
    if (b && mine.length) {
      const deepest = Math.max(...mine.map(s => s.round));
      const lost = mine.some(s => s.winnerTeamId && s.winnerTeamId !== team.id);
      if (b.championTeamId === team.id) now = { rank: 5, final: true };
      else now = { rank: deepest, final: lost };
    } else if (b && series.length && series.every(s => s.round > 1 || (s.teamA && s.teamB))) {
      // The first round is set and they aren't in it.
      now = { rank: 0, final: true };
    }
  }
  const teamGames = team.record.wins + team.record.losses;
  return { league, team, roster, season, offseason, statsOf, prior, now, teamGames };
}

function franchiseArc(c: Ctx): GmStoryline | null {
  const { team, season, prior, now } = c;
  if (!prior.length) return null;
  const last = prior[prior.length - 1];
  const facts: string[] = [];
  let weight = 1;
  const rec = `${team.record.wins}-${team.record.losses}`;
  const lastRec = `${last.wins}-${last.losses}`;
  if (last.season === season - 1) facts.push(`Last season (${last.season}) they went ${lastRec} and ${RESULT_TEXT[last.result]}.`);
  facts.push(`This league has ${prior.length} completed season${prior.length === 1 ? '' : 's'} on record before this one.`);

  if (c.teamGames >= 30 && last.season === season - 1) {
    // Compare win pace, not raw wins, until the season is over.
    const pace = Math.round((team.record.wins / c.teamGames) * (last.wins + last.losses));
    const delta = pace - last.wins;
    if (Math.abs(delta) >= 8) {
      facts.push(c.teamGames >= last.wins + last.losses - 2
        ? `They finished ${rec}, ${Math.abs(team.record.wins - last.wins)} ${team.record.wins >= last.wins ? 'more' : 'fewer'} wins than last season.`
        : `They are ${rec}, on pace for about ${pace} wins after ${last.wins} last season.`);
      weight += Math.abs(delta) >= 15 ? 3 : 2;
    }
  }

  let headline = `${season} vs. Last Year`;
  let tonyAngle = '';
  if (now && now.rank >= 1) {
    const before = prior.filter(s => s.result >= now.rank);
    const reached = REACHED_TEXT[now.rank];
    if (!before.length && now.rank >= 2) {
      facts.push(`This is the first time in the ${prior.length + 1} seasons on record in this league that they have reached ${reached}.`);
      headline = now.rank >= 5 ? 'The First Title' : 'Deepest Run Yet';
      weight += now.rank + 1;
      tonyAngle = `First time they've been to ${reached} since this league started. That's the GM's work.`;
    } else if (before.length) {
      const lastTime = before[before.length - 1].season;
      if (season - lastTime >= 3) {
        facts.push(`The last time they reached ${reached} was ${lastTime}.`);
        weight += 2;
      } else {
        facts.push(`They also reached ${reached} in ${before.map(s => s.season).join(', ')}.`);
      }
    }
    let drought = 0;
    for (let i = prior.length - 1; i >= 0 && prior[i].result === 0; i--) drought++;
    if (drought >= 2) {
      facts.push(`Before this season they had missed the playoffs ${drought} straight years.`);
      weight += 2;
      if (!tonyAngle) tonyAngle = `${drought} straight years in the lottery, and now look at them.`;
    } else if (drought === 1 && !tonyAngle) {
      tonyAngle = `They were in the lottery last year. Lottery.`;
      weight += 1;
    }
  } else if (now && now.final && now.rank === 0) {
    let drought = 1;
    for (let i = prior.length - 1; i >= 0 && prior[i].result === 0; i--) drought++;
    if (drought >= 2) {
      facts.push(`That makes ${drought} straight seasons without a playoff trip.`);
      headline = 'The Playoff Drought';
      weight += drought;
      tonyAngle = `${drought} years and no playoffs. At some point that lands on the front office.`;
    } else if (last.result >= 1) {
      facts.push(`They were a playoff team last season and missed this year.`);
      headline = 'Missed the Cut';
      weight += 2;
      tonyAngle = `Playoff team last year, lottery team this year. That's a step back.`;
    }
  }
  const titles = prior.filter(s => s.result === 5).map(s => s.season);
  if (titles.length) facts.push(`They won the title in ${titles.join(', ')}.`);
  if (facts.length < 3) return null;
  const marcus = [facts[0], ...facts.slice(2, 3)].join(' ');
  const tony = tonyAngle || (team.record.wins / Math.max(1, c.teamGames) >= last.wins / Math.max(1, last.wins + last.losses)
    ? `Whatever they changed from last year, it's working.`
    : `Same front office, worse team. Somebody has to explain that.`);
  return { kind: 'franchise', headline, icon: '📈', facts, marcus, tony, playerIds: [], weight };
}

/** A regular starter (started at least half his games), or the box scores
 *  are gone (offseason): a top-five-minutes guy by the archived line. */
function isStarter(c: Ctx, p: BasketballPlayer): boolean {
  const s = c.statsOf(p);
  if (s.gs >= 0) return s.gp > 0 && s.gs / s.gp >= 0.5;
  const ppg = (q: BasketballPlayer) => { const t = c.statsOf(q); return t.gp ? t.pts / t.gp : 0; };
  return [...c.roster].sort((a, b) => ppg(b) - ppg(a)).slice(0, 5).some(q => q.id === p.id);
}

function draftArc(c: Ctx): GmStoryline[] {
  const { roster, season, prior, now } = c;
  const teams = Math.max(1, c.league.teams.length);
  const picks = roster
    .filter(p => p.sportData.acquiredVia === 'draft' && p.sportData.draftYear != null && p.sportData.draftPick != null)
    .filter(p => {
      const yearIn = season - (p.sportData.draftYear as number) + 1;
      return yearIn >= 1 && yearIn <= 3 && (p.sportData.draftPick as number) <= teams;
    })
    .sort((a, b) => (a.sportData.draftPick as number) - (b.sportData.draftPick as number))
    .slice(0, 2);
  return picks.flatMap(p => {
    const draftYear = p.sportData.draftYear as number;
    const yearIn = season - draftYear + 1;
    const pick = p.sportData.draftPick as number;
    const s = c.statsOf(p);
    if (!s.gp && !c.offseason && c.league.currentPhase !== 'preseason') return [];
    const starter = s.gp > 0 && isStarter(c, p);
    const facts: string[] = [];
    facts.push(`${p.sportData.position} ${name(p)} is in his ${YEAR_WORDS[yearIn] === 'rookie' ? 'rookie season' : `${YEAR_WORDS[yearIn]} season`}; the team drafted him ${ordinal(pick)} overall in ${draftYear}.`);
    facts.push(`He is ${s.gp ? (starter ? 'a starter' : 'coming off the bench') : 'on the roster'}, ${p.ratings.overall} OVR now with ${p.development.potential} potential.`);
    const l = line(s);
    if (l) facts.push(`This season: ${l}.`);
    const rookie = p.sportData.seasonLog?.find(e => e.season === draftYear);
    if (yearIn >= 2 && rookie && rookie.gamesPlayed) {
      facts.push(`As a rookie in ${draftYear}: ${one(rookie.ppg)} points, ${one(rookie.rpg)} rebounds and ${one(rookie.apg)} assists a game (${rookie.overall} OVR then).`);
    }
    const rookieTeam = prior.find(x => x.season === draftYear);
    let weight = (pick <= 5 ? 4 : pick <= 14 ? 3 : 1) + (starter ? 2 : 0);
    let tony = '';
    if (rookieTeam && yearIn >= 2) {
      facts.push(`In his rookie year the team went ${rookieTeam.wins}-${rookieTeam.losses} and ${RESULT_TEXT[rookieTeam.result]}.`);
      if (now && now.rank > rookieTeam.result && now.rank >= 1 && starter) {
        facts.push(`Now, in year ${yearIn}, they have reached ${REACHED_TEXT[now.rank]}.`);
        weight += now.rank + 2;
        tony = `Year ${yearIn} and he's got them in ${REACHED_TEXT[now.rank]}. That pick is already a home run.`;
      }
    }
    if (!tony) {
      tony = starter
        ? (p.sportData.starTier === 'star' || p.sportData.starTier === 'superstar' ? `You take a guy ${ordinal(pick)} overall to be this. He's this.` : `${ordinal(pick)} overall buys you some patience. Not forever.`)
        : `${ordinal(pick)} overall and he's coming off the bench? That's a pick they need to get right.`;
    }
    return [{
      kind: 'draft' as const,
      headline: yearIn === 1 ? `The ${draftYear} Pick: ${p.lastName}` : `${name(p)}: Year ${yearIn}`,
      icon: '🎓',
      facts, marcus: facts.slice(0, l ? 3 : 2).join(' '), tony, playerIds: [p.id], weight,
    }];
  });
}

const recent = (p: BasketballPlayer, season: number) => (p.sportData.acquiredSeason ?? -1) >= season - 1;

function freeAgencyArc(c: Ctx): GmStoryline[] {
  const { roster, season, now } = c;
  const cap = basketballSalaryCap(season);
  const salary = (p: BasketballPlayer) => salaryFor(p, season) || salaryFor(p, season + 1);
  const signings = roster
    .filter(p => p.sportData.acquiredVia === 'free-agency' && recent(p, season) && salary(p) >= cap * 0.05)
    .sort((a, b) => salary(b) - salary(a))
    .slice(0, 2);
  return signings.flatMap(p => {
    const pay = salary(p);
    const end = lastContractSeason(p);
    const facts: string[] = [`They signed ${p.sportData.position} ${name(p)} in free agency for ${money(pay)} a year, through ${end}.`];
    const market = basketballMarketSalary(p, { season });
    const s = c.statsOf(p);
    let verdict: 'hurt' | 'bust' | 'hit' | 'tbd' = 'tbd';
    if (c.league.currentPhase === 'preseason' || (!c.teamGames && !c.offseason)) {
      facts.push(`He's ${p.ratings.overall} OVR at age ${p.age}.`);
    } else if (c.teamGames > 0 || s.gp) {
      const games = c.teamGames || 82;
      if (p.injury || (games >= 15 && s.gp < games * 0.5)) {
        verdict = 'hurt';
        facts.push(`He has played ${s.gp} of ${games} games${p.injury ? ` and is out now (${p.injury.type})` : ''}.`);
      } else {
        const l = line(s);
        if (l) facts.push(`This season: ${l}.`);
        const mpg = s.min > 0 && s.gp ? s.min / s.gp : -1;
        const outOfRotation = mpg >= 0 && mpg < 18;
        if (outOfRotation) facts.push(`He's playing ${Math.round(mpg)} minutes a night.`);
        if (outOfRotation || pay > market * 1.35) {
          verdict = 'bust';
          facts.push(`At ${p.ratings.overall} OVR, his play is worth about ${money(market)} a year on the market, not ${money(pay)}.`);
        } else if (pay <= market * 0.9) {
          verdict = 'hit';
          facts.push(`At ${p.ratings.overall} OVR he's outplaying the deal (market value about ${money(market)}).`);
        }
      }
      if (now && now.final && now.rank < 5 && verdict === 'bust') {
        facts.push(`The season ended (${RESULT_TEXT[now.rank]}) without him making the difference they paid for.`);
      }
      const after = end - season;
      if (after >= 1 && verdict === 'bust') {
        facts.push(`He's owed ${money(pay)} a year for ${after} more season${after === 1 ? '' : 's'} after this one, which squeezes next year's payroll.`);
      }
    }
    const weight = 1 + (pay >= cap * 0.15 ? 2 : 1) + (verdict === 'bust' ? 3 : verdict === 'hit' ? 2 : verdict === 'hurt' ? 1 : 0);
    const tony = verdict === 'bust' ? `${money(pay)} a year for that? That's the one I'd want back.`
      : verdict === 'hit' ? `Best money they spent all summer. I'll say it.`
        : verdict === 'hurt' ? `You can't grade a guy in street clothes. But they're paying him either way.`
          : `That's real money. He has to move the needle, not just fill a spot.`;
    return [{
      kind: 'freeAgency' as const,
      headline: verdict === 'bust' ? `Is ${p.lastName} Worth It?` : verdict === 'hit' ? `${p.lastName} Paying Off` : `The ${p.lastName} Signing`,
      icon: '✍️',
      facts, marcus: facts.slice(0, 3).join(' '), tony, playerIds: [p.id], weight,
    }];
  });
}

function tradeArc(c: Ctx): GmStoryline | null {
  const { team, roster, season } = c;
  const acquired = roster
    .filter(p => p.sportData.acquiredVia === 'trade' && recent(p, season))
    .sort((a, b) => b.ratings.overall - a.ratings.overall)
    .slice(0, 2);
  const news = getTransactions(c.league)
    .filter(t => t.kind === 'trade' && t.season >= season - 1 && t.teamIds.includes(team.id))
    .slice(0, 3)
    .map(t => t.summary);
  if (!acquired.length && !news.length) return null;
  const facts = news.map(h => `Trade: ${h}`);
  for (const p of acquired) {
    const l = line(c.statsOf(p));
    facts.push(`They traded for ${p.sportData.position} ${name(p)} (${p.ratings.overall} OVR, ${money(salaryFor(p, season) || salaryFor(p, season + 1))} a year)${l ? `; this season: ${l}` : ''}.`);
  }
  const star = acquired[0];
  return {
    kind: 'trade',
    headline: star ? `The ${star.lastName} Trade` : 'Grading the Trades',
    icon: '🔁',
    facts,
    marcus: facts.slice(0, 2).join(' '),
    tony: star && (star.sportData.starTier === 'star' || star.sportData.starTier === 'superstar')
      ? `That's the GM going and getting his guy. I love that move.`
      : `Trades are about what you gave up, too. I'm not sold yet.`,
    playerIds: acquired.map(p => p.id),
    weight: 1 + news.length + (star?.sportData.starTier === 'superstar' ? 3 : star?.sportData.starTier === 'star' ? 2 : 0),
  };
}

function coachingArc(c: Ctx): GmStoryline | null {
  const { team, season, prior } = c;
  const hc = getHeadCoach(c.league, team.id);
  const news = getTransactions(c.league)
    .filter(t => t.kind === 'coaching' && t.season >= season - 1 && t.teamIds.includes(team.id))
    .slice(0, 2)
    .map(t => t.summary);
  // First season here: no completed season with this team on his résumé.
  const firstYear = !!hc && !c.offseason && !(coachData(hc).seasons ?? []).some(s => s.teamId === team.id && s.season < season)
    && (coachData(hc).hiredSeason ?? -1) >= season - 1;
  if (!firstYear && !news.length) return null;
  const facts: string[] = [...news];
  if (hc && firstYear) {
    facts.push(`${hc.firstName} ${hc.lastName} is in his first season as head coach (${coachOverall(hc)} OVR, runs a ${SCHEME_LABELS[coachScheme(hc)]} offense).`);
    const last = prior.find(s => s.season === season - 1);
    if (last && c.teamGames >= 15) facts.push(`The team went ${last.wins}-${last.losses} last season; under ${hc.lastName} they are ${team.record.wins}-${team.record.losses}.`);
  }
  if (!facts.length) return null;
  const last = prior.find(s => s.season === season - 1);
  const better = last && c.teamGames >= 15 ? team.record.wins / c.teamGames > last.wins / Math.max(1, last.wins + last.losses) : null;
  return {
    kind: 'coaching',
    headline: hc && firstYear ? `Year One: ${hc.lastName}` : 'The New Coach',
    icon: '📋',
    facts,
    marcus: facts.slice(0, 2).join(' '),
    tony: better == null ? `New coach, new voice. Give it a month and we'll know if the hire was right.`
      : better ? `The hire is working. You can see it in how they play.` : `New coach, same results. That hire is on the GM.`,
    playerIds: [],
    weight: (firstYear ? 4 : 2) + news.length,
  };
}

/** Next season's payroll: what's committed, who's up for a new deal, and
 *  what keeping them costs against the cap and the tax. */
function capOutlook(c: Ctx): GmStoryline | null {
  if (c.league.currentPhase === 'preseason') return null;
  const { team, roster, season } = c;
  const next = season + 1;
  const committed = basketballTeamPayroll(roster, next, teamDeadCap(team, next));
  const cap = basketballSalaryCap(next);
  const tax = basketballTaxThreshold(next);
  const expiring = roster.filter(p => p.contract && !p.sportData.isTwoWay && !p.contract.years.some(y => y.season >= next));
  const key = expiring
    .filter(p => p.sportData.starTier !== 'bench')
    .sort((a, b) => b.ratings.overall - a.ratings.overall)
    .slice(0, 4)
    .map(p => ({ p, ask: basketballMarketSalary(p, { season: next, noiseSeed: `ext-${p.id}-${next}` }) }));
  if (!key.length && committed < tax * 0.9) return null;
  const facts: string[] = [];
  facts.push(`They already have ${money(committed)} committed for next season, against a ${money(cap)} cap and a ${money(tax)} luxury tax line.`);
  let tight = committed > cap;
  if (key.length) {
    facts.push(`Up for new contracts: ${key.map(({ p, ask }) => `${p.sportData.position} ${name(p)} (${p.ratings.overall} OVR, age ${p.age}, likely asks about ${money(ask)} a year)`).join('; ')}.`);
    const total = key.reduce((s, k) => s + k.ask, 0);
    const after = committed + total;
    const noBird = key.filter(k => k.p.sportData.birdRights === 'none');
    if (after > tax) {
      facts.push(`Keeping ${key.length === 1 ? 'him' : 'all of them'} would push payroll to about ${money(after)}, ${money(after - tax)} over the luxury tax line.`);
      tight = true;
    } else if (after > cap) {
      facts.push(`Keeping ${key.length === 1 ? 'him' : 'all of them'} would put payroll around ${money(after)}: over the cap but under the tax.`);
    } else {
      facts.push(`They can keep ${key.length === 1 ? 'him' : 'all of them'} and still be under the cap (about ${money(after)}).`);
    }
    if (noBird.length && committed + noBird[0].ask > cap) {
      facts.push(`They don't hold Bird rights on ${noBird.map(k => name(k.p)).join(' or ')}, so keeping ${noBird.length === 1 ? 'him' : 'them'} takes cap room they don't have.`);
      tight = true;
    } else if (after > cap) {
      facts.push(`Their Bird rights let them go over the cap to re-sign their own players; the price is the tax bill.`);
    }
  }
  const fa = roster
    .filter(p => p.sportData.acquiredVia === 'free-agency' && recent(p, season) && salaryFor(p, next) >= cap * 0.08)
    .sort((a, b) => salaryFor(b, next) - salaryFor(a, next))
    .slice(0, 2);
  if (fa.length) facts.push(`Next year's books still carry this year's free-agent money: ${fa.map(p => `${name(p)} (${money(salaryFor(p, next))})`).join(' and ')}.`);
  return {
    kind: 'cap',
    headline: tight ? 'The Tax Bill Is Coming' : 'Next Year\'s Books',
    icon: '💰',
    facts,
    marcus: facts.slice(0, 2).join(' '),
    tony: tight
      ? (key[0] ? `So does ownership pay the tax, or does somebody walk? If it's ${key[0].p.lastName}, that's a problem.` : `That's a lot of money for this roster. Somebody's getting moved.`)
      : `That's room to be aggressive. No excuses this summer.`,
    playerIds: key.map(k => k.p.id),
    weight: (tight ? 4 : 2) + key.length,
  };
}

/** Every storyline that's true for the user's team right now, biggest first.
 *  The cap only leads late in the year (playoffs, offseason, past ~60 games). */
export function buildGmStorylines(league: BasketballLeagueState): GmStoryline[] {
  const c = buildCtx(league);
  if (!c) return [];
  const late = league.currentPhase === 'playoffs' || c.offseason || c.teamGames >= 60;
  const out: GmStoryline[] = [];
  const push = (s: GmStoryline | null) => { if (s && s.facts.length) out.push(s); };
  push(franchiseArc(c));
  draftArc(c).forEach(push);
  freeAgencyArc(c).forEach(push);
  push(tradeArc(c));
  push(coachingArc(c));
  const cap = capOutlook(c);
  if (cap) push(late ? cap : { ...cap, weight: Math.max(1, cap.weight - 4) });
  return out.sort((a, b) => b.weight - a.weight);
}
