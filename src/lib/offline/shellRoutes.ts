/**
 * Offline play: which screens the service worker keeps a copy of.
 *
 * Every screen in the game is a prerendered page whose data comes from the
 * save on the device, so the page itself ("the shell") is the same for
 * everyone. The service worker (src/app/sw.ts) downloads each shell once per
 * deploy and serves it when the network is missing or too slow, which is what
 * lets a league keep going with no connection.
 *
 * Kept free of browser and worker globals so it can be unit-tested and
 * imported from both the worker and the page.
 */

/** Screens with a fixed URL. Add a new in-game page here or it will show the
 *  "you're offline" page instead of loading without a connection
 *  (tests/unit/offlineShellRoutes.test.ts checks each one exists). */
export const STATIC_SHELL_ROUTES = [
  '/',
  '/awards',
  '/coach-contracts',
  '/draft',
  '/draft-preview',
  '/draft-recap',
  '/expansion',
  '/finances',
  '/free-agency',
  '/hall-of-fame',
  '/history',
  '/live',
  '/news',
  '/players',
  '/playoffs',
  '/post-draft-cuts',
  '/power-rankings',
  '/qb-pyramid',
  '/re-sign',
  '/recap',
  '/roster',
  '/schedule',
  '/settings',
  '/staff',
  '/standings',
  '/stats',
  '/top-100',
  '/trades',
] as const;

/** Screens with an id in the URL (/player/abc123). One shell is fetched with
 *  SHELL_ID_PLACEHOLDER as the id; the real id is swapped in when served. */
export const DYNAMIC_SHELL_SECTIONS = ['player', 'game', 'team', 'coach'] as const;

/** Stand-in id used when fetching a dynamic screen's shell. Letters and digits
 *  only, so it survives HTML, JSON and URL encoding unchanged. */
export const SHELL_ID_PLACEHOLDER = 'bsofflineshellid0';

/** Request header that marks a shell download (middleware skips these). */
export const SHELL_FETCH_HEADER = 'x-bs-shell';

/** Message a page posts to the worker to ask it to download missing shells. */
export const WARM_SHELLS_MESSAGE = 'BS_WARM_SHELLS';

/** Message the worker posts to open game pages before it replaces one with a
 *  saved shell: "write your pending autosave now, then answer on the port". */
export const FLUSH_SAVE_MESSAGE = 'BS_FLUSH_SAVE';

/** Cache name prefix; the build revision is appended so a deploy starts clean. */
export const SHELL_CACHE_PREFIX = 'gg-shells-';

/** Ids are spliced into HTML, so only plain ones are allowed. */
const SAFE_ID = /^[A-Za-z0-9_-]{1,80}$/;

const STATIC_SET: ReadonlySet<string> = new Set(STATIC_SHELL_ROUTES);

function normalize(pathname: string): string {
  return pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
}

export interface ShellMatch {
  /** Path the shell is cached under. */
  cachePath: string;
  /** Real id to swap in for SHELL_ID_PLACEHOLDER (dynamic screens only). */
  id?: string;
}

/** The cached shell that can stand in for `pathname`, or null if it is not an
 *  in-game screen (marketing pages, tools, admin, sign-in all stay online). */
export function matchShell(pathname: string): ShellMatch | null {
  const path = normalize(pathname);
  if (STATIC_SET.has(path)) return { cachePath: path };
  const parts = path.split('/');
  if (parts.length !== 3 || parts[0] !== '') return null;
  const [, section, id] = parts;
  if (!(DYNAMIC_SHELL_SECTIONS as readonly string[]).includes(section)) return null;
  if (!SAFE_ID.test(id) || id === SHELL_ID_PLACEHOLDER) return null;
  return { cachePath: `/${section}/${SHELL_ID_PLACEHOLDER}`, id };
}

/** Every path the worker downloads to be offline-ready. */
export function shellPathsToWarm(): string[] {
  return [
    ...STATIC_SHELL_ROUTES,
    ...DYNAMIC_SHELL_SECTIONS.map((s) => `/${s}/${SHELL_ID_PLACEHOLDER}`),
  ];
}

/** Put the real id into a dynamic screen's shell. */
export function fillShellId(html: string, id: string): string {
  if (!SAFE_ID.test(id)) throw new Error('unsafe shell id');
  return html.split(SHELL_ID_PLACEHOLDER).join(id);
}
