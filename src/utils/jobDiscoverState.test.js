import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EMPTY_JOB_FILTERS,
  INITIAL_JOB_FILTERS,
  JOB_DISCOVER_SESSION_KEY,
  persistJobDiscoverState,
  readJobDiscoverState,
  selectTargetRole,
} from './jobDiscoverState.js';

const createStorage = () => {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
};

test('restores persisted draft filters, applied filters, slider, score, and sort toggle', () => {
  const storage = createStorage();
  const state = {
    filters: {
      ...INITIAL_JOB_FILTERS,
      search: 'data',
      roles: 'Data Engineer',
      experience: 'mid',
      years: 6,
      yearsActive: true,
      score: 85,
    },
    appliedFilters: { ...EMPTY_JOB_FILTERS, search: 'data', roles: 'Data Engineer' },
    showHighestFirst: false,
  };

  persistJobDiscoverState(state, storage);

  assert.deepEqual(readJobDiscoverState(storage), state);
});

test('uses defaults for absent or malformed session data', () => {
  const storage = createStorage();
  assert.deepEqual(readJobDiscoverState(storage), {
    filters: INITIAL_JOB_FILTERS,
    appliedFilters: INITIAL_JOB_FILTERS,
    showHighestFirst: true,
  });
  assert.equal(INITIAL_JOB_FILTERS.score, 0);
  storage.setItem(JOB_DISCOVER_SESSION_KEY, '{bad json');
  assert.equal(readJobDiscoverState(storage).showHighestFirst, true);
});

test('clear state removes the Job Discover session entry', () => {
  const storage = createStorage();
  storage.setItem(JOB_DISCOVER_SESSION_KEY, 'previous state');

  persistJobDiscoverState({
    filters: EMPTY_JOB_FILTERS,
    appliedFilters: EMPTY_JOB_FILTERS,
    showHighestFirst: true,
  }, storage);

  assert.equal(storage.getItem(JOB_DISCOVER_SESSION_KEY), null);
});

test('migrates older multi-select experience state to its latest selected level', () => {
  const storage = createStorage();
  storage.setItem(JOB_DISCOVER_SESSION_KEY, JSON.stringify({
    filters: { ...INITIAL_JOB_FILTERS, experience: ['entry', 'senior'] },
  }));

  const migrated = readJobDiscoverState(storage).filters;
  assert.equal(migrated.experience, 'senior');
  assert.equal(migrated.years, 8);
});

test('selecting a target role replaces the old role and selecting it again clears it', () => {
  assert.equal(selectTargetRole('', 'Backend Developer'), 'Backend Developer');
  assert.equal(selectTargetRole('Backend Developer', 'Cyber Security Engineer'), 'Cyber Security Engineer');
  assert.equal(selectTargetRole('Cyber Security Engineer', 'Cyber Security Engineer'), '');
});

test('migrates legacy multi-role sessions to the first saved role', () => {
  const storage = createStorage();
  storage.setItem(JOB_DISCOVER_SESSION_KEY, JSON.stringify({
    filters: { ...INITIAL_JOB_FILTERS, roles: ['Backend Developer', 'DevOps Engineer'] },
    appliedFilters: { ...INITIAL_JOB_FILTERS, roles: ['Cloud Architect', 'Full Stack Engineer'] },
  }));

  const migrated = readJobDiscoverState(storage);
  assert.equal(migrated.filters.roles, 'Backend Developer');
  assert.equal(migrated.appliedFilters.roles, 'Cloud Architect');
});