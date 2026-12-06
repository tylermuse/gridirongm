import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ROSTER_LIMITS, type Position } from '@/types';
import {
  BOARD_POSITIONS,
  HOUSE_MOCK_SETTINGS,
  asOfLabel,
  encodeShareQuery,
  findTeamBySlug,
  heightLabel,
  houseMock,
  inlinePickOption,
  needLabel,
  prospectTier,
  recordLabel,
  teamDraftNeeds,
  teamSlug,
  type InlinePickOption,
  type MadePick,
  type MockDraftData,
  type MockProspect,
  type MockTeam,
} from '@/lib/mockDraft/engine';
import { getMockDraftData } from '@/lib/mockDraft/serverData';
import { Crumbs, Panel, Tag, TeamBadge, TierPill, textOn } from '@/components/marketing/ToolUi';
import { TeamStickyCta } from '../../_components/TeamStickyCta';
import { InlinePickRoot, InlinePickSlot, type InlinePickConfig } from '../../_components/InlinePick';
/** Prospect chips in the "Make the pick" strip under the intro. */
const HERO_CHIPS = 4;

const BASE_URL = 'https://bs-football.com';
const BOARD_PATH = '/mock-draft/2027';
/** Need positions to show prospects for, and how many each. */
const MAX_NEED_SECTIONS = 4;
const PROSPECTS_PER_NEED = 3;

type Params = Promise<{ team: string }>;

// The 32 slugs are the whole route. Anything else 404s instead of rendering on demand.
export const dynamicParams = false;

export function generateStaticParams() {
  return getMockDraftData().teams.map((team) => ({ team: teamSlug(team) }));
}

function fullName(team: Pick<MockTeam, 'region' | 'name'>): string {
  return `${team.region} ${team.name}`;
}

function prospectName(p: MockProspect): string {
  return `${p.firstName} ${p.lastName}`;
}

/** Everything a team page shows, from one read of the data file. */
function teamPageData(data: MockDraftData, team: MockTeam) {
  const teamsById = new Map(data.teams.map((t) => [t.tid, t]));
  const picks = data.order.filter((slot) => slot.tid === team.tid);
  const tradedAway = data.order.filter((slot) => slot.originalTid === team.tid && slot.tid !== team.tid);
  const firstRoundTradedTo = tradedAway.find((slot) => slot.round === 1);
  const mock = houseMock(data);
  const mockByPick = new Map(mock.picks.map((p) => [p.slot.pick, p]));
  const mockByPid = new Map(mock.picks.map((p) => [p.prospect.pid, p]));
  const needs = teamDraftNeeds(data, team);
  const firstPick = picks[0];
  return { teamsById, picks, tradedAway, firstRoundTradedTo, mock, mockByPick, mockByPid, needs, firstPick };
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const data = getMockDraftData();
  const team = findTeamBySlug(data, (await params).team);
  if (!team) return {};
  const { picks, firstPick, mockByPick, needs } = teamPageData(data, team);
  const projected = firstPick ? mockByPick.get(firstPick.pick) : undefined;

  const name = fullName(team);
  const title = `${name} ${data.draftYear} Mock Draft: 7-Round Picks and Needs | BS Football`;
  const parts = [`${name} ${data.draftYear} mock draft: all ${picks.length} picks`];
  if (firstPick) parts[0] += `, first at No. ${firstPick.pick}`;
  if (projected) parts.push(`Our AI mock takes ${prospectName(projected.prospect)} (${projected.prospect.pos}, ${projected.prospect.college})`);
  if (needs.length > 0) parts.push(`Needs: ${needs.slice(0, 3).map((n) => n.pos).join(', ')}`);
  const description = `${parts.join('. ')}. Updated weekly.`;

  const url = `${BASE_URL}${BOARD_PATH}/${teamSlug(team)}`;
  const image = `${BASE_URL}/api/og/mock?team=${teamSlug(team)}`;
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { title, description, url, type: 'website', images: [{ url: image, width: 1200, height: 630 }] },
    twitter: { card: 'summary_large_image', title, description, images: [image] },
  };
}

