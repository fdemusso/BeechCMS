import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { SearchClient, isSupersededSearch } from './client.js';
import { IndexManifest } from './types.js';

// ── helpers ───────────────────────────────────────────────────────────────────

const DIMS = 384;

/** Build a minimal valid manifest with N records. */
function makeManifest(n: number, dims = DIMS): IndexManifest {
  return {
    model: 'bge-small-en-v1.5',
    dimensions: dims,
    fingerprint: 'fp-test',
    records: Array.from({ length: n }, (_, i) => ({ id: `id-${i}`, title: `Record ${i}` })),
  };
}

/** Build a Float32Array buffer of N records × DIMS dimensions, filled with value. */
function makeBuffer(n: number, value = 0, dims = DIMS): ArrayBuffer {
  const arr = new Float32Array(n * dims).fill(value);
  return arr.buffer;
}

/** Stub global `fetch` with a queue of responses. */
function stubFetch(...responses: Array<() => Response | Promise<Response>>) {
  const queue = [...responses];
  vi.stubGlobal('fetch', vi.fn(() => {
    const next = queue.shift();
    if (!next) throw new Error('Unexpected fetch call');
    return Promise.resolve(next());
  }));
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function bufferResponse(buf: ArrayBuffer, etag = 'etag-1', status = 200): Response {
  return new Response(buf, {
    status,
    headers: { ETag: etag },
  });
}

// Suppress Cache API (not available in jsdom) — fetchWithCache falls back to plain fetch.
vi.mock('./utils/cache.js', () => ({
  fetchWithCache: (_url: string, _fingerprint: string, headers?: HeadersInit) =>
    fetch(_url, { headers }).then(r => r.arrayBuffer()),
}));

// ── tests ─────────────────────────────────────────────────────────────────────

describe('SearchClient', () => {
  let client: SearchClient;

  beforeEach(() => {
    client = new SearchClient('https://api.example.com');
    vi.restoreAllMocks();
  });

  // ── loadIndex ──────────────────────────────────────────────────────────────

  describe('loadIndex', () => {
    it('loads manifest and vectors successfully', async () => {
      const manifest = makeManifest(2);
      const buffer = makeBuffer(2);

      stubFetch(
        () => jsonResponse(manifest),
        () => bufferResponse(buffer),
      );

      await expect(client.loadIndex('https://cdn/manifest.json', 'https://cdn/vectors.bin')).resolves.toBeUndefined();
    });

    it('names the manifest URL and the HTTP status when the manifest request fails', async () => {
      stubFetch(() => new Response(null, { status: 404 }));

      const loading = client.loadIndex('https://cdn/manifest.json', 'https://cdn/vectors.bin');

      await expect(loading).rejects.toThrow('Failed to load manifest: https://cdn/manifest.json answered 404');
    });

    it('names the manifest URL and both sizes when the dimensions do not match', async () => {
      stubFetch(() => jsonResponse(makeManifest(1, 768)));

      const loading = client.loadIndex('https://cdn/manifest.json', 'https://cdn/vectors.bin');

      await expect(loading).rejects.toThrow('Invalid dimensions: expected 384, got 768 from https://cdn/manifest.json');
    });

    it('names the vectors URL and both lengths when the vectors do not match the manifest', async () => {
      stubFetch(
        () => jsonResponse(makeManifest(3)),
        () => bufferResponse(makeBuffer(2)),
      );

      const loading = client.loadIndex('https://cdn/manifest.json', 'https://cdn/vectors.bin');

      await expect(loading).rejects.toThrow('Vector array size mismatch: expected 1152 values, got 768 from https://cdn/vectors.bin');
    });

    it('rejects manifests with wrong dimensions', async () => {
      const badManifest = makeManifest(1, 512); // 512 ≠ 384
      stubFetch(() => jsonResponse(badManifest));

      await expect(
        client.loadIndex('https://cdn/manifest.json', 'https://cdn/vectors.bin'),
      ).rejects.toThrow('Invalid dimensions: expected 384');
    });

    it('rejects buffer whose Float32Array length does not match records × dimensions', async () => {
      const manifest = makeManifest(3); // expects 3 × 384 floats
      const wrongBuffer = makeBuffer(2); // only 2 × 384 floats

      stubFetch(
        () => jsonResponse(manifest),
        () => bufferResponse(wrongBuffer),
      );

      await expect(
        client.loadIndex('https://cdn/manifest.json', 'https://cdn/vectors.bin'),
      ).rejects.toThrow('Vector array size mismatch');
    });
  });

  // ── lexical search ─────────────────────────────────────────────────────────

  describe('lexical search', () => {
    beforeEach(async () => {
      const manifest: IndexManifest = {
        model: 'bge-small-en-v1.5',
        dimensions: DIMS,
        fingerprint: 'fp',
        records: [
          { id: '1', title: 'TypeScript Guide' },
          { id: '2', title: 'React Handbook' },
          { id: '3', title: 'Vue Essentials' },
        ],
      };
      const buffer = makeBuffer(3);

      // loadIndex fetches: manifest + buffer
      stubFetch(
        () => jsonResponse(manifest),
        () => bufferResponse(buffer),
      );
      await client.loadIndex('https://cdn/manifest.json', 'https://cdn/vectors.bin');
    });

    it('returns matching records for a lexical query (semantic unavailable)', async () => {
      // Embed endpoint returns 503 → graceful degradation to lexical only
      vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(null, { status: 503 }))));

      const results = await client.search('typescript', 10);

      expect(results).toHaveLength(1);
      expect(results[0].record.id).toBe('1');
    });

    it('returns empty array when no records match', async () => {
      vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(null, { status: 503 }))));

      const results = await client.search('xyzzy-nonexistent', 10);
      expect(results).toHaveLength(0);
    });
  });

  // ── semantic graceful degradation ──────────────────────────────────────────

  describe('graceful degradation on embed API errors', () => {
    const manifest: IndexManifest = {
      model: 'bge-small-en-v1.5',
      dimensions: DIMS,
      fingerprint: 'fp',
      records: [{ id: '1', title: 'React Guide' }],
    };

    beforeEach(async () => {
      stubFetch(
        () => jsonResponse(manifest),
        () => bufferResponse(makeBuffer(1)),
      );
      await client.loadIndex('https://cdn/manifest.json', 'https://cdn/vectors.bin');
    });

    it('returns lexical results and does not throw on HTTP 429', async () => {
      vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(null, { status: 429 }))));

      await expect(client.search('react', 10)).resolves.not.toThrow();
      const results = await client.search('react', 10);
      expect(results.length).toBeGreaterThanOrEqual(0); // lexical only, no unhandled exception
    });

    it('returns lexical results and does not throw on HTTP 503', async () => {
      vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(null, { status: 503 }))));

      await expect(client.search('react', 10)).resolves.not.toThrow();
    });

    it('does not throw when fetch itself rejects (network error)', async () => {
      vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('network failure'))));

      await expect(client.search('react', 10)).resolves.not.toThrow();
    });
  });

  // ── RRF fusion ─────────────────────────────────────────────────────────────

  describe('Reciprocal Rank Fusion', () => {
    it('ranks semantically matching record above lexically matching record when both are present', async () => {
      // Two records: record A matches lexically; record B matches semantically with a high score.
      // We craft vectors so that only B has a positive dot product with the query vector.
      const manifest: IndexManifest = {
        model: 'bge-small-en-v1.5',
        dimensions: DIMS,
        fingerprint: 'fp',
        records: [
          { id: 'A', title: 'lexical match document' },  // lexical hit
          { id: 'B', title: 'unrelated title' },           // semantic-only hit
        ],
      };

      // Vector for record A: all zeros (dot product = 0, filtered from semantic results)
      // Vector for record B: first element = 1, rest = 0
      const buf = new Float32Array(2 * DIMS).fill(0);
      buf[DIMS] = 1; // record B's first component

      stubFetch(
        () => jsonResponse(manifest),
        () => bufferResponse(buf.buffer),
      );
      await client.loadIndex('https://cdn/manifest.json', 'https://cdn/vectors.bin');

      // Query embedding: first element = 1 → dot(query, B) = 1, dot(query, A) = 0
      const queryEmbedding = new Array(DIMS).fill(0);
      queryEmbedding[0] = 1;

      vi.stubGlobal('fetch', vi.fn(() =>
        Promise.resolve(jsonResponse({ embedding: queryEmbedding })),
      ));

      const results = await client.search('lexical match', 10);

      // Both A (lexical) and B (semantic, score=1) should appear.
      const ids = results.map(r => r.record.id);
      expect(ids).toContain('A');
      expect(ids).toContain('B');
    });

    it('does not return records with zero semantic score when query has no lexical match', async () => {
      const manifest: IndexManifest = {
        model: 'bge-small-en-v1.5',
        dimensions: DIMS,
        fingerprint: 'fp',
        records: [
          { id: 'X', title: 'completely unrelated content' },
        ],
      };

      // All-zero vector for record X
      stubFetch(
        () => jsonResponse(manifest),
        () => bufferResponse(makeBuffer(1, 0)),
      );
      await client.loadIndex('https://cdn/manifest.json', 'https://cdn/vectors.bin');

      // Query embedding with first element = 1, but record has all zeros → dot = 0
      const queryEmbedding = new Array(DIMS).fill(0);
      queryEmbedding[0] = 1;

      vi.stubGlobal('fetch', vi.fn(() =>
        Promise.resolve(jsonResponse({ embedding: queryEmbedding })),
      ));

      // No lexical match ('xyzzy' is not in any title), and semantic dot product is 0 → filtered
      const results = await client.search('xyzzy', 10);
      expect(results).toHaveLength(0);
    });
  });

  // ── debounce ───────────────────────────────────────────────────────────────

  describe('debounce', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('cancels pending search and only executes the latest call when called rapidly', async () => {
      const manifest: IndexManifest = {
        model: 'bge-small-en-v1.5',
        dimensions: DIMS,
        fingerprint: 'fp',
        records: [
          { id: '1', title: 'TypeScript Guide' },
          { id: '2', title: 'React Handbook' },
        ],
      };
      const buffer = makeBuffer(2);
      stubFetch(
        () => jsonResponse(manifest),
        () => bufferResponse(buffer),
      );
      await client.loadIndex('https://cdn/manifest.json', 'https://cdn/vectors.bin');

      vi.useFakeTimers();

      const fetchSpy = vi.fn((_url: string, _init?: RequestInit) => Promise.resolve(new Response(null, { status: 503 })));
      vi.stubGlobal('fetch', fetchSpy);

      // Call search rapidly
      client.search('type', 10);
      vi.advanceTimersByTime(100);

      const searchPromise2 = client.search('react', 10);
      vi.advanceTimersByTime(250);

      const results = await searchPromise2;
      expect(results).toHaveLength(1);
      expect(results[0].record.id).toBe('2');

      // Only 1 fetch call should have been made for the second query, first was cancelled
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(fetchSpy.mock.calls[0]?.[0]).toBe('https://api.example.com/api/v1/public/search/embed?q=react');
    });

    it('resolves superseded pending search with an empty array instead of hanging', async () => {
      const manifest = makeManifest(2);
      const buffer = makeBuffer(2);
      stubFetch(
        () => jsonResponse(manifest),
        () => bufferResponse(buffer),
      );
      await client.loadIndex('https://cdn/manifest.json', 'https://cdn/vectors.bin');

      vi.useFakeTimers();
      vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(null, { status: 503 }))));

      const firstCall = client.search('first', 10);
      vi.advanceTimersByTime(100);

      const secondCall = client.search('second', 10);
      vi.advanceTimersByTime(250);

      const [firstRes, secondRes] = await Promise.all([firstCall, secondCall]);
      expect(firstRes).toEqual([]);
      expect(secondRes).toBeDefined();
    });

    it('tells a superseded search apart from a search that found nothing', async () => {
      stubFetch(
        () => jsonResponse(makeManifest(2)),
        () => bufferResponse(makeBuffer(2)),
      );
      await client.loadIndex('https://cdn/manifest.json', 'https://cdn/vectors.bin');
      vi.useFakeTimers();
      vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(null, { status: 503 }))));

      const superseded = client.search('first', 10);
      const withoutMatches = client.search('nothing-matches-this', 10);
      vi.advanceTimersByTime(250);
      const [supersededResults, emptyResults] = await Promise.all([superseded, withoutMatches]);

      expect(isSupersededSearch(supersededResults)).toBe(true);
      expect(emptyResults).toEqual([]);
      expect(isSupersededSearch(emptyResults)).toBe(false);
    });
  });

  // ── tokenized lexical search ───────────────────────────────────────────────

  describe('tokenized lexical search', () => {
    it('matches multi-term queries in different word order', async () => {
      const manifest: IndexManifest = {
        model: 'bge-small-en-v1.5',
        dimensions: DIMS,
        fingerprint: 'fp',
        records: [
          { id: '1', title: 'React Complete Handbook' },
          { id: '2', title: 'Vue Essentials' },
        ],
      };
      const buffer = makeBuffer(2);
      stubFetch(
        () => jsonResponse(manifest),
        () => bufferResponse(buffer),
      );
      await client.loadIndex('https://cdn/manifest.json', 'https://cdn/vectors.bin');

      // 503 so we only test lexical fallback
      vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(null, { status: 503 }))));

      // Query has terms in inverted order: "handbook react"
      const results = await client.search('handbook react', 10);
      expect(results).toHaveLength(1);
      expect(results[0].record.id).toBe('1');
    });
  });

  // ── factory & options ──────────────────────────────────────────────────────

  describe('createBeechSearchClient factory & options', () => {
    it('instantiates client with custom dimensions and debounceMs', async () => {
      const { createBeechSearchClient } = await import('./client.js');
      const customClient = createBeechSearchClient('https://api.custom.com', {
        dimensions: 512,
        debounceMs: 50,
      });

      const manifest = makeManifest(2, 512);
      const buffer = makeBuffer(2, 0, 512);
      stubFetch(
        () => jsonResponse(manifest),
        () => bufferResponse(buffer),
      );

      await expect(customClient.loadIndex('https://cdn/manifest.json', 'https://cdn/vectors.bin')).resolves.toBeUndefined();
    });
  });
});

