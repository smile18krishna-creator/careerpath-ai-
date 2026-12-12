import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateExperienceScore,
  calculateRoleScore,
  calculateWeightedAtsScore,
} from './atsScoring.js';

test('computes weighted ATS fit from all three dimensions', () => {
  assert.equal(calculateWeightedAtsScore(80, 60, 50), 68);
  assert.equal(calculateWeightedAtsScore(80, null, 50), null);
});

test('computes role keyword and project/experience fallback scores', () => {
  const job = {
    title: 'Backend Developer',
    roleCategory: 'Software Engineering',
    description: 'Build Python APIs',
    experienceRequirement: '2-5 years',
  };
  const resume = {
    summary: 'Python backend engineer',
    ai_analysis: {
      structured_resume: {
        experience: [{ duration: '3 years' }],
        projects: [{ name: 'API Service', technologies: ['Python'] }],
      },
    },
  };

  assert.equal(calculateRoleScore(job, resume), 29);
  assert.equal(calculateExperienceScore(job, resume), 70);
});
