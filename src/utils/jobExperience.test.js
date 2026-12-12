import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getExperienceLevelForYears,
  jobMatchesExperienceFilters,
  parseExperienceRange,
  selectExperienceLevel,
} from './jobExperience.js';

test('parses API experience strings into numeric intervals', () => {
  assert.deepEqual(parseExperienceRange('2+ years'), { min: 2, max: Infinity });
  assert.deepEqual(parseExperienceRange('4+ years'), { min: 4, max: Infinity });
  assert.deepEqual(parseExperienceRange('5+ years'), { min: 5, max: Infinity });
  assert.deepEqual(parseExperienceRange('Estimated from role title: 2-5 years'), { min: 2, max: 5 });
  assert.deepEqual(parseExperienceRange('Up to 2 years'), { min: 0, max: 2 });
  assert.equal(parseExperienceRange(null), null);
  assert.equal(parseExperienceRange('Not specified'), null);
});

test('experience bands match any overlapping job experience range', () => {
  assert.equal(jobMatchesExperienceFilters('0-2 years', ['entry']), true);
  assert.equal(jobMatchesExperienceFilters('2+ years', ['mid']), true);
  assert.equal(jobMatchesExperienceFilters('4+ years', ['mid']), true);
  assert.equal(jobMatchesExperienceFilters('5+ years', ['senior']), true);
  assert.equal(jobMatchesExperienceFilters('Estimated from role title: 10-12 years', ['lead']), true);
  assert.equal(jobMatchesExperienceFilters('2+ years', ['entry']), true);
  assert.equal(jobMatchesExperienceFilters('0-1 years', ['senior']), false);
});

test('slider range uses interval overlap and composes with selected bands', () => {
  assert.equal(jobMatchesExperienceFilters('2+ years', [], 4), true);
  assert.equal(jobMatchesExperienceFilters('4+ years', [], 4), true);
  assert.equal(jobMatchesExperienceFilters('5+ years', [], 4), false);
  assert.equal(jobMatchesExperienceFilters('Estimated from role title: 2-5 years', [], 4), true);
  assert.equal(jobMatchesExperienceFilters('5+ years', ['senior'], 4), false);
  assert.equal(jobMatchesExperienceFilters('Not specified', ['entry'], null), false);
  assert.equal(jobMatchesExperienceFilters(null, [], null), true);
});

test('experience level is exclusive, can be cleared, and tracks slider bands', () => {
  assert.equal(selectExperienceLevel('entry', 'mid'), 'mid');
  assert.equal(selectExperienceLevel('mid', 'mid'), '');
  assert.equal(selectExperienceLevel('senior', ''), '');
  assert.equal(getExperienceLevelForYears(2), 'entry');
  assert.equal(getExperienceLevelForYears(3), 'mid');
  assert.equal(getExperienceLevelForYears(6), 'senior');
  assert.equal(getExperienceLevelForYears(9), 'lead');
});