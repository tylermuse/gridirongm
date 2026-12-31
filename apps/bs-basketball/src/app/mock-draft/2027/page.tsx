import Link from 'next/link';
import type { Metadata } from 'next';
import { SITE } from '@/lib/content/rosters2026';
import { SHARE_IMAGE } from '@/lib/content/shareImage';
import { Breadcrumbs, ContentFrame, JsonLd, PlayCta, breadcrumbJsonLd } from '@/components/content/ContentBits';
import { DRAFT_YEAR, pickReason, prospectBy, teamBy } from '@/lib/mockDraft/build';
import { classText, oddsText, posText, prospectLine, sizeText, textOn } from '@/lib/mockDraft/format';
import { GROUP_LABEL, firstPickOdds } from '@/lib/mockDraft/lottery';
import { OBLIGATIONS, PICKS_READ, PICKS_TRADES_THROUGH } from '@/lib/mockDraft/picks2027';
import { BOARD, fmtDate, getMockDraft } from '@/lib/mockDraft/server';
import { DataSources, DISPLAY, Faq, H2, LotteryRules, PickBadge, TEXT_LINK, TeamGrid, faqJsonLd } from '../MockDraftBits';

/**
 * /mock-draft/2027: the hub. The house mock for all 60 picks in the projected
 * order, with a reason for every first-round pick, the lottery odds, the traded
 * picks and the board. Static; rebuilt with each deploy as the standings move.
 */

export const dynamic = 'force-static';

const URL = `${SITE}/mock-draft/${DRAFT_YEAR}`;
const TITLE = '2027 NBA Mock Draft: Full First Round & Lottery Odds';

const TH = 'px-3 py-2.5 text-left font-semibold whitespace-nowrap';
const TD = 'px-3 py-2.5 align-top';

export async function generateMetadata(): Promise<Metadata> {
  const data = await getMockDraft();
  const top = data.house.slice(0, 3).map(s => `${prospectBy(data, s.prospectId).name} to the ${teamBy(data, s.owner).name}`);
  const description = `2027 NBA mock draft with all 60 picks: ${top.join(', ')}, and a reason for every first-round pick. Projected order from the standings, the new 16-team lottery odds, traded picks and a big board of ${data.prospects.length} prospects.`;
  return {
    title: TITLE,
    description,
    keywords: ['2027 NBA mock draft', 'NBA mock draft 2027', '2027 NBA draft order', '2027 NBA draft lottery odds', '2027 NBA draft big board', '2027 NBA draft prospects'],
    alternates: { canonical: URL },
    openGraph: { title: TITLE, description, url: URL, type: 'article', images: [SHARE_IMAGE] },
    twitter: { card: 'summary_large_image', title: TITLE, description, images: [SHARE_IMAGE] },
  };
}

