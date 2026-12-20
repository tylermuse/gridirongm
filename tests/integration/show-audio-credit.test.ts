/**
 * The Show's studio audio (/api/spotlight-audio, BS Hoops and BS Football)
 * charges one podcast credit per episode actually made, and nothing when the
 * episode couldn't be made: ElevenLabs out of quota, a timeout or network
 * drop mid-generation, or a failed cache write. The client's Retry button
 * then costs nothing extra.
 *
 * Real credit accounting (@bs/core/podcast consume/refund) runs against a
 * fake Supabase profile row; ElevenLabs (global fetch), Supabase Storage and
 * auth are mocked. Each mocked DB/storage call yields to the event loop so
 * concurrent requests genuinely interleave in the race tests.
 */
import crypto from 'node:crypto';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { PODCAST_CREDITS_PER_MONTH } from '@bs/core/billing';

vi.hoisted(() => {
  process.env.ELEVENLABS_API_KEY = 'test-key';
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://supabase.test';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key';
});

const USER_ID = 'user-1';
const LIMIT = PODCAST_CREDITS_PER_MONTH.premium;
const future = () => new Date(Date.now() + 10 * 86400e3).toISOString();

interface Profile {
  is_admin: boolean;
  podcast_credits_used: number;
  podcast_credits_reset_at: string | null;
  podcast_bonus_credits: number;
}

const tick = () => new Promise<void>(r => setTimeout(r, 0));

const db = {
  profile: null as Profile | null,
  premium: true,
  /** Profile rows actually written. */
  writes: 0,
};

function fakeService() {
  return {
    from(table: string) {
      if (table === 'subscriptions') {
        const q = {
          select: () => q, eq: () => q, in: () => q, order: () => q, limit: () => q,
          maybeSingle: async () => ({ data: db.premium ? { tier: 'premium', status: 'active' } : null }),
        };
        return q;
      }
      const q = {
        select: () => q,
        eq: () => q,
        maybeSingle: async () => { await tick(); return { data: db.profile ? { ...db.profile } : null }; },
        update(patch: Partial<Profile>) {
          const filters: [string, unknown][] = [];
          const apply = () => {
            const p = db.profile as unknown as Record<string, unknown> | null;
            const match = !!p && filters.every(([col, v]) => (col === 'id' ? v === USER_ID : (p[col] ?? null) === (v ?? null)));
            if (match) { Object.assign(p!, patch); db.writes++; }
            return match;
          };
          const b = {
            eq(col: string, v: unknown) { filters.push([col, v]); return b; },
            is(col: string, v: unknown) { filters.push([col, v]); return b; },
            select: async () => { await tick(); return { data: apply() ? [{ id: USER_ID }] : [], error: null }; },
            then<T>(resolve: (v: { error: null }) => T, reject?: (e: unknown) => T) {
              return (async () => { await tick(); apply(); return { error: null as null }; })().then(resolve, reject);
            },
          };
          return b;
        },
      };
      return q;
    },
  };
}

const storage = {
  objects: new Map<string, Buffer | string>(),
  failUploads: false,
  uploads: 0,
};

const fakeStorageClient = {
  storage: {
    from(bucket: string) {
      return {
        download: async (path: string) => {
          await tick();
          const body = storage.objects.get(`${bucket}/${path}`);
          if (body === undefined) return { data: null, error: { message: 'Object not found' } };
          const buf = Buffer.isBuffer(body) ? body : Buffer.from(body);
          return {
            data: { arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length), text: async () => buf.toString() },
            error: null,
          };
        },
        upload: async (path: string, body: Buffer | string, opts?: { upsert?: boolean }) => {
          await tick();
          storage.uploads++;
          const key = `${bucket}/${path}`;
          if (storage.failUploads) return { data: null, error: { message: 'Internal Server Error', status: 500 } };
          if (storage.objects.has(key) && !opts?.upsert) {
            return { data: null, error: { message: 'The resource already exists', status: 400, statusCode: '409' } };
          }
          storage.objects.set(key, body);
          return { data: { path }, error: null };
        },
      };
    },
  },
};

