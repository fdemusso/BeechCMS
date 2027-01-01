import { describe, it, expect, vi, afterEach } from 'vitest';
import { fetchWithCache } from './cache.js';

const URL_UNDER_TEST = 'https://example.com/vectors.bin';

/** Byte length tells the downloaded index apart from the cached one. */
const DOWNLOADED_BYTES = 8;
const CACHED_BYTES = 16;

interface Entry {
  buffer: ArrayBuffer;
  etag: string | null;
}

interface IdbFailures {
  open?: boolean;
  read?: boolean;
  /** The request itself is refused. */
  write?: boolean;
  /** The request succeeds and the quota aborts the transaction at commit. */
  commit?: boolean;
}

interface FakeRequest {
  result?: unknown;
  error?: Error;
  onsuccess?: () => void;
  onerror?: () => void;
}

/** The subset of IndexedDB the cache uses, with events fired on the microtask queue as a browser would. */
function fakeIndexedDB(failures: IdbFailures = {}) {
  const entries = new Map<string, Entry>();
  const connections = { opened: 0, closed: 0 };
  const quota = () => new Error('QuotaExceededError');

  function transaction() {
    const tx: { error?: Error; oncomplete?: () => void; onabort?: () => void; objectStore?: () => unknown } = {};
    const run = (failed: boolean, work: () => unknown, abortsAtCommit: boolean) => {
      const request: FakeRequest = {};
      queueMicrotask(() => {
        if (failed) {
          request.error = tx.error = quota();
          request.onerror?.();
          tx.onabort?.();
          return;
        }
        if (!abortsAtCommit) request.result = work();
        request.onsuccess?.();
        if (abortsAtCommit) {
          tx.error = quota();
          tx.onabort?.();
        } else {
          tx.oncomplete?.();
        }
      });
      return request;
    };
    tx.objectStore = () => ({
      get: (key: string) => run(failures.read === true, () => entries.get(key), false),
      put: (value: Entry, key: string) =>
        run(failures.write === true, () => { entries.set(key, value); }, failures.commit === true),
    });
    return tx;
  }

  const factory = {
    open: () => {
      const request: FakeRequest = {};
      queueMicrotask(() => {
        if (failures.open) {
          request.error = new Error('SecurityError');
          request.onerror?.();
          return;
        }
        connections.opened += 1;
        request.result = { close: () => { connections.closed += 1; }, transaction };
        request.onsuccess?.();
      });
      return request;
    },
  };

  return { factory, connections };
}

/** A Cache API store that keeps what is put into it. */
function fakeCaches(initial?: Response) {
  let stored = initial;
  const cache = {
    match: vi.fn(async () => stored?.clone()),
    put: vi.fn(async (_url: string, response: Response) => { stored = response; }),
  };
  return { storage: { open: vi.fn(async () => cache) }, cache };
}

/** Serves the index, with no readable ETag unless one is given, and records each request's headers. */
function serveIndex(options: { status?: number; etag?: string } = {}) {
  const requests: Headers[] = [];
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
    requests.push(new Headers(init?.headers));
    if (options.status === 304) return new Response(null, { status: 304 });
    const headers: HeadersInit = options.etag ? { ETag: options.etag } : {};
    return new Response(new ArrayBuffer(DOWNLOADED_BYTES), { status: 200, headers });
  }));
  return requests;
}

function cachedResponse(etag: string): Response {
  return new Response(new ArrayBuffer(CACHED_BYTES), { headers: { ETag: etag } });
}

