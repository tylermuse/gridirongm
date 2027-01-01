/** BS Hoops pop-ups: whatever order they close in, the page scrolls again once the last is gone. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lockScroll } from '../../apps/bs-basketball/src/lib/ui/scrollLock';

describe('hoops scroll lock', () => {
  const style = { overflow: '' };
  beforeEach(() => { style.overflow = ''; vi.stubGlobal('document', { body: { style } }); });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('lets go when the first pop-up opened is the first to close (Release over the player panel)', () => {
    const panel = lockScroll(), release = lockScroll();
    panel();
    expect(style.overflow).toBe('hidden');
    release();
    expect(style.overflow).toBe('');
  });
  it('lets go when they close from the top down', () => {
    const panel = lockScroll(), release = lockScroll();
    release();
    expect(style.overflow).toBe('hidden');
    panel();
    expect(style.overflow).toBe('');
  });
  it('ignores a second call from the same pop-up', () => {
    const a = lockScroll(), b = lockScroll();
    a(); a();
    expect(style.overflow).toBe('hidden');
    b();
    expect(style.overflow).toBe('');
  });
});
