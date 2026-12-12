import test from 'node:test';
import assert from 'node:assert/strict';

import {
  filterJobs,
  inferExperience,
  inferJobType,
  inferLocation,
  normalizeJobCard,
} from './jobNormalization.js';

test('inferJobType infers Internship, Contract, Part-time, and defaults to Full-time', () => {
  assert.equal(inferJobType('Backend Developer Intern', null), 'Internship');
  assert.equal(inferJobType('Business Analyst - Contract Role', ''), 'Contract');
  assert.equal(inferJobType('Data Science - Part-Time Trainer', 'Not Specified'), 'Part-time');
  assert.equal(inferJobType('Software Engineer', null), 'Full-time');
  assert.equal(inferJobType('Internal Tools Engineer', null), 'Full-time');
  assert.equal(inferJobType('Software Engineer', 'Remote'), 'Remote');
});

test('inferExperience infers levels from title when missing or placeholder', () => {
  assert.equal(inferExperience('Python AI Intern', null), '0-1 years');
  assert.equal(inferExperience('AI Engineer - Fresher', 'Not Specified'), '0-1 years');
  assert.equal(inferExperience('Graduate Trainee Engineer', ''), '0-1 years');
  assert.equal(inferExperience('Junior Frontend Developer', null), '1-2 years');
  assert.equal(inferExperience('Associate Product Engineer', 'N/A'), '1-2 years');
  assert.equal(inferExperience('Senior Backend Engineer', null), '4-6 years');
  assert.equal(inferExperience('Lead Full-Stack Architect', null), '4-6 years');
  assert.equal(inferExperience('Software Engineer', null), '1-3 years');
  assert.equal(inferExperience('Software Engineer', '5-8 years'), '5-8 years');
});

test('inferLocation uses Remote for remote titles and defaults cleanly when missing', () => {
  assert.equal(inferLocation('Full-Stack Engineer (Remote)', null), 'Remote');
  assert.equal(inferLocation('Backend Engineer', 'Not Specified'), 'Not specified');
  assert.equal(inferLocation('Backend Engineer', 'Chennai, India'), 'Chennai, India');
});

test('normalizeJobCard eliminates all null and blank UI fields', () => {
  const card = normalizeJobCard({
    id: 42,
    title: 'Backend Developer Intern',
    company: 'Acme Labs',
    location: null,
    job_type: null,
    experience: null,
    description: '',
    source_url: null,
  });

  assert.equal(card.title, 'Backend Developer Intern');
  assert.equal(card.company, 'Acme Labs');
  assert.equal(card.location, 'Not specified');
  assert.equal(card.workMode, 'Internship');
  assert.equal(card.experience, '0-1 years');
  assert.match(card.description, /Acme Labs is hiring a Backend Developer Intern/);
  assert.match(card.description, /Internship, 0-1 years experience/);
  assert.equal(card.source, 'CareerPath');
  assert.equal(card.date, 'Recently posted');
  assert.ok(card.reasons.length >= 1);
});

test('filterJobs safely filters normalized jobs across role, location, type, and experience', () => {
  const jobs = [
    { id: 1, title: 'Backend Intern', company: 'Alpha', location: null, job_type: null, experience: null },
    { id: 2, title: 'Senior Cloud Engineer (Remote)', company: 'Beta', location: null, job_type: null, experience: null },
  ];

  const internOnly = filterJobs(jobs, { modeFilter: 'Internship', experienceFilter: '0-1 years' });
  assert.equal(internOnly.length, 1);
  assert.equal(internOnly[0].id, 1);

  const remoteOnly = filterJobs(jobs, { modeFilter: 'Remote' });
  assert.equal(remoteOnly.length, 1);
  assert.equal(remoteOnly[0].id, 2);

  const seniorOnly = filterJobs(jobs, { experienceFilter: '4-6 years' });
  assert.equal(seniorOnly.length, 1);
  assert.equal(seniorOnly[0].id, 2);
});
