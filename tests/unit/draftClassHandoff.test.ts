/**
 * "Play this draft in BS Football": the college game's tab hands a draft class
 * to the BS Football tab it opened (@bs/core/draft-class-handoff). Two fake
 * windows stand in for the two tabs; they deliver messages the way a browser
 * does, dropping one whose target address is not the receiver's.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { MAX_HANDOFF_CHARS, offerDraftClass, requestDraftClass } from '@bs/core/draft-class-handoff';

const COLLEGE = 'https://bs-college-football.com';
const FOOTBALL = 'https://bs-football.com';

type Event = { data: unknown; origin: string; source: unknown };
type Listener = (event: Event) => void;
function fakeWindow() {
  const listeners = new Set<Listener>();
  return {
    addEventListener: (_type: 'message', fn: Listener) => { listeners.add(fn); },
    removeEventListener: (_type: 'message', fn: Listener) => { listeners.delete(fn); },
    emit: (event: Event) => { for (const fn of [...listeners]) fn(event); },
    listening: () => listeners.size,
  };
}

/** The college tab and the BS Football tab it opened, each holding a handle on the other. */
function twoTabs(collegeOrigin = COLLEGE, footballOrigin = FOOTBALL) {
  const college = fakeWindow();
  const football = fakeWindow();
  const sent: { to: 'college' | 'football'; message: { type?: string; json?: string }; target: string }[] = [];
  // What the college page holds: the tab window.open returned.
  const tab = {
    postMessage: (message: unknown, target: string) => {
      sent.push({ to: 'football', message: message as { type?: string }, target });
      if (target === '*' || target === footballOrigin) football.emit({ data: message, origin: collegeOrigin, source: opener });
    },
  };
  // What the BS Football page holds: window.opener.
  const opener = {
    postMessage: (message: unknown, target: string) => {
      sent.push({ to: 'college', message: message as { type?: string }, target });
      if (target === '*' || target === collegeOrigin) college.emit({ data: message, origin: footballOrigin, source: tab });
    },
  };
  return { college, football, tab, opener, sent };
}
const isCollege = (origin: string) => origin === COLLEGE;

