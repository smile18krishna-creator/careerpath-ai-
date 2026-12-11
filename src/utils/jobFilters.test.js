import assert from 'node:assert/strict';
import test from 'node:test';
import { filterAndSortJobs, getUniqueJobRoles } from './jobFilters.js';

const noFilters = {
  roles: [],
  experience: [],
  minMatchScore: '',
};

const job = (id, overrides = {}) => ({
  id,
  title: 'Software Engineer',
  company: 'Example Co',
  description: '',
  searchSkills: [],
  experienceMin: null,
  experienceMax: null,
  matchScore: 60,
  ...overrides,
});

test('derives unique role options and job counts from available job titles', () => {
  const roles = getUniqueJobRoles([
    job(1, { title: 'Backend Developer' }),
    job(2, { title: ' backend   developer ' }),
    job(3, { title: 'AI/ML Engineer' }),
    job(4, { title: '' }),
  ]);

  assert.deepEqual(roles, [
    { role: 'AI/ML Engineer', jobCount: 1 },
    { role: 'Backend Developer', jobCount: 2 },
  ]);
});

test('filters selected data-derived roles with OR logic and excludes unrelated titles', () => {
  const jobs = [
    job(1, { title: 'Backend Developer' }),
    job(2, { title: 'Machine Learning Engineer' }),
    job(3, { title: 'Frontend Developer' }),
    job(4, { title: 'Senior Backend Developer' }),
  ];

  assert.deepEqual(
    filterAndSortJobs(jobs, { ...noFilters, roles: ['Backend Developer'] }, '', false).map(({ id }) => id),
    [1],
  );
  assert.deepEqual(
    filterAndSortJobs(
      jobs,
      { ...noFilters, roles: ['Backend Developer', 'Machine Learning Engineer'] },
      '',
      false,
    ).map(({ id }) => id),
    [1, 2],
  );
});

test('combines selected role and experience with AND logic', () => {
  const jobs = [
    job(1, { title: 'Backend Developer', experienceMin: 0, experienceMax: 2 }),
    job(2, { title: 'Backend Developer', experienceMin: 3, experienceMax: 5 }),
    job(3, { title: 'Frontend Developer', experienceMin: 0, experienceMax: 2 }),
    job(4, { title: 'Backend Developer' }),
  ];

  assert.deepEqual(
    filterAndSortJobs(
      jobs,
      { ...noFilters, roles: ['Backend Developer'], experience: ['entry'] },
      '',
      false,
    ).map(({ id }) => id),
    [1],
  );
});

test('filters each stored experience level exactly and supports multiple levels', () => {
  const jobs = [
    job(1, { experienceLevel: 'Entry Level' }),
    job(2, { experienceLevel: 'Mid-Level' }),
    job(3, { experienceLevel: 'Senior Level' }),
    job(4, { experienceLevel: 'Lead/Principal' }),
    job(5, { experienceLevel: 'Unknown' }),
  ];

  for (const [levelId, expectedId] of [
    ['entry', 1],
    ['mid', 2],
    ['senior', 3],
    ['lead', 4],
  ]) {
    assert.deepEqual(
      filterAndSortJobs(jobs, { ...noFilters, experience: [levelId] }, '', false).map(({ id }) => id),
      [expectedId],
    );
  }
  assert.deepEqual(
    filterAndSortJobs(jobs, { ...noFilters, experience: ['entry', 'senior'] }, '', false).map(({ id }) => id),
    [1, 3],
  );
});

test('requires a real score and applies strict score thresholds without rounding', () => {
  const jobs = [
    job(1, { matchScore: 50 }),
    job(2, { matchScore: 75 }),
    job(3, { matchScore: 75.01 }),
    job(4, { matchScore: 90 }),
    job(5, { matchScore: 90.01 }),
    job(6, { matchScore: null }),
  ];

  assert.deepEqual(
    filterAndSortJobs(jobs, { ...noFilters, minMatchScore: '75' }, '', false).map(({ id }) => id),
    [3, 4, 5],
  );
  assert.deepEqual(
    filterAndSortJobs(jobs, { ...noFilters, minMatchScore: '90' }, '', false).map(({ id }) => id),
    [5],
  );
});

test('searches title, company, skills, and keywords', () => {
  const jobs = [
    job(1, { title: 'Backend Developer' }),
    job(2, { company: 'Northstar Labs' }),
    job(3, { searchSkills: ['Kubernetes'] }),
    job(4, { description: 'Build secure cloud infrastructure' }),
  ];

  for (const [query, expectedId] of [
    ['backend', 1],
    ['northstar', 2],
    ['kubernetes', 3],
    ['secure cloud', 4],
  ]) {
    assert.deepEqual(filterAndSortJobs(jobs, noFilters, query, false).map(({ id }) => id), [expectedId]);
  }
});

test('shows every job after filters are cleared and sorts only the matching results', () => {
  const jobs = [
    job(1, { title: 'Backend Developer', matchScore: 82 }),
    job(2, { title: 'Frontend Developer', matchScore: 99 }),
    job(3, { title: 'Backend Developer', matchScore: 94 }),
  ];
  const filteredAndSorted = filterAndSortJobs(
    jobs,
    { ...noFilters, roles: ['Backend Developer'] },
    '',
    true,
  );

  assert.deepEqual(filteredAndSorted.map(({ id }) => id), [3, 1]);
  assert.deepEqual(filterAndSortJobs(jobs, noFilters, '', false).map(({ id }) => id), [1, 2, 3]);
  assert.deepEqual(jobs.map(({ id }) => id), [1, 2, 3]);
});

test('does not classify jobs with missing experience as matching an experience filter', () => {
  const jobs = [
    job(1, { experienceMin: null, experienceMax: null }),
    job(2, { experienceMin: 8, experienceMax: Infinity }),
  ];

  assert.deepEqual(
    filterAndSortJobs(jobs, { ...noFilters, experience: ['entry'] }, '', false).map(({ id }) => id),
    [],
  );
  assert.deepEqual(
    filterAndSortJobs(jobs, { ...noFilters, experience: ['lead'] }, '', false).map(({ id }) => id),
    [2],
  );
});
