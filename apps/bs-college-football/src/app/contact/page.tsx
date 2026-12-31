import Link from 'next/link';
import type { Metadata } from 'next';
import { LegalPage } from '@/components/content/LegalPage';
import { APP_NAME, COMPANY_NAME, CONTACT_EMAIL, DISCORD_URL, FOOTBALL_URL, HOOPS_URL } from '@/lib/config';

export const metadata: Metadata = {
  title: 'Contact',
  description: `Get in touch with the ${APP_NAME} team by email or on Discord.`,
  alternates: { canonical: '/contact' },
};

export default function ContactPage() {
  return (
    <LegalPage title="Contact us">
      <p>We would like to hear from you, whether it is a bug, an idea, a question about how something works or plain feedback.</p>

      <h2>In the game</h2>
      <p>
        The <strong>Feedback</strong> button at the bottom right of every page is the quickest way to ask a question or report a
        problem. Common questions get an answer straight away, and everything you send reaches the people who build the game.
      </p>

      <h2>Email</h2>
      <p>
        For support, privacy requests or anything else, write to <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
      </p>

      <h2>Community</h2>
      <p>
        Join our <a href={DISCORD_URL} target="_blank" rel="noopener noreferrer">Discord</a> to talk recruiting with other
        players, report bugs and help decide what gets built next.
      </p>

      <h2>Premium and billing</h2>
      <p>
        Nothing is sold inside {APP_NAME}. Premium is a subscription bought on <a href={FOOTBALL_URL}>BS Football</a> or{' '}
        <a href={HOOPS_URL}>BS Hoops</a>, and it counts here too. To manage or cancel it, sign in on the game where you
        subscribed and open Settings, or email us with the address on your receipt.
      </p>

      <h2>Business and legal</h2>
      <p>
        {APP_NAME} is operated by <strong>{COMPANY_NAME}</strong>. See our <Link href="/privacy">Privacy Policy</Link> and{' '}
        <Link href="/terms">Terms of Service</Link>.
      </p>
    </LegalPage>
  );
}
