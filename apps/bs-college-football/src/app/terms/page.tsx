import Link from 'next/link';
import type { Metadata } from 'next';
import { LegalPage } from '@/components/content/LegalPage';
import { APP_NAME, COMPANY_NAME, COMPANY_STATE, CONTACT_EMAIL, SITE_URL } from '@/lib/config';

export const metadata: Metadata = {
  title: 'Terms of Service',
  description: `The terms for using ${APP_NAME}, a free browser-based college football management game.`,
  alternates: { canonical: '/terms' },
};

const LAST_UPDATED = 'December 30, 2026';
const HOST = SITE_URL.replace(/^https?:\/\//, '').replace(/\/+$/, '');

export default function TermsPage() {
  return (
    <LegalPage title="Terms of Service" updated={LAST_UPDATED}>
      <p>
        These Terms of Service (&ldquo;Terms&rdquo;) govern your use of <strong>{HOST}</strong> and the {APP_NAME} game
        (the &ldquo;Service&rdquo;), operated by {COMPANY_NAME} (&ldquo;we,&rdquo; &ldquo;us,&rdquo; or &ldquo;our&rdquo;).
        By using the Service, you agree to these Terms. If you do not agree, please do not use the Service.
      </p>

      <h2>The Service</h2>
      <p>
        {APP_NAME} is a browser-based college football management simulation. Its seasons, results, ratings and related
        content are simulation and fiction. School and player names are used for identification only. {APP_NAME} is an
        independent product and is not affiliated with, endorsed by or sponsored by the NCAA, any conference, any
        university, any player or any other football game.
      </p>

      <h2>Accounts</h2>
      <p>
        An account is optional. If you create one, you are responsible for your login credentials and all activity under
        your account, and you must be at least 13 years old. One account works across {APP_NAME}, BS Football and BS
        Hoops.
      </p>

      <h2>Premium</h2>
      <p>
        The game is free and nothing is sold inside it. A Premium subscription bought on BS Football or BS Hoops also
        unlocks Premium features here, and is governed by the terms of the site where you bought it.
      </p>

      <h2>Acceptable Use</h2>
      <p>You agree not to:</p>
      <ul>
        <li>Reverse engineer, scrape or attempt to disrupt or gain unauthorized access to the Service.</li>
        <li>Use the Service for any unlawful purpose or in violation of these Terms.</li>
        <li>Resell, redistribute or commercially exploit the Service without our written permission.</li>
      </ul>

      <h2>Intellectual Property</h2>
      <p>
        The Service, including its software, design, text and branding, is owned by {COMPANY_NAME}. We grant you a
        limited, non-exclusive, non-transferable license to use the Service for personal, non-commercial entertainment.
      </p>

      <h2>Disclaimers</h2>
      <p>
        The Service is provided &ldquo;as is&rdquo; and &ldquo;as available,&rdquo; without warranties of any kind. We do
        not warrant that the Service will be uninterrupted or error-free, or that game data will always be preserved.
        Leagues saved in your browser can be lost if you clear your browser data; sign in and turn on cloud saves to keep
        a copy with your account.
      </p>

      <h2>Limitation of Liability</h2>
      <p>
        To the maximum extent permitted by law, {COMPANY_NAME} is not liable for indirect, incidental, special,
        consequential or punitive damages, or any loss of data, arising from your use of the Service. Our total liability
        for any claim will not exceed the amount you paid us, if any, in the twelve months before the claim.
      </p>

      <h2>Termination</h2>
      <p>
        We may suspend or terminate access if you violate these Terms or if we discontinue the Service. You may stop
        using the Service and ask us to delete your account at any time.
      </p>

      <h2>Governing Law</h2>
      <p>
        These Terms are governed by the laws of the State of {COMPANY_STATE}, United States, without regard to
        conflict-of-laws rules. Disputes will be resolved in the courts located in {COMPANY_STATE}.
      </p>

      <h2>Changes and Contact</h2>
      <p>
        We may update these Terms and will revise the &ldquo;Last updated&rdquo; date when we do. See also our{' '}
        <Link href="/privacy">Privacy Policy</Link>. Questions? <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
      </p>
    </LegalPage>
  );
}
