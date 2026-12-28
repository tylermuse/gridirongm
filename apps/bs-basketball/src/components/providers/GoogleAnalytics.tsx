import Script from 'next/script';

/**
 * Google Analytics 4 for BS Hoops.
 *
 * Property "BS Hoops" in the "BS Sports" Analytics account (tylermuse@gmail.com), web stream www.bs-basketball.com.
 *
 * - The measurement ID is NEXT_PUBLIC_GA_MEASUREMENT_ID, falling back to the stream's ID below. Set the variable to
 *   "off" to turn GA off without a code change.
 * - Hits are sent only from the production host, so preview deployments and localhost never reach the property.
 * - GA4's enhanced measurement counts client-side route changes (browser history events) as page views, so the
 *   app router needs no manual page_view calls.
 * - The site has no consent banner, so for visitors in the EEA, the UK and Switzerland consent defaults to denied:
 *   GA sets no cookies there and sends cookieless pings instead. Everywhere else GA runs normally.
 */
const GA_MEASUREMENT_ID = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID || 'G-MQ2TDW592G';

/** Hosts that count as production for this app. */
const PRODUCTION_HOST = String.raw`(^|\.)bs-basketball\.com$`;

/** EU member states plus Iceland, Liechtenstein, Norway, the UK and Switzerland. */
const CONSENT_DENIED_REGIONS = [
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT',
  'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'IS', 'LI', 'NO', 'GB', 'CH',
];

export function GoogleAnalytics() {
  if (!/^G-[A-Z0-9]+$/.test(GA_MEASUREMENT_ID)) return null;
  const snippet = `(function(){
  if (!new RegExp(${JSON.stringify(PRODUCTION_HOST)}).test(location.hostname)) return;
  window.dataLayer = window.dataLayer || [];
  function gtag(){ dataLayer.push(arguments); }
  window.gtag = gtag;
  gtag('consent', 'default', {
    analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied',
    region: ${JSON.stringify(CONSENT_DENIED_REGIONS)}
  });
  gtag('js', new Date());
  gtag('config', '${GA_MEASUREMENT_ID}');
  var s = document.createElement('script');
  s.async = true;
  s.src = 'https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}';
  document.head.appendChild(s);
})();`;
  return (
    <Script id="ga4" strategy="afterInteractive">
      {snippet}
    </Script>
  );
}
