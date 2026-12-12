import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearUserDataCache,
  getUserCachedData,
  hasUserCachedData,
  invalidateUserDataCache,
  loadUserCachedData,
} from './userDataCache.js';

test('cache entries are scoped to each user', async () => {
  await loadUserCachedData('user-1', 'jobs', async () => ['first user jobs']);
  await loadUserCachedData('user-2', 'jobs', async () => ['second user jobs']);

  assert.deepEqual(getUserCachedData('user-1', 'jobs'), ['first user jobs']);
  assert.deepEqual(getUserCachedData('user-2', 'jobs'), ['second user jobs']);
});

test('concurrent loads for one user and key share one request', async () => {
  let loadCount = 0;
  let finishLoad;
  const loader = () => {
    loadCount += 1;
    return new Promise((resolve) => {
      finishLoad = resolve;
    });
  };

  const first = loadUserCachedData('user-3', 'jobs-concurrent', loader);
  const second = loadUserCachedData('user-3', 'jobs-concurrent', loader);
  await new Promise((resolve) => setTimeout(resolve, 0));

  assert.equal(loadCount, 1);
  finishLoad(['jobs']);
  assert.deepEqual(await first, ['jobs']);
  assert.deepEqual(await second, ['jobs']);
});

test('page datasets share cached requests without rerunning their loaders', async () => {
  const keys = [
    'activeResumeMetadata',
    'resumeAnalysis',
    'resumeFixes',
    'dashboard',
    'jobs',
    'jobsPage',
    'jobMatches',
    'skillGap:1',
    'learning:1',
    'applications',
    'applicationsPage',
    'profileSkills',
    'githubProfile:octocat',
  ];
  let loadCount = 0;
  const loader = async (key) => {
    loadCount += 1;
    return { key };
  };

  await Promise.all(keys.map((key) => loadUserCachedData('user-pages', key, () => loader(key))));
  await Promise.all(keys.map((key) => loadUserCachedData('user-pages', key, () => loader(key))));

  assert.equal(loadCount, keys.length);
  keys.forEach((key) => assert.deepEqual(getUserCachedData('user-pages', key), { key }));
});

test('selective invalidation clears dependent entries but keeps unrelated page data', async () => {
  await loadUserCachedData('user-selective', 'profileSkills', async () => ['Python']);
  await loadUserCachedData('user-selective', 'jobMatches', async () => ['matches']);
  await loadUserCachedData('user-selective', 'learning:4', async () => ['learning']);
  await loadUserCachedData('user-selective', 'dashboard', async () => ['dashboard']);

  invalidateUserDataCache('user-selective', ['profileSkills', 'jobMatches', 'learning:*']);

  assert.equal(getUserCachedData('user-selective', 'profileSkills'), undefined);
  assert.equal(getUserCachedData('user-selective', 'jobMatches'), undefined);
  assert.equal(getUserCachedData('user-selective', 'learning:4'), undefined);
  assert.deepEqual(getUserCachedData('user-selective', 'dashboard'), ['dashboard']);
});

test('invalidated in-flight responses do not repopulate stale cache', async () => {
  let finishLoad;
  const staleLoad = loadUserCachedData(
    'user-1',
    'dashboard',
    () => new Promise((resolve) => {
      finishLoad = resolve;
    }),
  );
  await new Promise((resolve) => setTimeout(resolve, 0));

  invalidateUserDataCache('user-1');
  finishLoad({ stale: true });
  await staleLoad;

  assert.equal(getUserCachedData('user-1', 'dashboard'), undefined);
});

test('selective invalidation does not prevent unrelated in-flight data from caching', async () => {
  let finishLoad;
  const pending = loadUserCachedData(
    'user-selective-pending',
    'dashboard',
    () => new Promise((resolve) => {
      finishLoad = resolve;
    }),
  );
  await new Promise((resolve) => setTimeout(resolve, 0));

  invalidateUserDataCache('user-selective-pending', ['profileSkills']);
  finishLoad({ ready: true });
  await pending;

  assert.deepEqual(getUserCachedData('user-selective-pending', 'dashboard'), { ready: true });
});

test('logout clearing removes a user cache entry', async () => {
  await loadUserCachedData('user-1', 'jobs', async () => ['jobs']);
  assert.equal(hasUserCachedData('user-1', 'jobs'), true);
  clearUserDataCache('user-1');

  assert.equal(hasUserCachedData('user-1', 'jobs'), false);
  assert.equal(getUserCachedData('user-1', 'jobs'), undefined);
});