/** The mock tool with this prospect as the team's first pick. The inline pick card takes this click over once JS loads. */
function draftHref(team: MockTeam, p: MockProspect): string {
  return `/mock-draft?team=${teamSlug(team)}&go=1&pick=${p.pid}`;
}

/** Opens the simulator already drafting as this team. */
function mockHref(team: MockTeam): string {
  return `/mock-draft?team=${teamSlug(team)}&go=1`;
}

/** The game's team picker with this team first and highlighted. */
function gameHref(team: MockTeam): string {
  return `/?team=${team.abbrev}`;
}

/** `place` names the button in click tracking, so the three spots can be compared across teams. */
function CtaButton({ team, place }: { team: MockTeam; place: 'top' | 'bottom' }) {
  return (
    <Link
      href={mockHref(team)}
      prefetch={false}
      data-team-cta
      data-track={`Run a mock draft (${place})`}
      className={`inline-flex shrink-0 items-center justify-center px-5 py-2.5 rounded-lg font-semibold shadow-sm transition-colors ${
        place === 'bottom' ? 'bg-white text-blue-700 hover:bg-blue-50' : 'bg-blue-600 hover:bg-blue-500 text-white'
      }`}
    >
      Run a mock draft as the {team.name} →
    </Link>
  );
}

function MockPickCell({ pick }: { pick: MadePick | undefined }) {
  if (!pick) return <span className="text-gray-400">—</span>;
  const p = pick.prospect;
  return (
    <span>
      <span className="font-semibold text-gray-900">{prospectName(p)}</span>
      <span className="text-gray-500">
        {' '}
        {p.pos}, {p.college} · board #{p.rank}
      </span>
    </span>
  );
}

