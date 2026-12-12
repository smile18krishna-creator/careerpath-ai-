import test from 'node:test';
import assert from 'node:assert/strict';
import {
  fetchWithCache,
  getCached,
  invalidateCache,
  setCached,
} from './apiCache.js';

const createStorage = () => {
  const values = new Map();
  return {
    get length() {
      return values.size;
    },
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => values.delete(key),
    setItem: (key, value) => values.set(key, value),
  };
};

test('cache entries stay isolated by user', () => {
  setCached('dashboard', { name: 'A' }, 'cache-user-a');
  setCached('dashboard', { name: 'B' }, 'cache-user-b');

  assert.deepEqual(getCached('dashboard', 'cache-user-a'), { name: 'A' });
  assert.deepEqual(getCached('dashboard', 'cache-user-b'), { name: 'B' });
});

test('fetchWithCache reuses cached data and only forceRefresh calls fetcher again', async () => {
  let fetchCount = 0;
  const fetcher = async () => {
    fetchCount += 1;
    return { fetchCount };
  };

  assert.deepEqual(await fetchWithCache('dashboard:test', fetcher, { userId: 'cache-fetch' }), {
    fetchCount: 1,
  });
  assert.deepEqual(await fetchWithCache('dashboard:test', fetcher, { userId: 'cache-fetch' }), {
    fetchCount: 1,
  });
  assert.deepEqual(await fetchWithCache('dashboard:test', fetcher, {
    userId: 'cache-fetch',
    forceRefresh: true,
  }), { fetchCount: 2 });
  assert.equal(fetchCount, 2);
});

test('concurrent cache misses share one request', async () => {
  let fetchCount = 0;
  let finishRequest;
  const fetcher = () => {
    fetchCount += 1;
    return new Promise((resolve) => {
      finishRequest = resolve;
    });
  };

  const first = fetchWithCache('jobs:concurrent', fetcher, { userId: 'cache-concurrent' });
  const second = fetchWithCache('jobs:concurrent', fetcher, { userId: 'cache-concurrent' });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(fetchCount, 1);
  finishRequest(['jobs']);

  assert.deepEqual(await first, ['jobs']);
  assert.deepEqual(await second, ['jobs']);
});

test('sessionStorage hydrates entries after module reload and invalidation removes entries', async () => {
  const originalWindow = globalThis.window;
  const sessionStorage = createStorage();
  globalThis.window = {
    localStorage: createStorage(),
    sessionStorage,
  };

  try {
    setCached('dashboard:navigation', { ready: true }, 'cache-navigation');
    const reloadedCache = await import(`./apiCache.js?reload=${Date.now()}`);

    assert.deepEqual(reloadedCache.getCached('dashboard:navigation', 'cache-navigation'), {
      ready: true,
    });
    reloadedCache.invalidateCache(['dashboard:*'], 'cache-navigation');
    assert.equal(reloadedCache.getCached('dashboard:navigation', 'cache-navigation'), undefined);
  } finally {
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
  }
});

test('invalidation prevents stale in-flight requests from being cached', async () => {
  let finishRequest;
  const request = fetchWithCache('dashboard:pending', () => new Promise((resolve) => {
    finishRequest = resolve;
  }), { userId: 'cache-pending' });

  await new Promise((resolve) => setTimeout(resolve, 0));
  invalidateCache('dashboard:pending', 'cache-pending');
  finishRequest({ stale: true });
  await request;

  assert.equal(getCached('dashboard:pending', 'cache-pending'), undefined);
});
