/**
 * Guard against "Failed to execute 'removeChild' on 'Node': The node to be
 * removed is not a child of this node" (and the insertBefore twin).
 *
 * Page translation (Chrome / Edge "Translate this page") and some extensions
 * rewrite the DOM under React: a text node gets wrapped in a <font> element,
 * so the node React remembers is no longer a child of the parent React thinks
 * it has. The next time React removes or inserts next to that node the browser
 * throws and the whole page lands on the error screen.
 *
 * The guard makes those two calls a no-op when the node's parent is not the
 * element they were called on. Normal calls are passed straight through. The
 * worst case under translation is a stale piece of text; without the guard it
 * is a crash.
 *
 * It ships as a string so each app's root layout can inline it in <head>,
 * before React loads. Keep it ES5 and self-contained.
 */
export const DOM_GUARD_HITS_KEY = '__bsDomGuardHits';

export const DOM_GUARD_SCRIPT = `(function(){try{if(typeof Node!=='function'||!Node.prototype||Node.prototype.__bsDomGuard)return;var p=Node.prototype;var hit=function(){try{window.${DOM_GUARD_HITS_KEY}=(window.${DOM_GUARD_HITS_KEY}||0)+1;}catch(e){}};var rc=p.removeChild;p.removeChild=function(c){if(c&&c.parentNode!==this){hit();return c;}return rc.apply(this,arguments);};var ib=p.insertBefore;p.insertBefore=function(n,r){if(r&&r.parentNode!==this){hit();return n;}return ib.apply(this,arguments);};p.__bsDomGuard=true;}catch(e){}})();`;

/** How many calls the guard has swallowed on this page load (0 when it never fired). */
export function domGuardHits(): number {
  try {
    const n = (window as unknown as Record<string, unknown>)[DOM_GUARD_HITS_KEY];
    return typeof n === 'number' ? n : 0;
  } catch {
    return 0;
  }
}

/** True when the browser's page translation has rewritten this document. */
export function pageIsTranslated(): boolean {
  try {
    const cls = document.documentElement.classList;
    return cls.contains('translated-ltr') || cls.contains('translated-rtl');
  } catch {
    return false;
  }
}
