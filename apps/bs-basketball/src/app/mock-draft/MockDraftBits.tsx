import Link from 'next/link';
import type { MockTeam } from '@/lib/mockDraft/build';
import { firstPickOdds, type DraftField } from '@/lib/mockDraft/lottery';
import { NEED_LABEL, type NeedLevel } from '@/lib/mockDraft/needs';
import { PICKS_SOURCES } from '@/lib/mockDraft/picks2027';
import { oddsText } from '@/lib/mockDraft/format';

/**
 * Pieces the three mock draft page families share. No server-only imports and
 * no hooks, so the simulator (a client component) can use them too.
 */

export const H2 = 'text-2xl font-black mb-3';
export const DISPLAY: React.CSSProperties = { fontFamily: 'var(--font-display)' };
export const TEXT_LINK = 'font-semibold text-[var(--accent)] hover:underline';

export const LOTTERY_SOURCES = [
  { name: 'NBA: Board of Governors approves new draft lottery system', url: 'https://www.nba.com/news/nba-board-governors-approve-new-draft-lottery-system' },
  { name: 'NBA: draft lottery explainer', url: 'https://www.nba.com/news/nba-draft-lottery-explainer' },
  { name: 'Hoops Rumors: latest on the 3-2-1 lottery reform proposal', url: 'https://www.hoopsrumors.com/2026/05/latest-on-nbas-3-2-1-lottery-reform-proposal.html' },
];

const NEED_STYLE: Record<NeedLevel, React.CSSProperties> = {
  3: { background: 'var(--accent)', color: '#fff' },
  2: { background: 'color-mix(in srgb, var(--accent) 18%, transparent)', color: 'var(--foreground)' },
  1: { background: 'var(--muted)', color: 'var(--foreground)' },
  0: { background: 'transparent', color: 'var(--text-sec)', border: '1px solid var(--border)' },
};

export function NeedPill({ level, label }: { level: NeedLevel; label?: string }) {
  return (
    <span className="inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold" style={NEED_STYLE[level]}>
      {label ?? NEED_LABEL[level]}
    </span>
  );
}

/** A numbered pick badge in the team's colour. */
export function PickBadge({ pick, color, textColor }: { pick: number; color: string; textColor: string }) {
  return (
    <span
      className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-sm font-black tabular-nums"
      style={{ background: color, color: textColor, ...DISPLAY }}
    >
      {pick}
    </span>
  );
}

/** How the 2027 order is set, and the parts the league has not published. */
export function LotteryRules({ field }: { field: DraftField }) {
  const allowedBalls = field.lottery.filter(t => !t.barredFromFirst && !t.barredFromTopFive).reduce((sum, t) => sum + t.balls, 0);
  const barred = field.lottery.filter(t => t.barredFromFirst || t.barredFromTopFive);
  const three = field.lottery.find(t => t.balls === 3 && !t.barredFromFirst && !t.barredFromTopFive);
  return (
    <div className="max-w-3xl">
      <ol className="list-decimal space-y-2 pl-5 leading-relaxed">
        <li>
          <strong>Sixteen teams are in the lottery</strong>, up from 14: the 10 teams that miss both the playoffs and the play-in,
          the No. 9 and No. 10 seeds in each conference, and the loser of each conference&apos;s 7-vs-8 play-in game.
        </li>
        <li>
          <strong>Three, two or one lottery balls.</strong> A team that misses the play-in gets three, except the three worst
          records, which get two. The No. 9 and No. 10 seeds get two and the 7-vs-8 losers get one. That is 37 balls, so a
          team&apos;s chance at No. 1 is 8.1%, 5.4% or 2.7% before any team is ruled out.
        </li>
        <li>
          <strong>The lottery sets all 16 picks</strong>, not only the top four. A bottom-three team can fall no lower than No. 12.
        </li>
        <li>
          <strong>Picks 17 to 30</strong> go to the other 14 teams, worst record first.
        </li>
        <li>
          <strong>Round two:</strong> picks 31 to 46 are the lottery order in reverse, and picks 47 to 60 repeat the order of
          picks 17 to 30.
        </li>
        <li>
          <strong>No repeat winners.</strong> A team&apos;s own pick cannot be No. 1 two years running, or in the top five three years
          running, whoever holds it. In 2027 that keeps Washington&apos;s pick out of No. 1 (it was No. 1 in 2026) and Utah&apos;s
          out of the top five (No. 5 in 2025, No. 2 in 2026).
          {barred.length > 0 && three && (
            <> With {barred.length === 1 ? 'that team' : 'those teams'} in the projected lottery, {allowedBalls} balls can win it, so
            a three-ball team&apos;s chance at No. 1 is {oddsText(firstPickOdds(field.lottery, three))}.</>
          )}
        </li>
      </ol>
      <h3 className="mt-6 mb-2 text-lg font-bold">What the league has not published, and what we assume</h3>
      <ul className="list-disc space-y-2 pl-5 leading-relaxed text-[var(--text-sec)]">
        <li>
          <strong className="text-[var(--foreground)]">The drawing.</strong> The NBA has published the odds but not the procedure. We
          draw each pick from No. 1 down, weighted by balls, which reproduces the league&apos;s own odds table.
        </li>
        <li>
          <strong className="text-[var(--foreground)]">A restricted team drawn too high.</strong> It has been reported, not announced,
          that the team moves down to the first pick it may have: No. 2 for Washington, No. 6 for Utah.
        </li>
        <li>
          <strong className="text-[var(--foreground)]">The play-in.</strong> It has not been played, so the projected No. 8 seed in each
          conference stands in for the loser of the 7-vs-8 game.
        </li>
        <li>
          <strong className="text-[var(--foreground)]">Ties.</strong> The league breaks ties in record with a drawing. We break them by
          projected record.
        </li>
        <li>
          <strong className="text-[var(--foreground)]">Dates.</strong> The NBA has not announced the date of the 2027 lottery or draft.
        </li>
      </ul>
      <p className="mt-3 text-sm text-[var(--text-sec)]">
        Rules from{' '}
        {LOTTERY_SOURCES.map((s, i) => (
          <span key={s.url}>
            {i > 0 ? (i === LOTTERY_SOURCES.length - 1 ? ' and ' : ', ') : ''}
            <a href={s.url} target="_blank" rel="noopener noreferrer" className={TEXT_LINK}>{s.name}</a>
          </span>
        ))}
        .
      </p>
    </div>
  );
}