describe('draft class hand-off between tabs', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('delivers the class, to BS Football only, and tells the college page it arrived', () => {
    const { college, football, tab, opener, sent } = twoTabs();
    const onReceived = vi.fn();
    const onFile = vi.fn();
    offerDraftClass({ self: college, tab, tabOrigin: FOOTBALL, json: () => '{"format":"bs-draft-class"}', onReceived });
    requestDraftClass({ self: football, opener, allowed: isCollege, onFile });

    expect(onFile.mock.calls).toEqual([['{"format":"bs-draft-class"}']]);
    expect(onReceived).toHaveBeenCalledOnce();
    // The file itself is only ever addressed to BS Football; "ready" carries nothing.
    const files = sent.filter(s => s.message.type === 'bs-draft-class:file');
    expect(files).toHaveLength(1);
    expect(files[0].target).toBe(FOOTBALL);
    expect(sent.find(s => s.message.type === 'bs-draft-class:ready')!.message).toEqual({ type: 'bs-draft-class:ready' });
    // Once it has the class, BS Football stops asking.
    const asked = sent.length;
    vi.advanceTimersByTime(5000);
    expect(sent).toHaveLength(asked);
  });

  it('keeps asking while the college page is still building the file', () => {
    const { college, football, tab, opener } = twoTabs();
    let json: string | null = null;
    const onFile = vi.fn();
    const onGiveUp = vi.fn();
    offerDraftClass({ self: college, tab, tabOrigin: FOOTBALL, json: () => json });
    requestDraftClass({ self: football, opener, allowed: isCollege, onFile, onGiveUp, retryMs: 400, giveUpMs: 8000 });
    vi.advanceTimersByTime(1500);
    expect(onFile).not.toHaveBeenCalled();
    json = '{"late":true}';
    vi.advanceTimersByTime(400);
    expect(onFile.mock.calls).toEqual([['{"late":true}']]);
    expect(onGiveUp).not.toHaveBeenCalled();
  });

  it('gives up once when nothing comes, and still takes a class that turns up later', () => {
    const { college, football, tab, opener } = twoTabs();
    const onFile = vi.fn();
    const onGiveUp = vi.fn();
    requestDraftClass({ self: football, opener, allowed: isCollege, onFile, onGiveUp, retryMs: 400, giveUpMs: 2000 });
    vi.advanceTimersByTime(1900);
    expect(onGiveUp).not.toHaveBeenCalled();
    vi.advanceTimersByTime(60_000);
    expect(onGiveUp).toHaveBeenCalledOnce();
    offerDraftClass({ self: college, tab, tabOrigin: FOOTBALL, json: () => '{}' });
    vi.advanceTimersByTime(400);
    expect(onFile.mock.calls).toEqual([['{}']]);
  });

  it('gives up at once when the page was not opened by another tab', () => {
    const { football } = twoTabs();
    const onGiveUp = vi.fn();
    const stop = requestDraftClass({ self: football, opener: null, allowed: isCollege, onFile: vi.fn(), onGiveUp });
    expect(onGiveUp).toHaveBeenCalledOnce();
    expect(football.listening()).toBe(0);
    stop();
  });

  it('ignores a class from any site but the college game, and from any window but the opener', () => {
    const elsewhere = twoTabs('https://example.com');
    const onFile = vi.fn();
    offerDraftClass({ self: elsewhere.college, tab: elsewhere.tab, tabOrigin: FOOTBALL, json: () => '{"x":1}' });
    requestDraftClass({ self: elsewhere.football, opener: elsewhere.opener, allowed: isCollege, onFile });
    vi.advanceTimersByTime(2000);
    expect(onFile).not.toHaveBeenCalled();

    const { football, opener } = twoTabs();
    requestDraftClass({ self: football, opener, allowed: isCollege, onFile });
    football.emit({ data: { type: 'bs-draft-class:file', json: '{"x":1}' }, origin: COLLEGE, source: {} });
    expect(onFile).not.toHaveBeenCalled();
    // Not a string, empty, or over the size cap: dropped, and it keeps waiting.
    for (const json of [42, '', 'x'.repeat(MAX_HANDOFF_CHARS + 1)]) football.emit({ data: { type: 'bs-draft-class:file', json }, origin: COLLEGE, source: opener });
    expect(onFile).not.toHaveBeenCalled();
    football.emit({ data: { type: 'bs-draft-class:file', json: '{"ok":1}' }, origin: COLLEGE, source: opener });
    expect(onFile.mock.calls).toEqual([['{"ok":1}']]);
  });

  it('the college page answers only the tab it opened, at the BS Football address', () => {
    const { college, tab, sent } = twoTabs();
    const stop = offerDraftClass({ self: college, tab, tabOrigin: FOOTBALL, json: () => '{}' });
    college.emit({ data: { type: 'bs-draft-class:ready' }, origin: 'https://example.com', source: tab });
    college.emit({ data: { type: 'bs-draft-class:ready' }, origin: FOOTBALL, source: {} });
    expect(sent).toHaveLength(0);
    college.emit({ data: { type: 'bs-draft-class:ready' }, origin: FOOTBALL, source: tab });
    expect(sent).toHaveLength(1);
    stop();
    expect(college.listening()).toBe(0);
  });

  it('stopping ends the asking', () => {
    const { football, opener, sent } = twoTabs();
    const stop = requestDraftClass({ self: football, opener, allowed: isCollege, onFile: vi.fn() });
    stop();
    const asked = sent.length;
    vi.advanceTimersByTime(5000);
    expect(sent).toHaveLength(asked);
    expect(football.listening()).toBe(0);
  });
});