function ProspectTable({
  prospects,
  mockByPid,
  teamsById,
  team,
  slot,
}: {
  prospects: MockProspect[];
  mockByPid: Map<number, MadePick>;
  teamsById: Map<number, MockTeam>;
  /** Adds a "Draft" link per row that opens the mock with this prospect as the team's first pick. */
  team?: MockTeam;
  /** InlinePickSlot that shows the result card for this table's Draft links. Omit to keep them plain links. */
  slot?: string;
}) {
  return (
    <div className="relative rounded-xl border border-gray-200 bg-white shadow-sm overflow-x-auto">
      <table className="w-full text-sm text-left">
        <thead className="bg-gray-50 text-xs uppercase tracking-wide text-gray-500">
          <tr>
            <th scope="col" className="px-3 py-2">Rank</th>
            <th scope="col" className="px-3 py-2">Name</th>
            <th scope="col" className="px-3 py-2">Pos</th>
            <th scope="col" className="px-3 py-2">School</th>
            <th scope="col" className="px-3 py-2 whitespace-nowrap">Ht / Wt</th>
            <th scope="col" className="px-3 py-2">Tier</th>
            <th scope="col" className="px-3 py-2 whitespace-nowrap">In our mock</th>
            {team && (
              <th scope="col" className="px-3 py-2">
                <span className="sr-only">Draft</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100 text-gray-700">
          {prospects.map((p) => {
            const mocked = mockByPid.get(p.pid);
            const mockTeam = mocked ? teamsById.get(mocked.slot.tid) : undefined;
            return (
              <tr key={p.pid}>
                <td className="px-3 py-2 tabular-nums font-semibold text-gray-500">{p.rank}</td>
                <td className="px-3 py-2 font-semibold text-gray-900 whitespace-nowrap">{prospectName(p)}</td>
                <td className="px-3 py-2"><Tag>{p.pos}</Tag></td>
                <td className="px-3 py-2 whitespace-nowrap">{p.college}</td>
                <td className="px-3 py-2 tabular-nums whitespace-nowrap">{heightLabel(p.hgt)} / {p.weight}</td>
                <td className="px-3 py-2 whitespace-nowrap"><TierPill tier={prospectTier(p.pot)} /></td>
                <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                  {mocked && mockTeam ? `No. ${mocked.slot.pick}, ${mockTeam.abbrev}` : 'Undrafted'}
                </td>
                {team && (
                  <td className="px-3 py-2 text-right">
                    <Link
                      href={draftHref(team, p)}
                      prefetch={false}
                      data-inline-pick={slot ? p.pid : undefined}
                      data-inline-slot={slot}
                      className="inline-flex items-center whitespace-nowrap rounded-md bg-blue-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-blue-500"
                    >
                      Draft →
                    </Link>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function MaybeInlinePick({ config, children }: { config: InlinePickConfig | null; children: React.ReactNode }) {
  return config ? <InlinePickRoot config={config}>{children}</InlinePickRoot> : <>{children}</>;
}

export default async function TeamMockDraftPage({ params }: { params: Params }) {
  const data = getMockDraftData();
  const team = findTeamBySlug(data, (await params).team);
  if (!team) notFound();

  const { teamsById, picks, tradedAway, firstRoundTradedTo, mock, mockByPick, mockByPid, needs, firstPick } =
    teamPageData(data, team);
  const name = fullName(team);
  const slug = teamSlug(team);
  const projected = firstPick ? mockByPick.get(firstPick.pick) : undefined;
  const needPositions = new Set(needs.map((n) => n.pos));
  const strip = BOARD_POSITIONS.filter((pos) => pos !== 'K' && pos !== 'P');
  const mockQuery = encodeShareQuery(data, HOUSE_MOCK_SETTINGS, []);

  const prospectsByNeed = needs.slice(0, MAX_NEED_SECTIONS).map((need) => ({
    need,
    prospects: data.prospects.filter((p) => p.pos === need.pos).slice(0, PROSPECTS_PER_NEED),
  }));
  // Board neighbours of the first pick: a few ranked just ahead (in case they slide) and the rest just behind.
  const inRange = firstPick
    ? data.prospects.filter((p) => p.rank >= firstPick.pick - 3 && p.rank <= firstPick.pick + 4)
    : [];
  const otherTeams = [...data.teams].sort((a, b) => fullName(a).localeCompare(fullName(b)));
  const heroChips = inRange.slice(0, HERO_CHIPS);

  // Everything the inline pick card shows, worked out here so a pick in the browser needs no data load.
  let pickConfig: InlinePickConfig | null = null;
  if (firstPick) {
    const options: Record<number, InlinePickOption> = {};
    for (const p of [...inRange, ...prospectsByNeed.flatMap((s) => s.prospects)]) {
      options[p.pid] ??= inlinePickOption(data, firstPick.pick, needs, p);
    }
    const ai = projected?.prospect;
    pickConfig = {
      team: { name: team.name, abbrev: team.abbrev, slug, color: team.colors[0] ?? '#334155' },
      pickNo: firstPick.pick,
      aiPick: ai ? { pid: ai.pid, name: prospectName(ai), pos: ai.pos, college: ai.college, rank: ai.rank } : null,
      options,
      teamPickCount: picks.length,
      runGmHref: gameHref(team),
    };
  }
  const pickSlot = (id: string) => (pickConfig ? id : undefined);

  const pageUrl = `${BASE_URL}${BOARD_PATH}/${slug}`;
  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'BS Football', item: BASE_URL },
          { '@type': 'ListItem', position: 2, name: `${data.draftYear} NFL Draft Big Board`, item: `${BASE_URL}${BOARD_PATH}` },
          { '@type': 'ListItem', position: 3, name: `${name} ${data.draftYear} Mock Draft`, item: pageUrl },
        ],
      },
      {
        '@type': 'ItemList',
        name: `${name} ${data.draftYear} Mock Draft`,
        url: pageUrl,
        numberOfItems: picks.length,
        itemListOrder: 'https://schema.org/ItemListOrderAscending',
        itemListElement: picks.map((slot, i) => {
          const mocked = mockByPick.get(slot.pick);
          return {
            '@type': 'ListItem',
            position: i + 1,
            name: mocked
              ? `Round ${slot.round}, pick ${slot.pick}: ${prospectName(mocked.prospect)}, ${mocked.prospect.pos}, ${mocked.prospect.college}`
              : `Round ${slot.round}, pick ${slot.pick}`,
          };
        }),
      },
    ],
  };

  const heroColor = team.colors[0] ?? '#334155';

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-10">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }}
      />

      <Crumbs items={[{ label: `${data.draftYear} NFL Draft Big Board`, href: BOARD_PATH }, { label: team.name }]} />

      <MaybeInlinePick config={pickConfig}>
      <section className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
        <div className="flex items-center gap-4 px-5 py-5 sm:px-7 sm:py-6" style={{ backgroundColor: heroColor, color: textOn(heroColor) }}>
          <TeamBadge team={{ abbrev: team.abbrev, colors: team.colors, logo: team.imgURL }} size="lg" />
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wider opacity-80">
              {recordLabel(team)} · Week {data.currentWeek}{firstPick ? ` · first pick No. ${firstPick.pick}` : ''}
            </p>
            <h1 className="mt-1 text-2xl font-bold leading-tight sm:text-4xl">
              {name} {data.draftYear} Mock Draft
            </h1>
          </div>
        </div>
        <div className="px-5 py-5 sm:px-7 sm:py-6">
      <p className="text-lg text-gray-700 leading-relaxed max-w-3xl">
        The {team.name} are {recordLabel(team)} through Week {data.currentWeek} of the {data.season} season (as of{' '}
        {asOfLabel(data.asOf)}).{' '}
        {firstPick && firstPick.round === 1 ? (
          <>If the season ended today, their first pick would be No. {firstPick.pick} overall.</>
        ) : firstPick ? (
          <>
            They don&apos;t own a 1st-round pick
            {firstRoundTradedTo && (
              <>
                {' '}
                (it belongs to the {fullName(teamsById.get(firstRoundTradedTo.tid) ?? team)}, at No. {firstRoundTradedTo.pick})
              </>
            )}
            , so their first selection is No. {firstPick.pick}, in round {firstPick.round}.
          </>
        ) : (
          <>They don&apos;t currently own a pick in the {data.draftYear} draft.</>
        )}{' '}
        {projected && (
          <>
            In our AI mock they take <strong>{prospectName(projected.prospect)}</strong>, {projected.prospect.pos} from{' '}
            {projected.prospect.college}, with that pick.
          </>
        )}
      </p>
      {pickConfig && firstPick && heroChips.length > 0 && (
        <div className="mt-5 rounded-lg border border-gray-200 bg-gray-50 px-3 py-3 sm:px-4">
          <p className="text-sm font-bold text-gray-900">
            Make the {team.name}&apos; No. {firstPick.pick} pick
          </p>
          <ul className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {heroChips.map((p) => (
              <li key={p.pid}>
                <Link
                  href={draftHref(team, p)}
                  prefetch={false}
                  data-inline-pick={p.pid}
                  data-inline-slot="hero"
                  className="flex h-full flex-col rounded-lg border border-gray-200 bg-white px-3 py-2 shadow-sm transition-colors hover:border-blue-500 hover:bg-blue-50"
                >
                  <span className="truncate text-sm font-semibold text-gray-900">{prospectName(p)}</span>
                  <span className="truncate text-xs text-gray-500">
                    {p.pos} · {p.college} · #{p.rank}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <InlinePickSlot id="hero" />
        </div>
      )}
      <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3">
        <CtaButton team={team} place="top" />
        <Link
          href={gameHref(team)}
          prefetch={false}
          data-track="Play as GM (top)"
          className="text-sm font-semibold text-blue-600 hover:underline"
        >
          or run the {team.name} as GM →
        </Link>
      </div>
        </div>
      </section>

      <section className="mt-10">
        <h2 className="text-2xl font-bold text-gray-900 mb-1">
          {team.name} {data.draftYear} draft picks
        </h2>
        <p className="text-sm text-gray-500 mb-4">
          All 7 rounds, in the order as of Week {data.currentWeek}, with the pick our AI makes in each slot.{' '}
          <Link href={`/mock-draft?${mockQuery}`} prefetch={false} className="text-blue-600 hover:underline">
            See the full {mock.picks.length}-pick mock
          </Link>
          .
        </p>
        {firstPick?.round !== 1 && (
          <p className="mb-3 inline-block rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900">
            No 1st-round pick
          </p>
        )}
        <div className="relative rounded-xl border border-gray-200 bg-white shadow-sm overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-gray-50 text-xs uppercase tracking-wide text-gray-500">
              <tr>
                <th scope="col" className="px-3 py-2">Round</th>
                <th scope="col" className="px-3 py-2">Pick</th>
                <th scope="col" className="px-3 py-2">Our mock pick</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 text-gray-700">
              {picks.map((slot) => {
                const via = slot.originalTid !== slot.tid ? teamsById.get(slot.originalTid) : undefined;
                return (
                  <tr key={slot.pick}>
                    <td className="px-3 py-2"><Tag>R{slot.round}</Tag></td>
                    <td className="px-3 py-2 tabular-nums whitespace-nowrap">
                      No. {slot.pick}
                      {via && <span className="text-gray-500"> (via {via.abbrev})</span>}
                    </td>
                    <td className="px-3 py-2">
                      <MockPickCell pick={mockByPick.get(slot.pick)} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {tradedAway.length > 0 && (
          <p className="text-sm text-gray-600 mt-3">
            Traded away:{' '}
            {tradedAway
              .map((slot) => `round ${slot.round} (No. ${slot.pick}, now ${teamsById.get(slot.tid)?.abbrev ?? '?'})`)
              .join(', ')}
            .
          </p>
        )}
      </section>

      <section className="mt-6 rounded-xl border border-gray-200 bg-white px-5 py-5 shadow-sm">
        <h2 className="text-2xl font-bold text-gray-900 mb-3">
          {team.name} team needs
        </h2>
        <div className="flex flex-wrap gap-1.5 mb-3" aria-label="Players on the roster by position">
          {strip.map((pos: Position) => (
            <span
              key={pos}
              title={`${team.countByPosition[pos] ?? 0} on the roster, minimum ${ROSTER_LIMITS[pos].min}`}
              className={`rounded-lg px-2.5 py-1.5 text-sm font-semibold tabular-nums ${
                needPositions.has(pos) ? 'bg-red-600 text-white' : 'bg-gray-100 text-gray-600'
              }`}
            >
              {pos} {team.countByPosition[pos] ?? 0}
            </span>
          ))}
        </div>
        {needs.length > 0 ? (
          <ul className="list-disc pl-5 text-gray-700 space-y-1">
            {needs.map((need) => (
              <li key={need.pos}>{needLabel(need, data.teams.length)}</li>
            ))}
          </ul>
        ) : (
          <p className="text-gray-700">
            No glaring holes: the {team.name}&apos; starters rank outside the league&apos;s bottom quarter at every
            position, so expect them to take the best player available.
          </p>
        )}
        <p className="text-xs text-gray-500 mt-2">
          Chips show players on the current roster at each position. Needs compare this roster&apos;s starters with the
          rest of the league. Kickers and punters aren&apos;t counted.
        </p>
      </section>

      {prospectsByNeed.length > 0 && (
        <section className="mt-10">
          <h2 className="text-2xl font-bold text-gray-900 mb-1">Top prospects at {team.name} need positions</h2>
          <p className="text-sm text-gray-500 mb-4">The highest-ranked players on our board at each position of need.</p>
          <div className="space-y-6">
            {prospectsByNeed.map(({ need, prospects }) => (
              <div key={need.pos}>
                <h3 className="text-lg font-bold text-gray-900 mb-2">{need.pos}</h3>
                <ProspectTable
                  prospects={prospects}
                  mockByPid={mockByPid}
                  teamsById={teamsById}
                  team={team}
                  slot={pickSlot(`need-${need.pos}`)}
                />
                <InlinePickSlot id={`need-${need.pos}`} />
              </div>
            ))}
          </div>
        </section>
      )}

      {firstPick && inRange.length > 0 && (
        <section className="mt-10">
          <h2 className="text-2xl font-bold text-gray-900 mb-1">Who could be there at No. {firstPick.pick}</h2>
          <p className="text-sm text-gray-500 mb-4">
            Prospects ranked near the {team.name}&apos; first pick on our {data.draftYear} big board. Hit Draft to take
            one at No. {firstPick.pick} and run the rest of the mock from there.
          </p>
          <ProspectTable prospects={inRange} mockByPid={mockByPid} teamsById={teamsById} team={team} slot={pickSlot('range')} />
          <InlinePickSlot id="range" />
        </section>
      )}
      </MaybeInlinePick>

      <div className="mt-10 rounded-xl bg-blue-600 p-6 text-white shadow-sm">
        <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-xl font-bold">Draft for the {team.name} yourself</h2>
            <p className="mt-1 text-blue-50">
              Make every {team.abbrev} pick against the AI, then see how your class grades out. It&apos;s free, with no login.
            </p>
          </div>
          <CtaButton team={team} place="bottom" />
        </div>
        <p className="mt-4 border-t border-white/20 pt-4 text-sm text-blue-50">
          Want more than the draft?{' '}
          <Link href={gameHref(team)} prefetch={false} data-track="Play as GM (bottom)" className="font-semibold text-white underline">
            Take over the {team.name} as GM
          </Link>{' '}
          from Week {data.currentWeek} of the real {data.season} season: trades, the cap, free agency and every game.
        </p>
      </div>

      <Panel title={`More on the ${team.name}`} className="mt-6">
        <ul className="divide-y divide-gray-100 text-sm">
          {[
            { href: `/predictions/${slug}`, label: `${name} playoff chances`, note: 'Playoff, division and Super Bowl odds, plus win chances for every remaining game' },
            { href: `/trade-machine/${slug}`, label: `${name} trade machine`, note: 'Their most valuable trade chips and what each pick is worth' },
            { href: `/rosters/2026/${team.abbrev.toLowerCase()}`, label: `${name} 2026 roster`, note: 'With BS Football ratings' },
          ].map((l) => (
            <li key={l.href}>
              <Link href={l.href} prefetch={false} className="group flex items-center justify-between gap-4 px-4 py-3 hover:bg-gray-50 sm:px-5">
                <span>
                  <span className="block font-semibold text-gray-900 group-hover:text-blue-600">{l.label}</span>
                  <span className="block text-gray-500">{l.note}</span>
                </span>
                <span className="text-gray-400" aria-hidden="true">→</span>
              </Link>
            </li>
          ))}
        </ul>
      </Panel>

      <Panel title={`${data.draftYear} mock drafts for every team`} className="mt-6">
        <ul className="grid grid-cols-2 gap-x-4 gap-y-2 px-4 py-4 text-sm sm:grid-cols-3 sm:px-5 md:grid-cols-4">
          {otherTeams.map((t) => (
            <li key={t.tid} className="flex items-center gap-2">
              <TeamBadge team={{ abbrev: t.abbrev, colors: t.colors, logo: t.imgURL }} />
              {t.tid === team.tid ? (
                <span className="font-bold text-gray-900">{t.name}</span>
              ) : (
                <Link href={`${BOARD_PATH}/${teamSlug(t)}`} prefetch={false} className="text-gray-800 hover:text-blue-600 hover:underline">
                  {t.name}
                </Link>
              )}
            </li>
          ))}
        </ul>
      </Panel>

      <TeamStickyCta href={mockHref(team)} teamName={team.name} />
    </div>
  );
}