export interface BoardSourceLink { name: string; author: string; date: string; url: string }

const shortDate = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' });

/** Where each part of the mock comes from, and when it was last read. */
export function DataSources({
  standingsThrough, boardResearched, boardMethod, boardSources, picksRead, picksThrough,
}: {
  standingsThrough: string;
  boardResearched: string;
  boardMethod: string;
  boardSources: BoardSourceLink[];
  picksRead: string;
  picksThrough: string;
}) {
  return (
    <div className="max-w-3xl space-y-3 text-[15px] leading-relaxed">
      <p>
        <strong>Draft order.</strong> Projected from the standings through {standingsThrough} and the rest of the season as simulated
        for our <Link href="/predictions" className={TEXT_LINK}>NBA playoff odds</Link>. It moves every time the site is rebuilt.
      </p>
      <p>
        <strong>Traded picks.</strong> All 60 picks carry their real owner, protections and swap rights, read on {shortDate(picksRead)}{' '}
        from{' '}
        {PICKS_SOURCES.map((s, i) => (
          <span key={s.url}>
            {i > 0 ? (i === PICKS_SOURCES.length - 1 ? ' and ' : ', ') : ''}
            <a href={s.url} target="_blank" rel="noopener noreferrer" className={TEXT_LINK}>{s.name}</a>
          </span>
        ))}
        , which agree on every pick. They cover trades through {shortDate(picksThrough)}; a later trade is not in here until the data is
        updated. A swap right is assumed to be used whenever it improves the holder&apos;s pick.
      </p>
      <p>
        <strong>Prospects.</strong> Hand-checked on {shortDate(boardResearched)}: school or club, size, age and this season&apos;s numbers
        from team and league pages, with scouting notes written from public coverage. {boardMethod}
      </p>
      <ul className="list-disc space-y-1 pl-5 text-[var(--text-sec)]">
        {boardSources.map(s => (
          <li key={s.url}>
            <a href={s.url} target="_blank" rel="noopener noreferrer" className={TEXT_LINK}>{s.name}</a> ({s.author}, {shortDate(s.date)})
          </li>
        ))}
      </ul>
      <p className="text-sm text-[var(--text-sec)]">
        A mock draft is a projection, not a prediction of what any front office will do. College players may also stay in school.
      </p>
    </div>
  );
}

/** Links to all 30 team mock draft pages. */
export function TeamGrid({ teams, current, note }: { teams: MockTeam[]; current?: string; note?: (t: MockTeam) => string }) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
      {teams.filter(t => t.abbrev !== current).map(t => (
        <Link
          key={t.abbrev}
          href={`/mock-draft/2027/${t.slug}`}
          prefetch={false}
          className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 transition-colors hover:border-[var(--accent)]"
        >
          <span className="block text-xs text-[var(--text-sec)]">{t.city}</span>
          <span className="block font-bold">{t.name}</span>
          {note && <span className="block text-xs text-[var(--text-sec)]">{note(t)}</span>}
        </Link>
      ))}
    </div>
  );
}

export function Faq({ items }: { items: [string, string][] }) {
  return (
    <div className="divide-y divide-[var(--border)] border-y border-[var(--border)]">
      {items.map(([q, a]) => (
        <div key={q} className="py-4">
          <h3 className="mb-1 font-bold">{q}</h3>
          <p className="leading-relaxed text-[var(--text-sec)]">{a}</p>
        </div>
      ))}
    </div>
  );
}

export function faqJsonLd(items: [string, string][]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: items.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
  };
}