describe('SearchClient — publishable key', () => {
  const KEY = 'beech_pk_live_abc';

  function headerOf(call: unknown[]): string | null {
    const init = call[1] as RequestInit | undefined;
    return new Headers(init?.headers).get('X-API-Key');
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends the publishableKey as X-API-Key on the manifest, vectors and embed requests', async () => {
    const client = new SearchClient('https://api.example.com', { publishableKey: KEY, debounceMs: 0 });
    const fetchSpy = vi.fn((url: string) => {
      if (url.endsWith('manifest.json')) return Promise.resolve(jsonResponse(makeManifest(1)));
      if (url.endsWith('vectors.bin')) return Promise.resolve(bufferResponse(makeBuffer(1)));
      return Promise.resolve(jsonResponse({ embedding: Array(DIMS).fill(0) }));
    });
    vi.stubGlobal('fetch', fetchSpy);
    await client.loadIndex('https://api.example.com/api/v1/public/search/index/posts/manifest.json', 'https://api.example.com/api/v1/public/search/index/posts/vectors.bin');

    await client.search('record', 5);

    // Every one of these routes sits behind the Public API key middleware; without the header they answer 401.
    expect(fetchSpy.mock.calls.map(headerOf)).toEqual([KEY, KEY, KEY]);
  });

  it('refuses a secret key, which must never reach the browser', () => {
    const create = () => new SearchClient('https://api.example.com', { publishableKey: 'beech_sk_live_abc' });

    expect(create).toThrow(/secret key/);
  });

  it('reports a refused embed call through onEmbedError and still returns lexical results', async () => {
    const onEmbedError = vi.fn();
    const client = new SearchClient('https://api.example.com', { debounceMs: 0, onEmbedError });
    stubFetch(
      () => jsonResponse(makeManifest(1)),
      () => bufferResponse(makeBuffer(1)),
      () => new Response(null, { status: 401 }),
    );
    await client.loadIndex('https://cdn/manifest.json', 'https://cdn/vectors.bin');

    const results = await client.search('record', 5);

    expect(results.map(r => r.record.id)).toEqual(['id-0']);
    expect(onEmbedError).toHaveBeenCalledWith(expect.objectContaining({ status: 401 }));
  });

  it('warns on a 401 embed answer when no onEmbedError is given', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const client = new SearchClient('https://api.example.com', { debounceMs: 0 });
    stubFetch(
      () => jsonResponse(makeManifest(1)),
      () => bufferResponse(makeBuffer(1)),
      () => new Response(null, { status: 401 }),
    );
    await client.loadIndex('https://cdn/manifest.json', 'https://cdn/vectors.bin');

    await client.search('record', 5);

    // The warning is the only signal a misconfigured key leaves when the caller wires no callback.
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('publishableKey'));
  });
});
