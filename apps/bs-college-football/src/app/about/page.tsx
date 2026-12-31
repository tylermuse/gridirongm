import Link from 'next/link';
import type { Metadata } from 'next';
import { LegalPage } from '@/components/content/LegalPage';
import { APP_NAME, COMPANY_NAME, CONTACT_EMAIL, DISCORD_URL, FOOTBALL_URL, HOOPS_URL } from '@/lib/config';

export const metadata: Metadata = {
  title: 'About',
  description: `${APP_NAME} is a free college football GM simulator that runs in your browser: recruit, work the transfer portal, manage NIL money and chase a playoff with one of 138 real programs.`,
  alternates: { canonical: '/about' },
};

export default function AboutPage() {
  return (
    <LegalPage title={`About ${APP_NAME}`}>
      <p>
        <strong>{APP_NAME}</strong> is a free college football management game that runs in your browser. You take over one of
        138 real programs as its general manager and run it season after season.
      </p>

      <h2>What you do</h2>
      <ul>
        <li><strong>Recruit.</strong> A new class of about 3,200 high school prospects every year, with visits, offers and commitments that can flip until signing day.</li>
        <li><strong>Work the transfer portal.</strong> Ten days each winter to replace the players who left and add ones who can start.</li>
        <li><strong>Manage NIL money.</strong> A yearly budget to split between keeping players, the portal and recruits.</li>
        <li><strong>Run the staff and the depth chart.</strong> A head coach, two coordinators and seven position coaches work for you.</li>
        <li><strong>Play the season.</strong> Twelve games, conference championships, a Top 25, a playoff and bowl games. Sim a week in a click or watch your game live.</li>
        <li><strong>Send players to the pros.</strong> Every season ends with a draft class you can load into <a href={FOOTBALL_URL}>BS Football</a>.</li>
      </ul>

      <h2>Play now</h2>
      <p>
        There is no download and you do not need an account. <Link href="/#pick">Pick a program</Link> or{' '}
        <Link href="/programs">browse all 138</Link>. New to it? Start with <Link href="/blog/your-first-season">your first season</Link>.
      </p>

      <h2>Who makes it</h2>
      <p>
        {APP_NAME} is built by {COMPANY_NAME}, the team behind <a href={FOOTBALL_URL}>BS Football</a> and{' '}
        <a href={HOOPS_URL}>BS Hoops</a>. One account works across all three games. Ideas and bug reports come from players
        on <a href={DISCORD_URL} target="_blank" rel="noopener noreferrer">Discord</a> and through the Feedback button in the game.
        You can also reach us at <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
      </p>
      <p className="text-sm">
        {APP_NAME} is an independent simulation. It is not affiliated with or endorsed by the NCAA, any conference, any school
        or any player. Player ratings are made by the game, not taken from real life.
      </p>
    </LegalPage>
  );
}