export default async function MockDraftHubPage() {
  const data = await getMockDraft();
  const through = fmtDate(data.resultsThrough);
  const roundOne = data.house.filter(s => s.round === 1);
  const roundTwo = data.house.filter(s => s.round === 2);
  const firstPick = roundOne[0];
  const firstTeam = teamBy(data, firstPick.owner);
  const firstPlayer = prospectBy(data, firstPick.prospectId);
  const topOfBoard = data.prospects[0];
  const three = data.field.lottery.find(t => t.balls === 3 && !t.barredFromFirst && !t.barredFromTopFive);
  const outlookBy = new Map(data.outlook.map(o => [o.abbrev, o]));
  const lotteryPick = new Map(data.projected.filter(p => p.pick <= data.field.lottery.length).map(p => [p.original, p.pick]));
  const lotteryRows = [...data.field.lottery].sort((a, b) => (lotteryPick.get(a.abbrev) ?? 99) - (lotteryPick.get(b.abbrev) ?? 99));

  const faq: [string, string][] = [
    [
      'Who is the projected No. 1 pick in the 2027 NBA draft?',
      `${topOfBoard.name}, a ${sizeText(topOfBoard)} ${posText(topOfBoard)} at ${topOfBoard.team}, is first on our consensus board, which combines ESPN's, Bleacher Report's and FanSided's December 2026 rankings. In this mock the ${firstTeam.fullName} pick first and take ${firstPlayer.name}.`,
    ],
    [
      'When is the 2027 NBA draft?',
      'The NBA has not announced the dates of the 2027 lottery or draft. In recent years the lottery has been held in May and the draft in late June.',
    ],
    [
      'How does the NBA draft lottery work in 2027?',
      `Sixteen teams are in it instead of 14, and the drawing sets all 16 picks. A team that misses the play-in gets three lottery balls, except the three worst records, which get two and cannot fall below No. 12. The No. 9 and No. 10 seeds get two balls and the losers of the 7-vs-8 play-in games get one.${three ? ` A three-ball team's chance at No. 1 is ${oddsText(firstPickOdds(data.field.lottery, three))} as the lottery field stands today.` : ''}`,
    ],
    [
      'Which teams cannot win the 2027 draft lottery?',
      "Washington's own pick cannot be No. 1, because it was No. 1 in 2026, and Utah's own pick cannot land in the top five, because it was in the top five in both 2025 and 2026. The rule against repeat high picks follows the pick, whoever holds it.",
    ],
    [
      'How does this mock draft choose each pick?',
      'Each team takes the best player left on the consensus board, tilted toward the positions where its real roster is weakest compared with the rest of the league. The tilt is small at the top of the draft and grows as the picks go on. Each pick goes to the team that really owns it, with protections and swap rights applied to the projected order.',
    ],
    [
      'How often is the mock draft updated?',
      `The order moves with the standings every time the site is rebuilt, at least weekly during the season. The prospects and the traded picks are hand-checked data, last read on ${fmtDate(`${BOARD.researched}T12:00:00Z`)}.`,
    ],
  ];

  return (
    <ContentFrame wide>
      <JsonLd data={{
        '@context': 'https://schema.org',
        '@type': 'ItemList',
        name: '2027 NBA mock draft: projected first round',
        url: URL,
        numberOfItems: roundOne.length,
        itemListOrder: 'https://schema.org/ItemListOrderAscending',
        itemListElement: roundOne.map(s => {
          const p = prospectBy(data, s.prospectId);
          const t = teamBy(data, s.owner);
          return { '@type': 'ListItem', position: s.pick, name: `${t.fullName}: ${p.name}, ${posText(p)}, ${p.team}`, url: `${SITE}/mock-draft/${DRAFT_YEAR}/${t.slug}` };
        }),
      }} />
      <JsonLd data={faqJsonLd(faq)} />
      <JsonLd data={breadcrumbJsonLd([
        { label: 'Home', url: `${SITE}/` },
        { label: 'Mock Draft Simulator', url: `${SITE}/mock-draft` },
        { label: '2027 NBA Mock Draft', url: URL },
      ])} />
      <Breadcrumbs items={[{ label: 'Home', href: '/' }, { label: 'Mock Draft Simulator', href: '/mock-draft' }, { label: '2027 NBA Mock Draft' }]} />

      <header className="mb-8 max-w-3xl">
        <h1 className="text-4xl sm:text-5xl font-black tracking-tight mb-3" style={DISPLAY}>2027 NBA Mock Draft</h1>
        <p className="text-[var(--text-sec)] text-lg leading-relaxed">
          All 60 picks, in the order the standings project through {through}. The {firstTeam.fullName} are projected to pick first and
          take {firstPlayer.name}. Every pick goes to the team that really owns it, and every first-round pick comes with the reason.
        </p>
        <div className="mt-4 flex flex-wrap gap-3">
          <Link href="/mock-draft" className="inline-block rounded-lg px-5 py-2.5 font-semibold text-white hover:brightness-95" style={{ background: 'var(--accent)' }}>
            Run your own mock draft →
          </Link>
          <a href="#big-board" className="inline-block rounded-lg border border-[var(--border)] bg-[var(--surface)] px-5 py-2.5 font-semibold hover:border-[var(--accent)]">
            Big board
          </a>
        </div>
      </header>

      <section className="mb-12">
        <h2 className={H2} style={DISPLAY}>First round: picks 1 to 30</h2>
        <ol className="space-y-3">
          {roundOne.map(s => {
            const p = prospectBy(data, s.prospectId);
            const t = teamBy(data, s.owner);
            const from = s.original !== s.owner ? teamBy(data, s.original) : null;
            return (
              <li key={s.pick} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
                <div className="flex items-start gap-3">
                  <PickBadge pick={s.pick} color={t.color} textColor={textOn(t.color)} />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-[var(--text-sec)]">
                      <Link href={`/mock-draft/${DRAFT_YEAR}/${t.slug}`} prefetch={false} className={TEXT_LINK}>{t.fullName}</Link>
                      {' '}({t.record}){from ? `, from the ${from.name}` : ''}
                    </p>
                    <h3 className="text-xl font-black leading-tight" style={DISPLAY}>{p.name}</h3>
                    <p className="text-sm text-[var(--text-sec)]">{prospectLine(p)}</p>
                    <p className="mt-2 leading-relaxed"><strong>Why:</strong> {pickReason(data, s)}</p>
                    <p className="mt-1 text-[15px] leading-relaxed text-[var(--text-sec)]">{p.note}</p>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      <section className="mb-12">
        <h2 className={H2} style={DISPLAY}>Second round: picks 31 to 60</h2>
        <div className="overflow-x-auto rounded-xl border border-[var(--border)]">
          <table className="w-full text-sm">
            <thead className="bg-[var(--muted)]">
              <tr>
                <th className={TH}>Pick</th>
                <th className={TH}>Team</th>
                <th className={TH}>Player</th>
                <th className={TH}>Pos</th>
                <th className={TH}>School or club</th>
              </tr>
            </thead>
            <tbody>
              {roundTwo.map(s => {
                const p = prospectBy(data, s.prospectId);
                const t = teamBy(data, s.owner);
                const from = s.original !== s.owner ? teamBy(data, s.original) : null;
                return (
                  <tr key={s.pick} className="border-t border-[var(--border)]">
                    <td className={`${TD} font-bold tabular-nums`}>{s.pick}</td>
                    <td className={TD}>
                      <Link href={`/mock-draft/${DRAFT_YEAR}/${t.slug}`} prefetch={false} className={TEXT_LINK}>{t.name}</Link>
                      {from && <span className="block text-xs text-[var(--text-sec)]">from the {from.name}</span>}
                    </td>
                    <td className={`${TD} font-semibold`}>{p.name}</td>
                    <td className={TD}>{posText(p)}</td>
                    <td className={TD}>{p.team}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="mb-12">
        <h2 className={H2} style={DISPLAY}>2027 NBA draft lottery odds</h2>
        <p className="mb-4 max-w-3xl leading-relaxed text-[var(--text-sec)]">
          The 16 teams in the lottery as the standings project today, in the order of the pick each can expect. The odds come from
          20,000 simulated drawings under the 2027 rules.
        </p>
        <div className="overflow-x-auto rounded-xl border border-[var(--border)]">
          <table className="w-full text-sm">
            <thead className="bg-[var(--muted)]">
              <tr>
                <th className={TH}>Team</th>
                <th className={TH}>Record</th>
                <th className={TH}>Lottery group</th>
                <th className={`${TH} text-right`}>Balls</th>
                <th className={`${TH} text-right`}>No. 1</th>
                <th className={`${TH} text-right`}>Top 3</th>
                <th className={`${TH} text-right`}>Top 5</th>
                <th className={`${TH} text-right`}>Avg pick</th>
                <th className={`${TH} text-right`}>Range</th>
              </tr>
            </thead>
            <tbody>
              {lotteryRows.map(lt => {
                const t = teamBy(data, lt.abbrev);
                const o = outlookBy.get(lt.abbrev)!;
                return (
                  <tr key={lt.abbrev} className="border-t border-[var(--border)]">
                    <td className={TD}>
                      <Link href={`/mock-draft/${DRAFT_YEAR}/${t.slug}`} prefetch={false} className={TEXT_LINK}>{t.fullName}</Link>
                      {lt.barredFromFirst && <span className="block text-xs text-[var(--text-sec)]">Own pick cannot be No. 1</span>}
                      {lt.barredFromTopFive && <span className="block text-xs text-[var(--text-sec)]">Own pick cannot be in the top five</span>}
                    </td>
                    <td className={`${TD} tabular-nums`}>{t.record}</td>
                    <td className={TD}>{GROUP_LABEL[lt.group]}</td>
                    <td className={`${TD} text-right tabular-nums`}>{lt.balls}</td>
                    <td className={`${TD} text-right font-bold tabular-nums`}>{oddsText(o.first)}</td>
                    <td className={`${TD} text-right tabular-nums`}>{oddsText(o.topThree)}</td>
                    <td className={`${TD} text-right tabular-nums`}>{oddsText(o.topFive)}</td>
                    <td className={`${TD} text-right tabular-nums`}>{o.averagePick.toFixed(1)}</td>
                    <td className={`${TD} text-right tabular-nums`}>{o.best} to {o.worst}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-[var(--text-sec)]">
          The odds are for the team whose record earned the pick. Several of these picks have been traded; each team&apos;s page says who makes it.
        </p>
      </section>

      <section className="mb-12">
        <h2 className={H2} style={DISPLAY}>How the 2027 draft order is set</h2>
        <LotteryRules field={data.field} />
      </section>

      <section className="mb-12">
        <h2 className={H2} style={DISPLAY}>Traded 2027 draft picks</h2>
        <p className="mb-4 max-w-3xl leading-relaxed text-[var(--text-sec)]">
          Every 2027 pick that is not simply its own team&apos;s. A pick that is not listed belongs to the team that earns it.
        </p>
        <div className="grid gap-8 md:grid-cols-2">
          {([1, 2] as const).map(round => (
            <div key={round}>
              <h3 className="mb-2 text-lg font-bold">{round === 1 ? 'First round' : 'Second round'}</h3>
              <ul className="list-disc space-y-2 pl-5 text-[15px] leading-relaxed">
                {OBLIGATIONS.filter(o => o.round === round).map(o => <li key={o.text}>{o.text}</li>)}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <section id="big-board" className="mb-12 scroll-mt-4">
        <h2 className={H2} style={DISPLAY}>2027 NBA draft big board: top {data.prospects.length} prospects</h2>
        <p className="mb-4 max-w-3xl leading-relaxed text-[var(--text-sec)]">
          The board the mock drafts from. Ages are as of {fmtDate(`${BOARD.researched}T12:00:00Z`)}.
        </p>
        <div className="overflow-x-auto rounded-xl border border-[var(--border)]">
          <table className="w-full text-sm">
            <thead className="bg-[var(--muted)]">
              <tr>
                <th className={`${TH} text-right`}>Rank</th>
                <th className={TH}>Player</th>
                <th className={TH}>Pos</th>
                <th className={TH}>School or club</th>
                <th className={TH}>Class</th>
                <th className={TH}>Size</th>
                <th className={`${TH} text-right`}>Age</th>
              </tr>
            </thead>
            <tbody>
              {data.prospects.map(p => (
                <tr key={p.id} className="border-t border-[var(--border)]">
                  <td className={`${TD} text-right font-bold tabular-nums`}>{p.rank}</td>
                  <td className={`${TD} font-semibold whitespace-nowrap`}>{p.name}</td>
                  <td className={TD}>{posText(p)}</td>
                  <td className={TD}>{p.team}</td>
                  <td className={TD}>{classText(p)}</td>
                  <td className={`${TD} whitespace-nowrap`}>{sizeText(p)}</td>
                  <td className={`${TD} text-right tabular-nums`}>{p.age != null ? p.age.toFixed(1) : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="mb-12">
        <h2 className={H2} style={DISPLAY}>Where the data comes from</h2>
        <DataSources
          standingsThrough={through}
          boardResearched={BOARD.researched}
          boardMethod={BOARD.method}
          boardSources={BOARD.sources}
          picksRead={PICKS_READ}
          picksThrough={PICKS_TRADES_THROUGH}
        />
      </section>

      <section className="mb-12">
        <h2 className={H2} style={DISPLAY}>2027 mock draft by team</h2>
        <TeamGrid teams={data.teams} note={t => t.record} />
      </section>

      <section className="max-w-3xl">
        <h2 className={H2} style={DISPLAY}>2027 NBA mock draft FAQ</h2>
        <Faq items={faq} />
      </section>

      <PlayCta
        title="Disagree with a pick?"
        body="Run the draft yourself: pick a team, draw the lottery and make every one of its picks while the other 29 teams draft around you."
        secondary={{ label: 'Open the mock draft simulator', href: '/mock-draft' }}
      />
    </ContentFrame>
  );
}
