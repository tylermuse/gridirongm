/**
 * Server-only loader for the mock draft pages: joins the build-time season
 * odds (records, projected wins), the roster file (needs) and the prospect
 * board, then hands them to the pure builder. Import only from Server
 * Components: it reads the roster file with node:fs.
 */
import { getLeague2026 } from '@/lib/content/rosters2026';
import { getNbaOdds } from '@/lib/predictions/nbaOdds';
import boardFile from '@/lib/data/mockDraft/prospects-2027.json';
import { buildMockDraft, type MockDraftData, type TeamInput } from './build';
import type { Prospect } from './engine';

export interface BoardSource { name: string; author: string; date: string; url: string }

/** Only the fields the pages show: the file also keeps sources and data notes for whoever updates it. */
function toProspect(p: (typeof boardFile.prospects)[number]): Prospect {
  return {
    id: p.id,
    rank: p.rank,
    name: p.name,
    pos: p.pos as Prospect['pos'],
    pos2: p.pos2 as Prospect['pos2'],
    team: p.team,
    league: p.league,
    classYear: p.classYear,
    age: p.age,
    height: p.height,
    weight: p.weight,
    from: p.from,
    stats: p.stats,
    status: p.status,
    note: p.note,
  };
}

export const BOARD = {
  researched: boardFile.researchedAt as string,
  method: boardFile.board.method as string,
  sources: boardFile.board.sources as BoardSource[],
  prospects: boardFile.prospects.map(toProspect),
};

export interface MockDraftPageData extends MockDraftData {
  /** NBA season the standings are from, as "2026-27". */
  season: string;
  /** Time of the last result in the standings (ISO). */
  resultsThrough: string;
  gamesPlayed: number;
}

let cached: Promise<MockDraftPageData> | null = null;

async function load(): Promise<MockDraftPageData> {
  const odds = await getNbaOdds();
  const rosters = new Map(getLeague2026().teams.map(t => [t.abbrev, t]));
  const inputs: TeamInput[] = odds.teams.map(t => {
    const roster = rosters.get(t.abbrev);
    return {
      abbrev: t.abbrev,
      slug: t.slug,
      city: t.city,
      name: t.name,
      fullName: `${t.city} ${t.name}`,
      color: t.color,
      conference: t.conference,
      record: t.record,
      projectedWins: t.projectedWins,
      playoffs: t.playoffs,
      players: (roster?.players ?? []).map(p => ({ name: p.name, pos: p.pos, secondaryPos: p.secondaryPos, age: p.age, ovr: p.ovr })),
    };
  });
  return { ...buildMockDraft(inputs, BOARD.prospects), season: odds.season, resultsThrough: odds.resultsThrough, gamesPlayed: odds.completedGames };
}

/** Built once per build worker. */
export function getMockDraft(): Promise<MockDraftPageData> {
  cached ??= load();
  return cached;
}

export const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'long', day: 'numeric', year: 'numeric' });
