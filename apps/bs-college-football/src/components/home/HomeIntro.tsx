import Link from 'next/link';
import { JsonLd } from '@/components/content/ContentBits';
import { APP_NAME, COMPANY_NAME, siteUrl } from '@/lib/config';

/**
 * Server-rendered copy for the front page, below the program picker. It gives
 * "/" real text for search engines, the way HomeIntro does on BS Football
 * (whose front page ranks for "NFL GM simulator" and brings in most of its
 * search sign-ups). The term here is "college football GM simulator".
 *
 * Keep every line true of the shipped game: the help sheet
 * (src/lib/feedback/helpSheet.ts) is the reference.
 */

export const HOME_TITLE = `Free College Football GM Simulator | ${APP_NAME}`;
export const HOME_DESCRIPTION =
  'A free college football GM simulator in your browser. Take over one of 138 real programs, recruit, work the transfer portal and build a dynasty. No download.';

const FEATURES: [string, string][] = [
  ['138 real programs', 'Take over any program, from a national power to a school that expects six wins. Each starts from its real 2026 roster, conference and head coach. Player ratings are made by the game.'],
  ['Recruiting that fights back', 'About 3,200 high school prospects a class. Spend weekly points to scout, contact, offer, host visits and pitch, while rival programs chase the same players. Commitments can flip until signing day.'],
  ['The transfer portal', 'Ten days every winter. Some of your players leave, and you can offer up to 12 players at a time from every other roster.'],
  ['NIL money', 'A yearly budget from $1M to $18M, split between keeping your players, the portal and recruits. You set the split before week 1 and live with it.'],
  ['A full season', 'Twelve games, conference championships, a weekly Top 25, a playoff, bowl games and awards. Sim a week in a click, or watch your game live and call your offense\'s plays.'],
  ['A job to keep', 'Every school expects a number of wins. Miss badly three seasons running and you are fired. Beat expectations and a bigger school may offer you its job.'],
];

const FAQ: [string, string][] = [
  ['What is a college football GM simulator?', 'A game where you run a college football program instead of playing the downs. You recruit, work the transfer portal, manage NIL money, hire coaches and set the depth chart, and the games are simulated from the roster you built.'],
  [`Is ${APP_NAME} free?`, 'Yes. It is free to play in your browser, with no download, and you do not need an account to start. A free account adds cloud saves so you can play the same league on another device.'],
  ['Does it have real teams?', 'It has 138 college football programs under their real names and conferences, starting from their real 2026 rosters and head coaches. Player ratings are made by the game, and there are no school logos, mascot images or player photos.'],
  ['Can I watch or play the games?', 'Games are simulated. You can watch your regular-season games live, play by play, with an optional 3D view, and switch Live Coach on to call your offense\'s plays. Postseason games are simulated.'],
  ['Does it work on a phone?', 'Yes. It runs in any modern browser on a phone, tablet or computer.'],
  ['What happens to my players after college?', 'Every season ends with a draft class of the players who left for the pros. You can send that class to BS Football, our pro football GM game, and draft them there.'],
];

const pill = 'rounded-lg border px-4 py-2 text-sm font-semibold hover:bg-[var(--surface-2)]';
const border = { borderColor: 'var(--border)' };

export function HomeIntro() {
  return (
    <section className="home-intro mt-14 border-t pt-10" style={border}>
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': ['VideoGame', 'WebApplication'],
          name: APP_NAME,
          alternateName: `${APP_NAME} GM Simulator`,
          url: siteUrl('/'),
          description: HOME_DESCRIPTION,
          genre: ['Sports', 'Simulation', 'Sports management'],
          gamePlatform: ['Web browser', 'Desktop', 'Mobile'],
          applicationCategory: 'GameApplication',
          operatingSystem: 'Any (web browser)',
          offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
          publisher: { '@type': 'Organization', name: COMPANY_NAME },
        }}
      />
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'FAQPage',
          mainEntity: FAQ.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
        }}
      />

      <h2 className="text-2xl font-extrabold tracking-tight">A free college football GM simulator in your browser</h2>
      <p className="mt-3 max-w-3xl leading-relaxed text-[var(--text-sec)]">
        {APP_NAME} puts you in charge of a college football program as its general manager. You recruit high school
        prospects, work the transfer portal, split the NIL money, hire coaches and set the depth chart, then sim the
        season and find out how good a roster you built. It is free, it runs on a computer or a phone, and there is
        nothing to download.
      </p>

      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {FEATURES.map(([title, body]) => (
          <div key={title} className="rounded-xl border bg-[var(--surface)] p-4" style={border}>
            <h3 className="font-bold">{title}</h3>
            <p className="mt-1 text-sm leading-relaxed text-[var(--text-sec)]">{body}</p>
          </div>
        ))}
      </div>

      <h2 className="mt-10 text-xl font-extrabold tracking-tight">College football GM simulator FAQ</h2>
      <div className="mt-3 max-w-3xl divide-y border-y" style={border}>
        {FAQ.map(([q, a]) => (
          <div key={q} className="py-4" style={border}>
            <h3 className="font-semibold">{q}</h3>
            <p className="mt-1 text-sm leading-relaxed text-[var(--text-sec)]">{a}</p>
          </div>
        ))}
      </div>

      <h2 className="mt-10 text-xl font-extrabold tracking-tight">Learn the game</h2>
      <div className="mt-3 flex flex-wrap gap-3">
        <Link href="/blog/your-first-season" className={pill} style={border}>Your first season</Link>
        <Link href="/blog/how-recruiting-works" className={pill} style={border}>How recruiting works</Link>
        <Link href="/blog/how-the-transfer-portal-works" className={pill} style={border}>The transfer portal</Link>
        <Link href="/blog/nil-money-explained" className={pill} style={border}>NIL money</Link>
        <Link href="/programs" className={pill} style={border}>All 138 programs</Link>
        <Link href="/vs/ea-sports-college-football" className={pill} style={border}>Compared with EA Sports College Football</Link>
        <Link href="/best/college-football-sim-games" className={pill} style={border}>Best college football sim games</Link>
      </div>
    </section>
  );
}
