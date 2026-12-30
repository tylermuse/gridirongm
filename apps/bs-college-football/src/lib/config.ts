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

/** Where the site will live once it has a domain; used for metadata only. */
export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';

/** BS Football, where "Play this draft in BS Football" sends a draft class. Its saves live at this exact address. */
export const FOOTBALL_URL = (process.env.NEXT_PUBLIC_FOOTBALL_URL ?? 'https://bs-football.com').replace(/\/+$/, '');

export const DISCORD_URL = 'https://discord.gg/RMtusS2GKW';
