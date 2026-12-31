import type { Metadata } from 'next';
import { Barlow_Condensed } from 'next/font/google';
import Script from 'next/script';
import { Providers } from '@/components/providers/Providers';
import { AppHeader } from '@/components/shell/AppHeader';
import { FeedbackWidget } from '@/components/shell/FeedbackWidget';
import { SiteFooter } from '@/components/shell/SiteFooter';
import { APP_DESCRIPTION, APP_NAME, APP_TAGLINE, OPEN_TO_SEARCH, SITE_URL, STORAGE_PREFIX } from '@/lib/config';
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
  keywords: ['college football GM simulator', 'college football dynasty simulator', 'college football management game', 'college football recruiting game', 'browser college football game'],
  // No title, description or url here on purpose: every page without share text of its own inherits these two
  // objects whole, and Next then fills the title and description from that page's own. Set here, they would put
  // the front page's title and address on /programs, /blog and the company pages.
  openGraph: { siteName: APP_NAME, type: 'website' },
  twitter: { card: 'summary_large_image' },
  // Google Search Console ownership token, once the property exists (set it on the Vercel project; no code change needed).
  verification: process.env.GOOGLE_SITE_VERIFICATION ? { google: process.env.GOOGLE_SITE_VERIFICATION } : undefined,
  // Closed to search until launch: see OPEN_TO_SEARCH in lib/config.ts (Gate D).
  robots: OPEN_TO_SEARCH ? undefined : { index: false, follow: false },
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
          <SiteFooter />
          <FeedbackWidget />
        </Providers>
        {/* Vercel Web Analytics (cookieless), as in the other two apps. 404s harmlessly until it is enabled on the project. */}
        <Script src="/_vercel/insights/script.js" strategy="afterInteractive" />
      </body>
    </html>
  );
}
