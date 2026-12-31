import { describe, it, expect, beforeAll } from 'vitest';
import { DOM_GUARD_SCRIPT, domGuardHits, pageIsTranslated } from '../../packages/core/src/dom/domGuard';

/**
 * The guard both root layouts inline in <head>. Page translation wraps text
 * nodes in <font>, so React's later removeChild / insertBefore on the old
 * parent throws and the page crashes (Hoops /trade report, Dec 28 2026).
 */
describe('DOM guard script', () => {
  beforeAll(() => {
    new Function(DOM_GUARD_SCRIPT)();
    new Function(DOM_GUARD_SCRIPT)(); // a second run must not double-wrap
  });

  /** Does what a translator does: moves the text node into a new <font> wrapper. */
  function translate(text: Text): void {
    const font = document.createElement('font');
    text.parentNode!.replaceChild(font, text);
    font.appendChild(text);
  }

  it('removeChild is a no-op when the node was moved under another parent', () => {
    const div = document.createElement('div');
    const text = document.createTextNode('Trade');
    div.appendChild(text);
    translate(text);
    const before = domGuardHits();
    expect(() => div.removeChild(text)).not.toThrow();
    expect(div.removeChild(text)).toBe(text);
    expect(text.parentNode?.nodeName).toBe('FONT');
    expect(domGuardHits()).toBe(before + 2);
  });

  it('insertBefore is a no-op when the reference node was moved', () => {
    const div = document.createElement('div');
    const ref = document.createTextNode('Offer');
    div.appendChild(ref);
    translate(ref);
    const span = document.createElement('span');
    expect(() => div.insertBefore(span, ref)).not.toThrow();
    expect(span.parentNode).toBeNull();
  });

  it('leaves normal calls alone', () => {
    const div = document.createElement('div');
    const a = document.createElement('a');
    const b = document.createElement('b');
    div.appendChild(b);
    const before = domGuardHits();
    expect(div.insertBefore(a, b)).toBe(a);
    expect(div.firstChild).toBe(a);
    const tail = document.createElement('i');
    div.insertBefore(tail, null);
    expect(div.lastChild).toBe(tail);
    expect(div.removeChild(a)).toBe(a);
    expect(a.parentNode).toBeNull();
    expect(div.childNodes.length).toBe(2);
    expect(domGuardHits()).toBe(before);
  });

  it('reports page translation from the html class', () => {
    expect(pageIsTranslated()).toBe(false);
    document.documentElement.classList.add('translated-ltr');
    expect(pageIsTranslated()).toBe(true);
    document.documentElement.classList.remove('translated-ltr');
  });
});
