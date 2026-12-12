import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearTargetRoleSearch,
  filterTargetJobs,
  getTargetJobOptionContent,
  getTargetRoleState,
  getTargetRoleKeyAction,
  INITIAL_TARGET_ROLE_SEARCH,
  persistTargetRoleSearch,
  persistTargetRoleState,
  resolveTargetJobId,
  selectTargetJob,
  TARGET_ROLE_SEARCH_PLACEHOLDER,
} from './targetRoleAutocomplete.js';

const jobs = [
  { id: 1, title: 'Full Stack Developer', company: 'Capco', skills: ['React', 'Node.js'] },
  { id: 2, title: 'Backend Engineer', company: 'Northstar', role: 'Data Platform', required_skills: [{ name: 'Python' }] },
  { id: 3, title: 'Data Analyst', company: 'Acme', skills: ['SQL'] },
  { id: 4, title: 'QA Engineer', company: 'Delta Labs' },
];

test('filters target jobs by case-insensitive partial tokens across job fields', () => {
  assert.deepEqual(filterTargetJobs(jobs, 'full cap'), [jobs[0]]);
  assert.deepEqual(filterTargetJobs(jobs, 'DATA PLATFORM'), [jobs[1]]);
  assert.deepEqual(filterTargetJobs(jobs, 'react'), []);
  assert.deepEqual(filterTargetJobs(jobs, ''), jobs);
});

test('ranks word-prefix matches ahead of substring-only matches for a one-letter query', () => {
  const targetJobs = [
    { id: 1, title: 'Cloud Engineer', company: 'Acme' },
    { id: 2, title: 'Developer', company: 'Acme' },
    { id: 3, title: 'Backend Engineer', role: 'Data Engineer', company: 'Acme' },
    { id: 4, title: 'QA Engineer', company: 'Delta Labs' },
    { id: 5, title: 'QA Analyst', company: 'Acme' },
  ];

  assert.deepEqual(
    filterTargetJobs(targetJobs, 'd').map((job) => job.id),
    [2, 3, 4, 1],
  );
});

test('starts with an empty target job search and the Skill Gaps placeholder', () => {
  assert.equal(INITIAL_TARGET_ROLE_SEARCH, '');
  assert.equal(TARGET_ROLE_SEARCH_PLACEHOLDER, 'Search your Skill Gaps & Learning Plan');
});

test('returns every available job for an empty search and includes matches beyond the first eight', () => {
  const allJobs = Array.from({ length: 12 }, (_, index) => ({
    id: index + 1,
    title: index === 11 ? 'Platform Engineer' : `Role ${index + 1}`,
  }));

  assert.deepEqual(filterTargetJobs(allJobs, ''), allJobs);
  assert.deepEqual(filterTargetJobs(allJobs, 'platform'), [allJobs[11]]);
});

test('selects a target job by id', () => {
  assert.deepEqual(selectTargetJob(jobs[0]), {
    selectedJobId: '1',
  });
});

test('dropdown option content contains only the role title and company', () => {
  assert.deepEqual(getTargetJobOptionContent({
    ...jobs[0],
    readiness_percentage: 50,
    completion_percentage: 50,
  }), {
    title: 'Full Stack Developer',
    company: 'Capco',
  });
});

test('restores the search text and selected job across remounts', () => {
  const values = new Map();
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };

  persistTargetRoleState('data', '3', 'user-1', storage);
  assert.deepEqual(getTargetRoleState(jobs, 'user-1', storage), {
    selectedJobId: '3',
    searchText: 'data',
  });
  assert.equal(resolveTargetJobId([jobs[0], jobs[1]], 'user-1', storage), '1');
  assert.equal(resolveTargetJobId(jobs, 'user-2', storage), '1');
});

test('preserves empty search text and selected job when explicitly cleared', () => {
  const values = new Map();
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };

  persistTargetRoleState(clearTargetRoleSearch(), '2', 'user-1', storage);

  assert.deepEqual(getTargetRoleState(jobs, 'user-1', storage), {
    selectedJobId: '2',
    searchText: '',
  });
});

test('updating the search text preserves an already saved target job', () => {
  const values = new Map();
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };

  persistTargetRoleState('old query', '3', 'user-1', storage);
  persistTargetRoleSearch('new query', '1', 'user-1', storage);

  assert.deepEqual(getTargetRoleState(jobs, 'user-1', storage), {
    selectedJobId: '3',
    searchText: 'new query',
  });
});
test('Enter selects the active suggestion and Escape only closes the list', () => {
  assert.deepEqual(getTargetRoleKeyAction('Enter', 3, 1), { type: 'select', index: 1 });
  assert.deepEqual(getTargetRoleKeyAction('Enter', 3, -1), { type: 'select', index: 0 });
  assert.deepEqual(getTargetRoleKeyAction('Escape', 3, 1), { type: 'close' });
  assert.deepEqual(getTargetRoleKeyAction('Enter', 0, 0), { type: 'close' });
  assert.deepEqual(getTargetRoleKeyAction('ArrowDown', 3, 2), { type: 'move', index: 0 });
  assert.deepEqual(getTargetRoleKeyAction('ArrowUp', 3, 0), { type: 'move', index: 2 });
});

test('clears only the autocomplete input text', () => {
  assert.equal(clearTargetRoleSearch(), '');
});