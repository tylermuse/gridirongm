/**
 * Offline play: which screens the service worker keeps a copy of.
 * (Same design as BS Football's src/lib/offline/shellRoutes.ts.)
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
 *  (tests/unit/hoopsOfflineShellRoutes.test.ts checks each one exists). */
export const STATIC_SHELL_ROUTES = [
  '/',
  '/all-star',
  '/award-race',
  '/awards',
  '/buzz',
  '/compare',
  '/draft',
  '/draft-preview',
  '/draft-recap',
  '/expansion',
  '/finances',
  '/free-agency',
  '/history',
  '/league',
  '/news',
  '/player-tiers',
  '/players',
  '/playoffs',
  '/power-rankings',
  '/re-sign',
  '/recap',
  '/roster',
  '/schedule',
  '/settings',
  '/staff',
  '/standings',
  '/stats',
  '/trade',
  '/transactions',
] as const;

/** Screens with an id in the URL, written with `:id` where the id goes. One
 *  shell is fetched per pattern with SHELL_ID_PLACEHOLDER as the id; the real
 *  id is swapped in when served. */
export const DYNAMIC_SHELL_PATTERNS = [
  '/player/:id',
  '/player/:id/history',
  '/team/:id',
  '/team/:id/lineup',
  '/game/:id',
  '/coach/:id',
] as const;

/** Stand-in id used when fetching a dynamic screen's shell. Letters and digits
 *  only, so it survives HTML, JSON and URL encoding unchanged. */
export const SHELL_ID_PLACEHOLDER = 'bsofflineshellid0';

/** Request header that marks a shell download. */
export const SHELL_FETCH_HEADER = 'x-bs-shell';

/** Message a page posts to the worker to ask it to download missing shells. */
export const WARM_SHELLS_MESSAGE = 'BS_WARM_SHELLS';

/** Message the worker posts to open game pages before it replaces one with a
 *  saved shell: "finish any save in progress, then answer on the port". */
export const FLUSH_SAVE_MESSAGE = 'BS_FLUSH_SAVE';

/** Cache name prefix; the build revision is appended so a deploy starts clean. */
export const SHELL_CACHE_PREFIX = 'bsh-shells-';

/** Ids are spliced into HTML, so only plain ones are allowed. */
const SAFE_ID = /^[A-Za-z0-9_-]{1,80}$/;

const STATIC_SET: ReadonlySet<string> = new Set(STATIC_SHELL_ROUTES);
const DYNAMIC = DYNAMIC_SHELL_PATTERNS.map((pattern) => pattern.split('/'));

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
 *  in-game screen (marketing pages, tools, sign-in all stay online). */
export function matchShell(pathname: string): ShellMatch | null {
  const path = normalize(pathname);
  if (STATIC_SET.has(path)) return { cachePath: path };
  const parts = path.split('/');
  for (const pattern of DYNAMIC) {
    if (pattern.length !== parts.length) continue;
    let id: string | undefined;
    const fits = pattern.every((segment, i) => {
      if (segment !== ':id') return segment === parts[i];
      id = parts[i];
      return true;
    });
    if (!fits || id === undefined) continue;
    if (!SAFE_ID.test(id) || id === SHELL_ID_PLACEHOLDER) return null;
    return { cachePath: pattern.join('/').replace(':id', SHELL_ID_PLACEHOLDER), id };
  }
  return null;
}

/** Every path the worker downloads to be offline-ready. */
export function shellPathsToWarm(): string[] {
  return [
    ...STATIC_SHELL_ROUTES,
    ...DYNAMIC_SHELL_PATTERNS.map((p) => p.replace(':id', SHELL_ID_PLACEHOLDER)),
  ];
}

/** Put the real id into a dynamic screen's shell. */
export function fillShellId(html: string, id: string): string {
  if (!SAFE_ID.test(id)) throw new Error('unsafe shell id');
  return html.split(SHELL_ID_PLACEHOLDER).join(id);
}