vi.mock('@supabase/supabase-js', () => ({ createClient: () => fakeStorageClient }));
vi.mock('@bs/core/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: USER_ID, created_at: '2026-09-01T00:00:00Z' } } }) },
  }),
}));
vi.mock('@bs/core/podcast', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@bs/core/podcast')>()),
  getServiceClient: () => fakeService(),
}));

type Failure = 'quota' | 'timeout' | 'network' | null;
let ttsFailure: Failure = null;
/** ElevenLabs call (1-based) that fails when ttsFailure is set. */
const FAIL_ON_CALL = 3;
let ttsCalls = 0;

const fetchMock = vi.fn(async (url: string | URL | Request) => {
  const href = String(url);
  if (!href.includes('api.elevenlabs.io')) throw new Error(`unexpected fetch ${href}`);
  ttsCalls++;
  if (ttsFailure && ttsCalls >= FAIL_ON_CALL) {
    if (ttsFailure === 'quota') {
      return new Response(JSON.stringify({ detail: { status: 'quota_exceeded', message: 'This request exceeds your quota.' } }), { status: 401 });
    }
    if (ttsFailure === 'timeout') throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    throw new TypeError('fetch failed');
  }
  return new Response(new Uint8Array(64), { status: 200, headers: { 'content-type': 'audio/mpeg' } });
});

function body(teamName: string) {
  return {
    teamName,
    topics: [
      {
        headline: `${teamName} win four straight`, icon: 'Your Team',
        exchanges: [
          { speakerId: 'stats', text: 'Net rating is +9 over the stretch.' },
          { speakerId: 'hottake', text: 'RING SEASON, Marcus!' },
        ],
      },
      {
        headline: 'MVP watch', icon: 'MVP Race',
        exchanges: [
          { speakerId: 'hottake', text: 'He is the MVP. Period.' },
          { speakerId: 'stats', text: '31 PPG on 62 TS% — hard to argue.' },
        ],
      },
    ],
  };
}

function setProfile(p: Partial<Profile> = {}) {
  db.profile = { is_admin: false, podcast_credits_used: 1, podcast_credits_reset_at: future(), podcast_bonus_credits: 0, ...p };
}

const routes = [
  { name: 'BS Hoops', bucket: 'spotlight-audio-bball', load: () => import('@/../apps/bs-basketball/src/app/api/spotlight-audio/route') },
  { name: 'BS Football', bucket: 'spotlight-audio', load: () => import('@/app/api/spotlight-audio/route') },
];