describe('fetchWithCache', () => {
  afterEach(() => vi.unstubAllGlobals());

  describe('through the Cache API', () => {
    it('sends no If-None-Match on a cache miss, even with an expected version', async () => {
      vi.stubGlobal('caches', fakeCaches().storage);
      const requests = serveIndex();

      const result = await fetchWithCache(URL_UNDER_TEST, 'v1');

      expect(result.byteLength).toBe(DOWNLOADED_BYTES);
      expect(requests[0].has('If-None-Match')).toBe(false);
    });

    it('answers a 304 with the cached bytes of the expected version', async () => {
      vi.stubGlobal('caches', fakeCaches(cachedResponse('v1')).storage);
      const requests = serveIndex({ status: 304 });

      const result = await fetchWithCache(URL_UNDER_TEST, 'v1');

      expect(result.byteLength).toBe(CACHED_BYTES);
      expect(requests[0].get('If-None-Match')).toBe('v1');
    });

    it('revalidates with the cached ETag when no version is expected', async () => {
      vi.stubGlobal('caches', fakeCaches(cachedResponse('cached-etag')).storage);
      const requests = serveIndex({ status: 304 });

      const result = await fetchWithCache(URL_UNDER_TEST);

      expect(result.byteLength).toBe(CACHED_BYTES);
      expect(requests[0].get('If-None-Match')).toBe('cached-etag');
    });

    // A failed write leaves the older index behind: asking the server about the new version would
    // earn a 304 and hand back the old bytes.
    it('downloads again when the cached bytes are not the expected version', async () => {
      vi.stubGlobal('caches', fakeCaches(cachedResponse('v1')).storage);
      const requests = serveIndex();

      const result = await fetchWithCache(URL_UNDER_TEST, 'v2');

      expect(result.byteLength).toBe(DOWNLOADED_BYTES);
      expect(requests[0].has('If-None-Match')).toBe(false);
    });

    // A cross-origin ETag is unreadable without Access-Control-Expose-Headers.
    it('revalidates a download that carried no readable ETag by its expected version', async () => {
      vi.stubGlobal('caches', fakeCaches().storage);
      serveIndex();
      await fetchWithCache(URL_UNDER_TEST, 'v1');
      const requests = serveIndex({ status: 304 });

      const result = await fetchWithCache(URL_UNDER_TEST, 'v1');

      expect(result.byteLength).toBe(DOWNLOADED_BYTES);
      expect(requests[0].get('If-None-Match')).toBe('v1');
    });

    it.each([
      ['caches.open rejects', () => ({ open: () => Promise.reject(new Error('SecurityError')) })],
      ['cache.match rejects', () => {
        const { storage, cache } = fakeCaches();
        cache.match.mockRejectedValue(new Error('UnknownError'));
        return storage;
      }],
      ['the cached body cannot be read', () => {
        const { storage, cache } = fakeCaches();
        const broken = Object.assign(cachedResponse('v1'), { arrayBuffer: () => Promise.reject(new Error('UnknownError')) });
        cache.match.mockResolvedValue(broken);
        return storage;
      }],
      ['cache.put rejects', () => {
        const { storage, cache } = fakeCaches();
        cache.put.mockRejectedValue(new Error('QuotaExceededError'));
        return storage;
      }],
    ])('returns the downloaded index when %s', async (_label, buildStorage) => {
      vi.stubGlobal('caches', buildStorage());
      const requests = serveIndex();

      const result = await fetchWithCache(URL_UNDER_TEST, 'v1');

      expect(result.byteLength).toBe(DOWNLOADED_BYTES);
      expect(requests[0].has('If-None-Match')).toBe(false);
    });
  });

  describe('through IndexedDB', () => {
    it.each<[string, IdbFailures]>([
      ['the database cannot be opened', { open: true }],
      ['the read fails', { read: true }],
      ['the write fails', { write: true }],
      ['the transaction aborts at commit', { commit: true }],
    ])('returns the downloaded index when %s', async (_label, failures) => {
      vi.stubGlobal('caches', undefined);
      vi.stubGlobal('indexedDB', fakeIndexedDB(failures).factory);
      serveIndex();

      const result = await fetchWithCache(URL_UNDER_TEST, 'v1');

      expect(result.byteLength).toBe(DOWNLOADED_BYTES);
    });

    it('returns the downloaded index when the browser has no IndexedDB', async () => {
      vi.stubGlobal('caches', undefined);
      vi.stubGlobal('indexedDB', undefined);
      serveIndex();

      const result = await fetchWithCache(URL_UNDER_TEST, 'v1');

      expect(result.byteLength).toBe(DOWNLOADED_BYTES);
    });

    it('answers a 304 with the stored bytes', async () => {
      vi.stubGlobal('caches', undefined);
      vi.stubGlobal('indexedDB', fakeIndexedDB().factory);
      serveIndex();
      await fetchWithCache(URL_UNDER_TEST, 'v1');
      const requests = serveIndex({ status: 304 });

      const result = await fetchWithCache(URL_UNDER_TEST, 'v1');

      expect(result.byteLength).toBe(DOWNLOADED_BYTES);
      expect(requests[0].get('If-None-Match')).toBe('v1');
    });

    it.each<[string, IdbFailures]>([
      ['every operation succeeds', {}],
      ['the read and the write fail', { read: true, write: true }],
    ])('closes every connection it opens when %s', async (_label, failures) => {
      vi.stubGlobal('caches', undefined);
      const idb = fakeIndexedDB(failures);
      vi.stubGlobal('indexedDB', idb.factory);
      serveIndex();

      await fetchWithCache(URL_UNDER_TEST, 'v1');

      expect(idb.connections).toEqual({ opened: 2, closed: 2 });
    });
  });

  it.each([
    ['the Cache API', () => fakeCaches().storage],
    ['IndexedDB', () => undefined],
  ])('sends the given headers on the request through %s', async (_label, buildStorage) => {
    vi.stubGlobal('caches', buildStorage());
    vi.stubGlobal('indexedDB', fakeIndexedDB().factory);
    const requests = serveIndex();

    await fetchWithCache(URL_UNDER_TEST, 'v1', { 'X-API-Key': 'beech_pk_live_abc' });

    expect(requests[0].get('X-API-Key')).toBe('beech_pk_live_abc');
  });
});
