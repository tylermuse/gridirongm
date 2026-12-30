import type { Metadata } from 'next';
import { Barlow_Condensed } from 'next/font/google';
import Script from 'next/script';
import { Providers } from '@/components/providers/Providers';
import { AppHeader } from '@/components/shell/AppHeader';
import { FeedbackWidget } from '@/components/shell/FeedbackWidget';
import { APP_DESCRIPTION, APP_NAME, APP_TAGLINE, SITE_URL, STORAGE_PREFIX } from '@/lib/config';
import './globals.css';

/** The condensed face BS Football uses for page titles. */
const barlowCondensed = Barlow_Condensed({
  subsets: ['latin'],
  weight: ['700', '800'],
  variable: '--font-display',
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: `${APP_NAME}: ${APP_TAGLINE}`, template: `%s · ${APP_NAME}` },
  description: APP_DESCRIPTION,
  applicationName: APP_NAME,
  // Not announced yet: keep it out of search until launch.
  robots: { index: false, follow: false },
};

export const viewport = {
  themeColor: '#2563eb',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={barlowCondensed.variable} suppressHydrationWarning>
      <head>
        {/* Runs before paint and changes <html>, hence suppressHydrationWarning. Dark mode is opt-in (Settings), so a dark-mode player never sees a light flash; and a browser that holds a league is marked so the front page opens on the leagues, not the pitch. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{if(localStorage.getItem('${STORAGE_PREFIX}theme')==='dark')document.documentElement.setAttribute('data-theme','dark');if(localStorage.getItem('${STORAGE_PREFIX}returning')==='1'||localStorage.getItem('${STORAGE_PREFIX}league'))document.documentElement.setAttribute('data-returning','');}catch(e){}})();`,
          }}
        />
      </head>
      <body className="min-h-screen antialiased">
        <Providers>
          <AppHeader />
          {children}
          <FeedbackWidget />
        </Providers>
        {/* Vercel Web Analytics (cookieless), as in the other two apps. 404s harmlessly until it is enabled on the project. */}
        <Script src="/_vercel/insights/script.js" strategy="afterInteractive" />
      </body>
    </html>
  );
}
