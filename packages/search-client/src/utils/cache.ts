const CACHE_NAME = 'beechcms-vector-cache';
const IDB_NAME = 'beechcms-idb-cache';
const IDB_STORE = 'vectors';

interface CacheEntry {
  buffer: ArrayBuffer;
  etag: string | null;
}

/** Either method may reject: storage can be full, blocked or missing. */
interface IndexCache {
  read(url: string): Promise<CacheEntry | undefined>;
  write(url: string, entry: CacheEntry): Promise<void>;
}

const cacheApi: IndexCache = {
  async read(url) {
    const cache = await caches.open(CACHE_NAME);
    const response = await cache.match(url);
    if (!response) return undefined;
    return { buffer: await response.arrayBuffer(), etag: response.headers.get('ETag') };
  },
  async write(url, { buffer, etag }) {
    const cache = await caches.open(CACHE_NAME);
    await cache.put(url, new Response(buffer, { headers: etag ? { ETag: etag } : {} }));
  },
};

function openIndexedDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      return reject(new Error('IndexedDB not available'));
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(IDB_STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** Runs one request and settles with its transaction: a full quota can abort the commit after the request succeeded. */
async function withStore<T>(mode: IDBTransactionMode, request: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openIndexedDB();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, mode);
      const req = request(tx.objectStore(IDB_STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

const indexedDbCache: IndexCache = {
  read: (url) => withStore<CacheEntry | undefined>('readonly', (store) => store.get(url)),
  async write(url, entry) {
    await withStore('readwrite', (store) => store.put(entry, url));
  },
};

/**
 * Returns the index at `url`, from the browser cache when the server answers `304`. The cache only
 * saves bandwidth: when the browser refuses it, the index is downloaded and returned all the same.
 *
 * `etag` is the version the caller expects, and a cached copy of any other version is not used.
 * `headers` are sent on every request (e.g. `X-API-Key` for the Worker-served index).
 */
export async function fetchWithCache(url: string, etag?: string, headers?: HeadersInit): Promise<ArrayBuffer> {
  const cache = typeof caches !== 'undefined' ? cacheApi : indexedDbCache;
  const stored = await cache.read(url).catch(() => undefined);
  const cached = stored && (!etag || stored.etag === etag) ? stored : undefined;

  const requestHeaders = new Headers(headers);
  if (cached?.etag) requestHeaders.set('If-None-Match', cached.etag);

  const response = await fetch(url, { headers: requestHeaders });

  if (response.status === 304 && cached) {
    return cached.buffer;
  }

  if (!response.ok) {
    throw new Error(`Failed to fetch ${url}: ${response.status}`);
  }

  const buffer = await response.arrayBuffer();
  await cache.write(url, { buffer, etag: etag ?? response.headers.get('ETag') }).catch(() => undefined);
  return buffer;
}
