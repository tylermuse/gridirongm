/**
 * The one place the game's name and platform ids live (BUILD-SPEC open
 * decision B: the product name and domain are not final). Import from here;
 * never hardcode the name in a component, a route or copy.
 */

/** Working title. */
export const APP_NAME = 'BS College Football';
/** Shown at the foot of the league sidebar. */
export const APP_VERSION = '0.1';
export const APP_SHORT_NAME = 'BS College';
export const APP_TAGLINE = 'Run a college football program';
export const APP_DESCRIPTION =
  'A college football program sim in your browser. Pick a school, build a roster and chase a playoff. No download.';

/** Tags this app's rows in the shared analytics and feedback tables (BS Football is 'bs-football', BS Hoops 'bs-hoops'). */
export const APP_ID = 'bs-college';

/** Prefix for cloud-save slots and browser storage keys (BUILD-SPEC decision 10). */
export const STORAGE_PREFIX = 'bs-college:';

/** Where the site lives; used for metadata, the sitemap and structured data. */
export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';
/** An absolute address on this site, for places that cannot take a relative one (structured data, the sitemap). */
export const siteUrl = (path = '/') => `${SITE_URL.replace(/\/+$/, '')}${path.startsWith('/') ? path : `/${path}`}`;

/**
 * The share card (app/opengraph-image.tsx) shown when a link to the site is posted.
 * A page that sets its own `openGraph` or `twitter` replaces the root layout's
 * whole object, picture included, so every such page passes this back in.
 */
export const SHARE_IMAGE = { url: '/opengraph-image', width: 1200, height: 630, alt: `${APP_NAME}: ${APP_TAGLINE}` };

/**
 * The one switch that opens the site to search engines (Gate D in
 * docs/college/NEXT-BUILD.md). While it is false, robots.txt keeps every
 * crawler out, every page sends `noindex` and the IndexNow ping does nothing.
 * Turning it on is Tyler's launch decision, not something to change in passing;
 * tests/college/publicPages.test.ts pins both states.
 */
export const OPEN_TO_SEARCH: boolean = false;

/** Who runs the site, for the footer and the legal pages. */
export const COMPANY_NAME = 'BS Sports GM LLC';
export const COMPANY_STATE = 'Texas';
export const CONTACT_EMAIL = 'support@bs-football.com';

/** BS Football, where "Play this draft in BS Football" sends a draft class. Its saves live at this exact address. */
export const FOOTBALL_URL = (process.env.NEXT_PUBLIC_FOOTBALL_URL ?? 'https://bs-football.com').replace(/\/+$/, '');

/** BS Hoops, the basketball game from the same team. */
export const HOOPS_URL = 'https://www.bs-basketball.com';

export const DISCORD_URL = 'https://discord.gg/RMtusS2GKW';
