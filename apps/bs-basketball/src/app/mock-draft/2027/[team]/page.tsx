import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { SITE, getTeam2026 } from '@/lib/content/rosters2026';
import { SHARE_IMAGE } from '@/lib/content/shareImage';
import { Breadcrumbs, ContentFrame, JsonLd, PlayCta, breadcrumbJsonLd } from '@/components/content/ContentBits';
import { DRAFT_YEAR, pickReason, teamBy, teamView, type MockDraftData, type TeamDraftView } from '@/lib/mockDraft/build';
import { listText, oddsText, ordinal, posText, prospectLine, textOn } from '@/lib/mockDraft/format';
import { GROUP_LABEL } from '@/lib/mockDraft/lottery';
import { NEED_LABEL, POSITIONS, POS_LABEL, type DepthPlayer, type Pos } from '@/lib/mockDraft/needs';
import { getMockDraft } from '@/lib/mockDraft/server';
import { DISPLAY, Faq, H2, NeedPill, PickBadge, TEXT_LINK, TeamGrid, faqJsonLd } from '../../MockDraftBits';

/**
 * /mock-draft/2027/[team]: one team's 2027 draft. The picks it makes in the
 * projected order and who the house mock gives it, where its own picks go, its
 * lottery outlook and the roster needs the picks are tilted toward. The slug is
 * the lower-case abbreviation, as on /rosters/2026/[team].
 */

export const dynamic = 'force-static';
export const dynamicParams = false;

interface Props {
  params: Promise<{ team: string }>;
}

export async function generateStaticParams() {
  const data = await getMockDraft();
  return data.teams.map(t => ({ team: t.slug }));
}

async function load(slug: string): Promise<{ data: MockDraftData; view: TeamDraftView | undefined }> {
  const data = await getMockDraft();
  return { data, view: teamView(data, slug.toLowerCase()) };
}

const pickList = (view: TeamDraftView) => listText(view.picks.map(p => `No. ${p.pick}`));

function titleFor(view: TeamDraftView): string {
  return `${view.team.fullName} 2027 Mock Draft: Picks, Needs & Targets`;
}

function topNeeds(view: TeamDraftView): string[] {
  return view.needs.ordered.filter(n => n.level >= 2).slice(0, 2).map(n => POS_LABEL[n.pos].toLowerCase());
}

function descriptionFor(view: TeamDraftView): string {
  const { team, picks } = view;
  const needs = topNeeds(view);
  const needText = needs.length ? ` Biggest roster needs: ${listText(needs)}.` : '';
  if (picks.length === 0) {
    return `The ${team.fullName} (${team.record}) hold no pick in the 2027 NBA draft as the order projects today. Where their picks went, the protections that could bring one back, and their roster needs.${needText}`;
  }
  const first = picks[0];
  return `${team.fullName} 2027 mock draft: ${picks.length === 1 ? 'one pick' : `${picks.length} picks`} (${pickList(view)}) as the order projects, with ${first.selection.name} of ${first.selection.team} at No. ${first.pick}. Likely targets at each pick, lottery odds and where their traded picks go.${needText}`;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { view } = await load((await params).team);
  if (!view) return {};
  const title = titleFor(view);
  const description = descriptionFor(view);
  const url = `${SITE}/mock-draft/${DRAFT_YEAR}/${view.team.slug}`;
  const nick = view.team.name.toLowerCase();
  return {
    title,
    description,
    keywords: [`${nick} mock draft`, `${nick} 2027 mock draft`, `${nick} draft picks 2027`, `${nick} draft needs`, `${view.team.city.toLowerCase()} ${nick} 2027 nba draft`],
    alternates: { canonical: url },
    openGraph: { title, description, url, type: 'article', images: [SHARE_IMAGE] },
    twitter: { card: 'summary_large_image', title, description, images: [SHARE_IMAGE] },
  };
}

function StatCard({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
      <div className="text-xs uppercase tracking-wide text-[var(--text-sec)]">{label}</div>
      <div className="text-2xl font-black tabular-nums" style={DISPLAY}>{value}</div>
      {sub && <div className="text-xs text-[var(--text-sec)]">{sub}</div>}
    </div>
  );
}

const TH = 'px-3 py-2.5 text-left font-semibold whitespace-nowrap';
const TD = 'px-3 py-2.5 align-top';

