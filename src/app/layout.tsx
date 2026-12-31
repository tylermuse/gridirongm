import type { Metadata } from 'next';
import Script from 'next/script';
import { Barlow_Condensed } from 'next/font/google';
import { Providers } from '@/components/providers/Providers';
import { FeedbackWidget } from '@/components/game/FeedbackWidget';
import { ServiceWorkerRegister } from '@/components/providers/ServiceWorkerRegister';
import { RolloverErrorBeacon } from '@/components/providers/RolloverErrorBeacon';
import { ExpansionTakeoverErrorBeacon } from '@/components/providers/ExpansionTakeoverErrorBeacon';
import { GoogleAnalytics } from '@/components/providers/GoogleAnalytics';
import { DOM_GUARD_SCRIPT } from '@bs/core/dom-guard';
import './globals.css';

const ADSENSE_CLIENT_ID = process.env.NEXT_PUBLIC_ADSENSE_CLIENT_ID;

const barlowCondensed = Barlow_Condensed({
  subsets: ['latin'],
  weight: ['700', '800'],
  variable: '--font-display',
});

export const metadata: Metadata = {
  // Makes the share image's address absolute on the live host (previews and
  // crawlers need a full URL). Pages write their canonical URLs out in full.
  metadataBase: new URL('https://bs-football.com'),
  title: 'BS Football',
  description: 'Build your dynasty. Run the franchise.',
  // Link-preview defaults, for pages that set no `openGraph` or `twitter` of
  // their own. The picture is app/opengraph-image.tsx, which Next adds to these
  // two objects only; a page that sets its own must pass SHARE_IMAGE
  // (lib/content/shareImage.ts). No `url` here, or every page that inherits
  // this would name the homepage as its address.
  openGraph: {
    title: 'BS Football: Free Football GM Simulator',
    description: 'Free football GM simulator in your browser. Build your dynasty. Run the franchise.',
    siteName: 'BS Football',
    type: 'website',
  },
  // The card type only. Next fills a missing twitter title, description and
  // picture from the page's `openGraph`; a title here would instead be
  // inherited by every page that sets `openGraph` alone and replace its own.
  twitter: { card: 'summary_large_image' },
  manifest: '/manifest.json',
  verification: {
    google: 'uF0bXo1i4U5gvcZAu6_dmeAl-RzfWExVckUr99OGR-A',
  },
  appleWebApp: {
    capable: true,
    title: 'BS Football',
    statusBarStyle: 'default',
  },
  icons: {
    icon: '/icon.svg',
    apple: '/apple-icon.svg',
  },
};

export const viewport = {
  themeColor: '#2563eb',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={barlowCondensed.variable}>
      <head>
        {/* Theme bootstrap — runs before paint so dark-mode users don't
            get a flash of light. Default is light; dark only stamps when
            the user has explicitly opted in via Settings → Appearance.
            (OS prefers-color-scheme is intentionally ignored — testers
            were getting dark mode without ever asking for it.) */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{if(localStorage.getItem('bsfootball-theme')==='dark')document.documentElement.setAttribute('data-theme','dark');}catch(e){}})();`,
          }}
        />
        {/* Stops the "removeChild ... not a child of this node" crash when page
            translation or an extension rewrites the DOM under React. Must run
            before React loads. See @bs/core/dom-guard. */}
        <script dangerouslySetInnerHTML={{ __html: DOM_GUARD_SCRIPT }} />
      </head>
      <body className="antialiased min-h-screen">
        <Providers>
          {children}
          <FeedbackWidget />
          <ServiceWorkerRegister />
          <RolloverErrorBeacon />
          <ExpansionTakeoverErrorBeacon />
        </Providers>
        {/* Vercel Web Analytics — independent, bot-filtered visitor &
            pageview counts. Serves from /_vercel/insights/script.js once
            Web Analytics is enabled on the Vercel project. */}
        <Script src="/_vercel/insights/script.js" strategy="afterInteractive" />
        {/* Google Analytics 4 — the traffic record ad networks ask for. Production host only. */}
        <GoogleAnalytics />
        {/* Google AdSense loader — only injected when an AdSense client ID is
            configured. Free-tier users see ads via <AdSlot />; paying tiers
            never render the slots so this script effectively no-ops for them. */}
        {ADSENSE_CLIENT_ID && (
          <Script
            id="adsense-loader"
            async
            strategy="afterInteractive"
            crossOrigin="anonymous"
            src={`https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENT_ID}`}
          />
        )}
      </body>
    </html>
  );
}