describe.each(routes)('$name /api/spotlight-audio credits', ({ bucket, load }) => {
  async function post(teamName = 'Dallas') {
    const { POST } = await load();
    return POST(new Request('http://localhost/api/spotlight-audio', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body(teamName)),
    }));
  }
  const stored = (teamName = 'Dallas') => {
    const hash = crypto.createHash('md5').update(JSON.stringify({ topics: body(teamName).topics, teamName })).digest('hex');
    return storage.objects.has(`${bucket}/${hash}.mp3`);
  };

  beforeEach(() => {
    setProfile();
    db.premium = true;
    db.writes = 0;
    storage.objects.clear();
    storage.failUploads = false;
    storage.uploads = 0;
    ttsFailure = null;
    ttsCalls = 0;
    fetchMock.mockClear();
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('a fresh episode costs exactly one credit, in one profile write', async () => {
    const res = await post();
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('audio/mpeg');
    expect(ttsCalls).toBeGreaterThan(FAIL_ON_CALL);
    expect(db.profile!.podcast_credits_used).toBe(2);
    expect(db.writes).toBe(1);
    expect(stored()).toBe(true);
  });

  it('a cache hit costs nothing and never calls ElevenLabs', async () => {
    await post();
    const after = { ...db.profile! };
    db.writes = 0;
    ttsCalls = 0;

    const res = await post();
    expect(res.status).toBe(200);
    expect(ttsCalls).toBe(0);
    expect(db.writes).toBe(0);
    expect(db.profile).toEqual(after);
  });

  it('ElevenLabs 401 quota_exceeded mid-episode leaves the credit count unchanged', async () => {
    const before = { ...db.profile! };
    ttsFailure = 'quota';
    const res = await post();
    expect(res.status).toBe(402);
    expect(db.profile).toEqual(before);
    expect(stored()).toBe(false);
  });

  it.each(['timeout', 'network'] as const)('a TTS %s error leaves the credit count unchanged', async (kind) => {
    const before = { ...db.profile! };
    ttsFailure = kind;
    const res = await post();
    expect(res.status).toBe(500);
    expect(db.profile).toEqual(before);
    expect(stored()).toBe(false);
  });

  it('a failed cache upload is not charged, and the listener still gets the audio', async () => {
    const before = { ...db.profile! };
    storage.failUploads = true;
    const res = await post();
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('audio/mpeg');
    expect(storage.uploads).toBeGreaterThan(0);
    expect(db.profile).toEqual(before);
  });

  it('Retry after a failure charges once in total', async () => {
    ttsFailure = 'network';
    expect((await post()).status).toBe(500);
    ttsFailure = null;
    expect((await post()).status).toBe(200);
    expect(db.profile!.podcast_credits_used).toBe(2);
  });

  it('a failure charged to a bought episode gives the bought episode back', async () => {
    setProfile({ podcast_credits_used: LIMIT, podcast_bonus_credits: 2 });
    const before = { ...db.profile! };
    ttsFailure = 'quota';
    await post();
    expect(db.profile).toEqual(before);
  });

  it('a user with no credits left is refused before any ElevenLabs call', async () => {
    setProfile({ podcast_credits_used: LIMIT, podcast_bonus_credits: 0 });
    const before = { ...db.profile! };
    const res = await post();
    expect(res.status).toBe(402);
    expect(((await res.json()) as { error: string }).error).toBe('Monthly podcast credits exhausted');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(db.profile).toEqual(before);
  });

  it('a Free-tier user is refused (403) before any ElevenLabs call', async () => {
    db.premium = false;
    const res = await post();
    expect(res.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('an admin is never charged, on success or failure', async () => {
    setProfile({ is_admin: true, podcast_credits_used: LIMIT, podcast_bonus_credits: 0 });
    const before = { ...db.profile! };
    expect((await post('Boston')).status).toBe(200);
    ttsFailure = 'quota';
    await post('Denver');
    expect(db.writes).toBe(0);
    expect(db.profile).toEqual(before);
  });

  it('two concurrent requests for the same episode cost one credit in total', async () => {
    const [a, b] = await Promise.all([post(), post()]);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(db.profile!.podcast_credits_used).toBe(2);
  });

  it('concurrent requests for different episodes can\'t share the last credit', async () => {
    setProfile({ podcast_credits_used: LIMIT - 1 });
    const results = await Promise.all([post('Boston'), post('Denver')]);
    expect(results.map(r => r.status).sort()).toEqual([200, 402]);
    expect(db.profile!.podcast_credits_used).toBe(LIMIT);
    expect([stored('Boston'), stored('Denver')].filter(Boolean)).toHaveLength(1);
  });

  it('concurrent episodes each get charged (no free episode from a lost update)', async () => {
    const results = await Promise.all([post('Boston'), post('Denver'), post('Miami')]);
    expect(results.every(r => r.status === 200)).toBe(true);
    expect(db.profile!.podcast_credits_used).toBe(1 + 3);
  });
});

describe('BS Hoops TTS deadline', () => {
  it('every ElevenLabs call carries an abort signal, so a hung call fails (and refunds) before the function is killed', async () => {
    setProfile();
    storage.objects.clear();
    storage.failUploads = false;
    ttsFailure = null;
    fetchMock.mockClear();
    vi.stubGlobal('fetch', fetchMock);
    const { POST } = await import('@/../apps/bs-basketball/src/app/api/spotlight-audio/route');
    await POST(new Request('http://localhost/api/spotlight-audio', { method: 'POST', body: JSON.stringify(body('Utah')) }));
    expect(fetchMock.mock.calls.length).toBeGreaterThan(0);
    for (const call of fetchMock.mock.calls as unknown as [string, RequestInit][]) {
      expect(call[1].signal).toBeInstanceOf(AbortSignal);
    }
    vi.unstubAllGlobals();
  });
});