export default async function TeamMockDraftPage({ params }: Props) {
  const { data, view } = await load((await params).team);
  if (!view) notFound();

  const { team, picks, lottery, needs } = view;
  const { name, fullName } = team;
  const url = `${SITE}/mock-draft/${DRAFT_YEAR}/${team.slug}`;
  const own = data.projected.filter(p => p.original === team.abbrev);
  const ownFirst = own.find(p => p.round === 1);
  const needed = topNeeds(view);

  // Link roster players to their pages where the roster file has them.
  const roster = getTeam2026(team.slug);
  const playerSlug = new Map((roster?.players ?? []).map(p => [p.name, p.slug]));
  const player = (p: DepthPlayer | null, pos: Pos) => {
    if (!p) return <span className="text-[var(--text-sec)]">Nobody</span>;
    const slug = playerSlug.get(p.name);
    return (
      <>
        {slug
          ? <Link href={`/rosters/2026/players/${slug}`} prefetch={false} className={TEXT_LINK}>{p.name}</Link>
          : <span className="font-semibold">{p.name}</span>}
        <span className="block text-xs text-[var(--text-sec)]">
          {p.ovr} overall, age {p.age}{p.listed !== pos ? `, listed at ${p.listed}` : ''}
        </span>
      </>
    );
  };

  const lead = picks.length
    ? `The ${name} (${team.record}) make ${picks.length === 1 ? 'one pick' : `${picks.length} picks`} in the 2027 NBA draft as the order projects today: ${pickList(view)}. In our mock they take ${picks[0].selection.name}, ${picks[0].selection.team}, at No. ${picks[0].pick}.`
    : `The ${name} (${team.record}) do not hold a pick in the 2027 NBA draft as the order projects today. Both of their own picks belong to other teams.`;

  const faq: [string, string][] = [
    [
      `What picks do the ${name} have in the 2027 NBA draft?`,
      picks.length
        ? `As the order projects today, the ${name} make ${picks.length === 1 ? 'one pick' : `${picks.length} picks`}: ${listText(picks.map(p => `No. ${p.pick} in round ${p.round}${p.original !== team.abbrev ? ` (from the ${teamBy(data, p.original).name})` : ''}`))}. The exact numbers depend on the final standings and the lottery drawing.`
        : `None, as the order projects today. ${view.obligations.map(o => o.text).join(' ')}`,
    ],
    picks.length
      ? [
          `Who do the ${name} take in this mock draft?`,
          `${listText(picks.map(p => `${p.selection.name} (${posText(p.selection)}, ${p.selection.team}) at No. ${p.pick}`))}. ${pickReason(data, data.house.find(s => s.pick === picks[0].pick)!)}`,
        ]
      : [
          `Could the ${name} still end up with a 2027 pick?`,
          'Only if a protection keeps one of their picks at home after the lottery, or if they trade for one. The list of trades and protections on this page says what each pick needs to stay.',
        ],
    [
      `What do the ${name} need most in the draft?`,
      needed.length
        ? `${listText(needed.map(n => n[0].toUpperCase() + n.slice(1)))}. That is where their roster is weakest compared with the rest of the league, by the overall ratings of the starter and first backup at each position.`
        : `Nothing stands out: their roster ranks in the top half of the league at every position, so the mock gives them the best player available.`,
    ],
    lottery
      ? [
          `What are the chances the ${name} pick lands No. 1?`,
          lottery.barredFromFirst
            ? `None. Their own pick was No. 1 in 2026, and the same pick cannot be first two years running. It can land anywhere from No. ${lottery.best} to No. ${lottery.worst}, and No. ${lottery.averagePick.toFixed(1)} on average.`
            : lottery.barredFromTopFive
              ? `None. Their own pick was in the top five in both 2025 and 2026, so it cannot land there a third year running. It can land anywhere from No. ${lottery.best} to No. ${lottery.worst}, and No. ${lottery.averagePick.toFixed(1)} on average.`
              : `${oddsText(lottery.first)} as the lottery field stands today, with ${lottery.balls} of the lottery balls (${GROUP_LABEL[lottery.group].toLowerCase()}). The pick lands in the top three in ${oddsText(lottery.topThree)} of drawings and No. ${lottery.averagePick.toFixed(1)} on average.`,
        ]
      : [
          `Are the ${name} in the 2027 draft lottery?`,
          `Not as the standings project today: they are on course for a top-seven finish in the ${team.conference}${ownFirst ? `, which puts their own first-round pick at No. ${ownFirst.pick}` : ''}. The No. 9 and No. 10 seeds and the losers of the 7-vs-8 play-in games are lottery teams under the 2027 rules.`,
        ],
  ];

  return (
    <ContentFrame wide>
      <JsonLd data={faqJsonLd(faq)} />
      <JsonLd data={breadcrumbJsonLd([
        { label: 'Home', url: `${SITE}/` },
        { label: 'Mock Draft Simulator', url: `${SITE}/mock-draft` },
        { label: '2027 NBA Mock Draft', url: `${SITE}/mock-draft/${DRAFT_YEAR}` },
        { label: fullName, url },
      ])} />
      <Breadcrumbs items={[
        { label: 'Home', href: '/' },
        { label: 'Mock Draft Simulator', href: '/mock-draft' },
        { label: '2027 NBA Mock Draft', href: `/mock-draft/${DRAFT_YEAR}` },
        { label: fullName },
      ]} />

      <header className="mb-6 max-w-3xl">
        <h1 className="text-4xl sm:text-5xl font-black tracking-tight mb-3" style={DISPLAY}>{fullName} 2027 Mock Draft</h1>
        <p className="text-[var(--text-sec)] text-lg leading-relaxed">{lead}</p>
        <div className="mt-4 flex flex-wrap gap-3">
          <Link
            href={`/mock-draft?team=${team.slug}`}
            prefetch={false}
            className="inline-block rounded-lg px-5 py-2.5 font-semibold hover:brightness-110"
            style={{ background: team.color, color: textOn(team.color) }}
          >
            Draft for the {name} →
          </Link>
          <Link href={`/mock-draft/${DRAFT_YEAR}`} className="inline-block rounded-lg border border-[var(--border)] bg-[var(--surface)] px-5 py-2.5 font-semibold hover:border-[var(--accent)]">
            Full 2027 mock draft
          </Link>
        </div>
      </header>

      <section className="mb-10 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Record" value={team.record} sub={`Projected ${team.projectedWins.toFixed(1)} wins`} />
        <StatCard label="Picks in this mock" value={picks.length ? picks.map(p => p.pick).join(', ') : 'None'} sub={picks.length ? 'As the order projects today' : 'Both own picks are traded'} />
        <StatCard
          label="No. 1 pick odds"
          value={lottery ? oddsText(lottery.first) : 'Not in the lottery'}
          sub={lottery ? `${lottery.balls} lottery ${lottery.balls === 1 ? 'ball' : 'balls'}, for the pick their record earns` : `${team.playoffs.toFixed(0)}% to make the playoffs`}
        />
        <StatCard label="Biggest need" value={needs.ordered[0].level >= 2 ? POS_LABEL[needs.ordered[0].pos] : 'None'} sub={needs.ordered[0].level >= 2 ? `${ordinal(needs.ordered[0].leagueRank)} of 30 at the position` : 'Top half of the league everywhere'} />
      </section>

      <section className="mb-10">
        <h2 className={H2} style={DISPLAY}>{name} picks in the 2027 mock draft</h2>
        {picks.length === 0 ? (
          <p className="max-w-3xl leading-relaxed">
            None as the order projects today. The trades below say where both of their picks go and what it would take for one to stay.
          </p>
        ) : (
          <ol className="space-y-3">
            {picks.map(p => {
              const from = p.original !== team.abbrev ? teamBy(data, p.original) : null;
              const sel = data.house.find(s => s.pick === p.pick)!;
              const others = p.targets.filter(t => t.id !== p.selection.id).slice(0, 4);
              return (
                <li key={p.pick} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
                  <div className="flex items-start gap-3">
                    <PickBadge pick={p.pick} color={team.color} textColor={textOn(team.color)} />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm text-[var(--text-sec)]">Round {p.round}, pick No. {p.pick}{from ? `, from the ${from.name}` : ''}</p>
                      <h3 className="text-xl font-black leading-tight" style={DISPLAY}>{p.selection.name}</h3>
                      <p className="text-sm text-[var(--text-sec)]">{prospectLine(p.selection)}</p>
                      <p className="mt-2 leading-relaxed"><strong>Why:</strong> {pickReason(data, sel)}</p>
                      <p className="mt-1 text-[15px] leading-relaxed text-[var(--text-sec)]">{p.selection.note}</p>
                      {p.selection.stats && <p className="mt-1 text-sm text-[var(--text-sec)]"><strong className="text-[var(--foreground)]">This season:</strong> {p.selection.stats}</p>}
                      {others.length > 0 && (
                        <div className="mt-3 border-t border-[var(--border)] pt-3">
                          <p className="mb-1.5 text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]">Other targets at No. {p.pick}</p>
                          <ul className="space-y-1.5 text-sm">
                            {others.map(t => {
                              const level = needs.byPos[t.pos].level;
                              return (
                                <li key={t.id} className="flex flex-wrap items-baseline gap-x-2">
                                  <span className="font-semibold">{t.name}</span>
                                  <span className="text-[var(--text-sec)]">{posText(t)}, {t.team}, No. {t.rank} on the board</span>
                                  {level >= 2 && <NeedPill level={level} />}
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
        {picks.length > 0 && (
          <p className="mt-2 text-xs text-[var(--text-sec)]">
            Targets are players still on the board at that pick in our mock, ordered by how well they fit the {name}.
          </p>
        )}
      </section>

      <section className="mb-10 max-w-3xl">
        <h2 className={H2} style={DISPLAY}>Where the {name} own picks go</h2>
        <ul className="list-disc space-y-2 pl-5 leading-relaxed">
          {own.map(p => {
            const owner = teamBy(data, p.owner);
            return (
              <li key={p.pick}>
                <strong>{p.round === 1 ? 'First round' : 'Second round'}:</strong> projected at No. {p.pick}.{' '}
                {p.owner === team.abbrev ? (
                  <>The {name} make this pick.</>
                ) : (
                  <>
                    The <Link href={`/mock-draft/${DRAFT_YEAR}/${owner.slug}`} prefetch={false} className={TEXT_LINK}>{owner.fullName}</Link> make this pick.
                  </>
                )}
              </li>
            );
          })}
        </ul>
        {view.obligations.length > 0 ? (
          <>
            <h3 className="mt-5 mb-2 text-lg font-bold">Trades and protections that involve the {name}</h3>
            <ul className="list-disc space-y-2 pl-5 text-[15px] leading-relaxed text-[var(--text-sec)]">
              {view.obligations.map(o => <li key={o.text}>{o.text}</li>)}
            </ul>
          </>
        ) : (
          <p className="mt-3 leading-relaxed text-[var(--text-sec)]">No 2027 pick of theirs has been traded, and they hold no other team&apos;s 2027 pick.</p>
        )}
        <p className="mt-3 text-sm text-[var(--text-sec)]">
          Sources and the date they were read are on the <Link href={`/mock-draft/${DRAFT_YEAR}`} className={TEXT_LINK}>2027 NBA mock draft</Link> page.
        </p>
      </section>

      <section className="mb-10 max-w-3xl">
        <h2 className={H2} style={DISPLAY}>{name} lottery outlook</h2>
        {lottery ? (
          <>
            <p className="leading-relaxed">
              The {name} are in the 16-team lottery as the standings project: {GROUP_LABEL[lottery.group].toLowerCase()}, which is worth{' '}
              {lottery.balls} lottery {lottery.balls === 1 ? 'ball' : 'balls'}.{' '}
              {lottery.barredFromFirst && 'Their own pick was No. 1 in 2026, so it cannot be No. 1 again in 2027. '}
              {lottery.barredFromTopFive && 'Their own pick was in the top five in 2025 and 2026, so it cannot land in the top five in 2027. '}
              {ownFirst && ownFirst.owner !== team.abbrev && `These are the odds for the pick their record earns, which the ${teamBy(data, ownFirst.owner).name} are projected to make.`}
            </p>
            <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
              {([
                ['No. 1 pick', oddsText(lottery.first)],
                ['Top three', oddsText(lottery.topThree)],
                ['Top five', oddsText(lottery.topFive)],
                ['Top ten', oddsText(lottery.topTen)],
                ['Average pick', lottery.averagePick.toFixed(1)],
                ['Possible range', `No. ${lottery.best} to ${lottery.worst}`],
              ] as const).map(([label, value]) => (
                <div key={label} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
                  <dt className="text-xs text-[var(--text-sec)]">{label}</dt>
                  <dd className="text-xl font-black tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-2 text-xs text-[var(--text-sec)]">From 20,000 simulated drawings under the 2027 lottery rules.</p>
          </>
        ) : (
          <p className="leading-relaxed">
            The {name} are not a lottery team as the standings project: they are on course for a top-seven finish in the {team.conference},
            with a {team.playoffs.toFixed(0)}% chance of making the playoffs.{ownFirst ? ` Their own first-round pick projects at No. ${ownFirst.pick}.` : ''}{' '}
            See their <Link href={`/predictions/${team.slug}`} prefetch={false} className={TEXT_LINK}>playoff odds</Link>.
          </p>
        )}
      </section>

      <section className="mb-10">
        <h2 className={H2} style={DISPLAY}>{name} roster needs</h2>
        <p className="mb-4 max-w-3xl leading-relaxed text-[var(--text-sec)]">
          Read from their real 2026-27 roster: the starter and first backup at each position, ranked against the other 29 teams. A
          starter who is 32 or older raises the need by a step. Where the roster lists nobody else at a position, the best
          reserve from the position next to it is shown as the backup.
        </p>
        <div className="overflow-x-auto rounded-xl border border-[var(--border)]">
          <table className="w-full text-sm">
            <thead className="bg-[var(--muted)]">
              <tr>
                <th className={TH}>Position</th>
                <th className={TH}>Need</th>
                <th className={TH}>Starter</th>
                <th className={TH}>First backup</th>
                <th className={`${TH} text-right`}>League rank</th>
              </tr>
            </thead>
            <tbody>
              {POSITIONS.map(pos => {
                const n = needs.byPos[pos];
                return (
                  <tr key={pos} className="border-t border-[var(--border)]">
                    <td className={`${TD} font-semibold whitespace-nowrap`}>{POS_LABEL[pos]}</td>
                    <td className={TD}><NeedPill level={n.level} label={`${NEED_LABEL[n.level]}${n.aging ? ' (aging starter)' : ''}`} /></td>
                    <td className={TD}>{player(n.starter, pos)}</td>
                    <td className={TD}>{player(n.backup, pos)}</td>
                    <td className={`${TD} text-right tabular-nums whitespace-nowrap`}>{ordinal(n.leagueRank)} of 30</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <PlayCta
        title={`Make the ${name} picks yourself`}
        body={`Open the simulator as the ${name}, draw the lottery and draft against the other 29 teams. Then run the franchise for real in BS Hoops, free in your browser.`}
        secondary={{ label: `Draft for the ${name}`, href: `/mock-draft?team=${team.slug}` }}
      />

      <section className="mt-10">
        <h2 className="text-sm font-bold uppercase tracking-wider text-[var(--text-sec)] mb-3">More on the {name}</h2>
        <div className="grid gap-2 sm:grid-cols-3">
          {[
            { href: `/rosters/2026/${team.slug}`, label: `${fullName} 2026-27 roster`, note: 'Ratings, contracts, payroll and cap outlook' },
            { href: `/trade-machine/${team.slug}`, label: `${fullName} trade machine`, note: 'Their trade assets, picks and salary matching' },
            { href: `/predictions/${team.slug}`, label: `${fullName} playoff odds`, note: 'Playoff, play-in and title chances' },
          ].map(l => (
            <Link key={l.href} href={l.href} prefetch={false} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 hover:border-[var(--accent)] transition-colors">
              <span className="block font-bold">{l.label}</span>
              <span className="block text-sm text-[var(--text-sec)]">{l.note}</span>
            </Link>
          ))}
        </div>
      </section>

      <section className="mt-10 max-w-3xl">
        <h2 className={H2} style={DISPLAY}>{name} 2027 draft FAQ</h2>
        <Faq items={faq} />
      </section>

      <section className="mt-10">
        <h2 className="text-sm font-bold uppercase tracking-wider text-[var(--text-sec)] mb-3">2027 mock draft for every team</h2>
        <TeamGrid teams={data.teams} current={team.abbrev} />
      </section>
    </ContentFrame>
  );
}
