import test from 'node:test';
import assert from 'node:assert/strict';
import { createJobSearchSuggestions, getJobSearchText, jobMatchesSearch } from './jobSearch.js';

const jobs = [
  {
    title: 'Data Analyst',
    company: 'Northstar Data',
    roleCategory: 'Analytics',
    matchedSkills: ['Python', 'Data Analysis'],
    description: 'Build reporting pipelines for the product team.',
  },
  {
    title: 'Data Engineer',
    company: 'Northstar Data',
    category: 'Data Platform',
    jobSkills: ['SQL', 'Python'],
    description: 'Own warehouse infrastructure.',
  },
  {
    title: 'Software Engineer',
    company: 'Acme',
    skills: [{ name: 'Database Design' }],
    description: 'Work with analytics and data systems.',
  },
];

test('job search text covers title, skills, roles, company, and description case-insensitively', () => {
  const searchText = getJobSearchText(jobs[0]);

  assert.match(searchText, /data analyst/);
  assert.match(searchText, /data analysis/);
  assert.match(searchText, /analytics/);
  assert.match(searchText, /northstar data/);
  assert.match(searchText, /reporting pipelines/);
  assert.equal(searchText.includes('northstar'), true);
});

test('search predicate matches queries across all supported fields without case sensitivity', () => {
  assert.equal(jobMatchesSearch(jobs[0], 'DATA ANALYST'), true);
  assert.equal(jobMatchesSearch(jobs[0], 'data analysis'), true);
  assert.equal(jobMatchesSearch(jobs[0], 'ANALYTICS'), true);
  assert.equal(jobMatchesSearch(jobs[0], 'NORTHSTAR'), true);
  assert.equal(jobMatchesSearch(jobs[0], 'REPORTING PIPELINES'), true);
  assert.equal(jobMatchesSearch(jobs[0], 'unrelated'), false);
  assert.equal(jobMatchesSearch(jobs[0], '  '), true);
});

test('search predicate matches partial terms and all tokens across searchable fields', () => {
  assert.equal(jobMatchesSearch(jobs[0], 'analyt'), true);
  assert.equal(jobMatchesSearch(jobs[0], 'data python'), true);
  assert.equal(jobMatchesSearch(jobs[1], 'engine data'), true);
  assert.equal(jobMatchesSearch(jobs[0], 'data unrelated'), false);
});

test('suggestions include matching titles, skills, roles, and companies with per-job counts', () => {
  const suggestions = createJobSearchSuggestions(jobs, 'data');
  const byValue = new Map(suggestions.map((suggestion) => [suggestion.value, suggestion]));

  assert.deepEqual(byValue.get('Data Analyst'), { value: 'Data Analyst', kind: 'Title', count: 1 });
  assert.deepEqual(byValue.get('Data Engineer'), { value: 'Data Engineer', kind: 'Title', count: 1 });
  assert.deepEqual(byValue.get('Data Analysis'), { value: 'Data Analysis', kind: 'Skill', count: 1 });
  assert.deepEqual(byValue.get('Northstar Data'), { value: 'Northstar Data', kind: 'Company', count: 2 });
  assert.deepEqual(byValue.get('Data Platform'), { value: 'Data Platform', kind: 'Role', count: 1 });
});

test('suggestions ignore query case, limit results, and return none for a blank query', () => {
  assert.equal(createJobSearchSuggestions(jobs, 'DATA').length > 0, true);
  assert.equal(createJobSearchSuggestions(jobs, 'data', 2).length, 2);
  assert.deepEqual(createJobSearchSuggestions(jobs, '  '), []);
  assert.equal(createJobSearchSuggestions(jobs, 'data analyst').some((item) => item.value === 'Data Analyst'), true);
});