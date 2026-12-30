/**
 * @bs/core/draft-class-handoff: sends a draft class from BS College Football
 * straight into BS Football, with no file and no account.
 *
 * The two games are different sites, so nothing one stores can be read by the
 * other. The college game opens BS Football in a new tab and the two pages
 * talk with postMessage:
 *   1. BS Football's page says "ready" to the tab that opened it. No data.
 *   2. The college page answers with the class file, addressed to BS
 *      Football's own address only.
 *   3. BS Football says "received".
 * "Ready" repeats until the file arrives, because the college page may still
 * be building it. Both ends take their windows as arguments, so this runs in
 * tests without a browser.
 */

/** The BS Football page the college game opens. */
export const DRAFT_CLASS_PLAY_PATH = '/college-draft/play';
/** The largest serialized class either end sends or accepts: the same cap as the copy saved to an account. */
export const MAX_HANDOFF_CHARS = 2 * 1024 * 1024;

const READY = 'bs-draft-class:ready';
const FILE = 'bs-draft-class:file';
const RECEIVED = 'bs-draft-class:received';

interface HandoffEvent { data: unknown; origin: string; source: unknown }
interface Listens {
  addEventListener(type: 'message', listener: (event: HandoffEvent) => void): void;
  removeEventListener(type: 'message', listener: (event: HandoffEvent) => void): void;
}
interface Posts { postMessage(message: unknown, targetOrigin: string): void }

const typeOf = (data: unknown): unknown => (data && typeof data === 'object' ? (data as { type?: unknown }).type : undefined);

/**
 * College side. Answers the opened tab's "ready" with the class file. `json`
 * returns null while the file is still being built; the tab asks again.
 * Returns the function that stops listening.
 */
export function offerDraftClass(opts: {
  self: Listens;
  /** The tab window.open returned. */
  tab: Posts;
  /** BS Football's address. The file is sent to this address and nowhere else. */
  tabOrigin: string;
  json: () => string | null;
  onReceived?: () => void;
}): () => void {
  const onMessage = (event: HandoffEvent) => {
    if (event.origin !== opts.tabOrigin || event.source !== opts.tab) return;
    const type = typeOf(event.data);
    if (type === READY) {
      const json = opts.json();
      if (json !== null && json.length <= MAX_HANDOFF_CHARS) opts.tab.postMessage({ type: FILE, json }, opts.tabOrigin);
    } else if (type === RECEIVED) {
      opts.onReceived?.();
    }
  };
  opts.self.addEventListener('message', onMessage);
  return () => opts.self.removeEventListener('message', onMessage);
}

/**
 * BS Football side. Asks the tab that opened this one for a class until one
 * arrives. `onGiveUp` fires once if nothing has come after `giveUpMs` (at
 * once when there is no opener); a file that turns up later is still taken.
 * Returns the function that stops asking and listening.
 */
export function requestDraftClass(opts: {
  self: Listens;
  /** window.opener, or null when the page was opened directly. */
  opener: Posts | null;
  /** Whether an address is the college game's. A file from anywhere else is ignored. */
  allowed: (origin: string) => boolean;
  onFile: (json: string) => void;
  onGiveUp?: () => void;
  retryMs?: number;
  giveUpMs?: number;
}): () => void {
  const { opener } = opts;
  if (!opener) {
    opts.onGiveUp?.();
    return () => {};
  }
  let done = false;
  let gaveUp = false;
  let asked = 0;
  const retryMs = opts.retryMs ?? 400;
  const giveUpAfter = Math.ceil((opts.giveUpMs ?? 8000) / retryMs);

  const ask = () => {
    if (done) return;
    // "Ready" carries nothing, so it does not matter who is listening.
    try { opener.postMessage({ type: READY }, '*'); } catch { /* the opener is gone */ }
    asked++;
    if (!gaveUp && asked > giveUpAfter) { gaveUp = true; opts.onGiveUp?.(); }
  };
  const onMessage = (event: HandoffEvent) => {
    if (done || event.source !== opener || !opts.allowed(event.origin) || typeOf(event.data) !== FILE) return;
    const json = (event.data as { json?: unknown }).json;
    if (typeof json !== 'string' || json.length === 0 || json.length > MAX_HANDOFF_CHARS) return;
    done = true;
    clearInterval(timer);
    try { opener.postMessage({ type: RECEIVED }, event.origin); } catch { /* the opener is gone; the file is here */ }
    opts.onFile(json);
  };

  opts.self.addEventListener('message', onMessage);
  const timer = setInterval(ask, retryMs);
  ask();
  return () => {
    done = true;
    clearInterval(timer);
    opts.self.removeEventListener('message', onMessage);
  };
}
