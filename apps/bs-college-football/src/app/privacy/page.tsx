import type { Metadata } from 'next';
import { LegalPage } from '@/components/content/LegalPage';
import { APP_NAME, COMPANY_NAME, COMPANY_STATE, CONTACT_EMAIL, SITE_URL } from '@/lib/config';

export const metadata: Metadata = {
  title: 'Privacy Policy',
  description: `How ${APP_NAME} collects, uses and protects your information, including account data, saved leagues and analytics.`,
  alternates: { canonical: '/privacy' },
};

const LAST_UPDATED = 'December 30, 2026';
const HOST = SITE_URL.replace(/^https?:\/\//, '').replace(/\/+$/, '');

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy" updated={LAST_UPDATED}>
      <p>
        This Privacy Policy explains how {COMPANY_NAME} (&ldquo;{APP_NAME},&rdquo; &ldquo;we,&rdquo; &ldquo;us,&rdquo; or
        &ldquo;our&rdquo;) collects, uses and safeguards your information when you visit <strong>{HOST}</strong> and use our
        college football management game (the &ldquo;Service&rdquo;). By using the Service, you agree to the practices
        described here.
      </p>

      <h2>Information We Collect</h2>
      <ul>
        <li>
          <strong>Account information.</strong> If you create an account, our authentication and database provider
          (Supabase) stores your email address, a securely hashed password or third-party sign-in identifier, and basic
          profile details. Accounts are shared with BS Football and BS Hoops. Playing without an account is supported.
        </li>
        <li>
          <strong>Game data.</strong> Your leagues are stored in your browser. If you are signed in and cloud saves are on,
          a copy of your leagues, and of the draft classes you send to BS Football, is stored with your account.
        </li>
        <li>
          <strong>Payment information.</strong> Nothing is sold inside this game. If you buy Premium on BS Football or BS
          Hoops, payments are processed by Stripe under those sites&rsquo; policies; here we only read whether your account
          has Premium.
        </li>
        <li>
          <strong>Usage and device information.</strong> We receive standard log data (IP address, browser type, pages
          visited, timestamps) and anonymous gameplay events (for example, that a season was simulated) to operate,
          secure and improve the Service. We use Vercel Web Analytics, which does not use cookies.
        </li>
        <li>
          <strong>Feedback.</strong> Questions and reports you send through the Feedback button are stored so we can
          answer them.
        </li>
        <li>
          <strong>Local storage.</strong> We use your browser&rsquo;s local storage and IndexedDB for saved leagues and
          preferences such as dark mode.
        </li>
      </ul>

      <h2>How We Use Your Information</h2>
      <ul>
        <li>To provide, maintain and improve the Service and your saved game data.</li>
        <li>To authenticate you and keep your account secure.</li>
        <li>
          To generate in-game content and answers. Some features use third-party AI providers (such as Google, OpenAI,
          Anthropic and ElevenLabs) to answer feedback questions and to write and voice the Team Spotlight show. Game
          context and the text of your question are sent to produce that content; we never send your password.
        </li>
        <li>To respond to your support requests.</li>
      </ul>

      <h2>Third-Party Service Providers</h2>
      <ul>
        <li><strong>Supabase</strong>: authentication, database and cloud save storage.</li>
        <li><strong>Vercel</strong>: hosting, delivery and privacy-friendly analytics.</li>
        <li><strong>Google</strong>, <strong>OpenAI</strong>, <strong>Anthropic</strong> and <strong>ElevenLabs</strong>: AI text and voice generation.</li>
      </ul>

      <h2>Data Retention and Deletion</h2>
      <p>
        Browser saves stay on your device until you delete them in the game or clear your browser data. Account and cloud
        save data are kept while your account is active. You can request deletion of your account and associated data at
        any time at <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
      </p>

      <h2>Your Rights and Choices</h2>
      <p>
        Depending on where you live, you may have the right to access, correct, export or delete your personal
        information. Email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> to exercise these rights.
      </p>

      <h2>Children&rsquo;s Privacy</h2>
      <p>
        The Service is not directed to children under 13, and we do not knowingly collect personal information from
        children under 13. If you believe a child has provided us personal information, contact us so we can remove it.
      </p>

      <h2>Data Security</h2>
      <p>
        We use industry-standard measures, including encryption in transit and reputable infrastructure providers. No
        method of transmission or storage is completely secure.
      </p>

      <h2>International Users</h2>
      <p>
        We operate from the United States. If you use the Service from elsewhere, your information may be processed in
        the United States and other countries where our providers operate.
      </p>

      <h2>Changes to This Policy</h2>
      <p>
        We may update this policy from time to time and will revise the &ldquo;Last updated&rdquo; date when we do.
        Continued use of the Service after changes take effect means you accept the revised policy.
      </p>

      <h2>Contact Us</h2>
      <p>
        Questions? Contact {COMPANY_NAME} at <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>. This Service is
        governed by the laws of the State of {COMPANY_STATE}, United States.
      </p>
    </LegalPage>
  );
}
