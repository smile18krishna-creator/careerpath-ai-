import assert from 'node:assert/strict';
import test from 'node:test';

import { normalizeAtsAssessment, normalizeResumeAnalysis } from './resumeAnalysisData.js';

test('maps ATS score and cleans its feedback for the Resume Analysis page', () => {
  assert.deepEqual(normalizeAtsAssessment(
    { ats_score: 72, ats_score_breakdown: ['Good skills', '  ', 'Good skills'] },
    { ats_score: 84, ats_score_breakdown: ['Add measurable outcomes'] },
  ), {
    atsScore: 84,
    atsScoreBreakdown: ['Add measurable outcomes'],
  });

  assert.deepEqual(normalizeAtsAssessment({
    ai_analysis: {
      main_section: {
        important_features: {
          ats_score: 68,
          ats_score_breakdown: ['Add role-relevant skills'],
        },
      },
    },
  }), {
    atsScore: 68,
    atsScoreBreakdown: ['Add role-relevant skills'],
  });
});

test('maps persisted key strengths and all safe categorized resume links', () => {
  const strengths = ['Strong React experience', 'Clear project ownership'];
  const parsed = {
    extracted_links: [
      'https://github.com/candidate',
      'https://linkedin.com/in/candidate',
      'https://candidate.example.com',
      'https://example.com/publication',
      'https://github.com/candidate/vmwatt',
      'https://keylog-demo.vercel.app',
      'javascript:alert(1)',
    ],
    profile_links: [
      { label: 'GitHub Profile', url: 'https://github.com/candidate' },
      { label: 'LinkedIn', url: 'https://linkedin.com/in/candidate' },
      { label: 'Portfolio', url: 'https://candidate.example.com' },
      { label: 'Email', url: 'mailto:candidate@example.com' },
      { label: 'GitHub', url: 'https://github.com/candidate/vmwatt' },
    ],
    ai_analysis: {
      main_section: {
        important_features: {
          key_strengths: strengths,
          suggested_roles: ['Frontend Engineer', 'UI Engineer'],
        },
        missed_in_resume: ['Add measurable outcomes'],
        target_role: 'Frontend Engineer',
      },
      extracted_links: ['https://example.com/publication'],
      structured_resume: {
        links: [
          { label: 'GitHub Profile', url: 'https://github.com/candidate' },
          { label: 'LinkedIn', url: 'https://linkedin.com/in/candidate' },
          { label: 'Portfolio', url: 'https://candidate.example.com/' },
        ],
        github_url: 'https://github.com/candidate',
        linkedin_url: 'https://linkedin.com/in/candidate',
        portfolio_url: 'https://candidate.example.com',
        projects: [
          {
            name: 'VMWatt',
            links: ['https://github.com/candidate/vmwatt'],
          },
          {
            name: 'KeyLog',
            links: ['https://keylog-demo.vercel.app'],
          },
        ],
      },
    },
  };

  assert.deepEqual(normalizeResumeAnalysis(parsed, parsed.ai_analysis), {
    strengths,
    missingInfo: ['Add measurable outcomes'],
    roleCategories: ['Frontend Engineer', 'UI Engineer'],
    extractedLinks: [
      { label: 'GitHub Profile', url: 'https://github.com/candidate' },
      { label: 'LinkedIn', url: 'https://linkedin.com/in/candidate' },
      { label: 'Portfolio', url: 'https://candidate.example.com/' },
      { label: 'Email', url: 'mailto:candidate@example.com' },
      { label: 'Other link', url: 'https://example.com/publication' },
    ],
    profileLinks: [
      { label: 'GitHub Profile', url: 'https://github.com/candidate' },
      { label: 'LinkedIn', url: 'https://linkedin.com/in/candidate' },
      { label: 'Portfolio', url: 'https://candidate.example.com/' },
      { label: 'Email', url: 'mailto:candidate@example.com' },
      { label: 'Other link', url: 'https://example.com/publication' },
    ],
    certificateLinks: [],
    projects: [
      {
        name: 'VMWatt',
        description: '',
        links: [{ label: 'GitHub', url: 'https://github.com/candidate/vmwatt' }],
      },
      {
        name: 'KeyLog',
        description: '',
        links: [{ label: 'Live Demo', url: 'https://keylog-demo.vercel.app/' }],
      },
    ],
  });
});

test('separates certificate verification URLs from profile links', () => {
  const result = normalizeResumeAnalysis({
    profile_links: [
      { label: 'GitHub Profile', url: 'https://github.com/candidate' },
      { label: 'AWS Cloud Practitioner', url: 'https://www.credly.com/badges/aws-cloud-practitioner' },
      { label: 'Fortinet NSE 1', url: 'https://training.fortinet.com/badges/nse1' },
      { label: 'Oracle Java Associate', url: 'https://cert.oracle.com/verify/java-855' },
    ],
  });

  assert.deepEqual(result.profileLinks, [
    { label: 'GitHub Profile', url: 'https://github.com/candidate' },
  ]);
  assert.equal(result.certificateLinks.length, 3);
});

test('maps generated role categories and removes blank entries', () => {
  assert.deepEqual(
    normalizeResumeAnalysis({
      ai_analysis: {
        suggested_role_categories: ['Data Analyst', '', '  '],
      },
    }).roleCategories,
    ['Data Analyst'],
  );
});
