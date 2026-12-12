const PLACEHOLDER_VALUES = new Set([
  '',
  'not specified',
  'n/a',
  'na',
  'none',
  'null',
  'unknown',
  '-',
  '--',
]);

export const DEFAULT_JOB_TYPES = [
  'Full-time',
  'Internship',
  'Contract',
  'Part-time',
  'Remote',
  'Hybrid',
  'On-site',
];

export const DEFAULT_EXPERIENCE_LEVELS = [
  '0-1 years',
  '1-2 years',
  '1-3 years',
  '4-6 years',
];

export function cleanJobField(value) {
  if (value === null || value === undefined) return '';
  const trimmed = String(value).trim();
  return PLACEHOLDER_VALUES.has(trimmed.toLowerCase()) ? '' : trimmed;
}

export function inferJobType(title = '', rawType = '') {
  const explicit = cleanJobField(rawType);
  if (explicit) {
    const lowered = explicit.toLowerCase();
    if (/\bintern(?:ship|s)?\b/.test(lowered)) return 'Internship';
    if (/\bcontract(?:or)?\b|\bfreelance\b|\btemporary\b/.test(lowered)) return 'Contract';
    if (/\bpart[- ]?time\b/.test(lowered)) return 'Part-time';
    if (/\bfull[- ]?time\b|\bpermanent\b/.test(lowered)) return 'Full-time';
    if (/\bon[- ]?site\b/.test(lowered)) return 'On-site';
    if (lowered.includes('hybrid')) return 'Hybrid';
    if (lowered.includes('remote')) return 'Remote';
    return explicit;
  }

  const normalizedTitle = cleanJobField(title).toLowerCase();
  if (/\bintern(?:ship|s)?\b/.test(normalizedTitle)) return 'Internship';
  if (/\bcontract(?:or)?\b/.test(normalizedTitle)) return 'Contract';
  if (/\bpart[- ]?time\b/.test(normalizedTitle)) return 'Part-time';
  return 'Full-time';
}

export function inferExperience(title = '', rawExperience = '') {
  const explicit = cleanJobField(rawExperience);
  if (explicit) return explicit;

  const normalizedTitle = cleanJobField(title).toLowerCase();
  if (/\b(?:intern|internship|fresher|freshers|trainee)\b/.test(normalizedTitle)) {
    return '0-1 years';
  }
  if (/\b(?:senior|sr|lead|principal|staff)\b/.test(normalizedTitle)) {
    return '4-6 years';
  }
  if (/\b(?:junior|jr|associate)\b/.test(normalizedTitle)) {
    return '1-2 years';
  }
  return '1-3 years';
}

export function inferLocation(title = '', rawLocation = '') {
  const explicit = cleanJobField(rawLocation);
  if (explicit) return explicit;
  if (/\bremote\b/i.test(cleanJobField(title))) return 'Remote';
  return 'Not specified';
}

export function buildFallbackDescription({
  title,
  company,
  location,
  jobType,
  experience,
}) {
  return `${company} is hiring a ${title} (${jobType}, ${experience} experience) in ${location}.`;
}

export function normalizeJobCard(job = {}, match = null, batchMatchError = '') {
  const title = cleanJobField(job.title) || 'Untitled Role';
  const company = cleanJobField(job.company) || 'Hiring Company';
  const location = inferLocation(title, job.location);
  const jobType = inferJobType(title, job.job_type ?? job.workMode ?? job.jobType);
  const experience = inferExperience(title, job.experience ?? job.experience_level);
  const description = cleanJobField(job.description) || buildFallbackDescription({
    title,
    company,
    location,
    jobType,
    experience,
  });

  const matched = Array.isArray(match?.matching_skills)
    ? match.matching_skills
    : Array.isArray(job.matchedSkills)
      ? job.matchedSkills
      : [];
  const missing = Array.isArray(match?.missing_skills)
    ? match.missing_skills
    : Array.isArray(job.missingSkills)
      ? job.missingSkills
      : [];
  const totalReq = matched.length + missing.length;
  const matchScore = Number.isFinite(match?.match_percentage)
    ? Math.round(match.match_percentage)
    : Number.isFinite(job.matchScore)
      ? Math.round(job.matchScore)
      : null;

  const snippet = description.length > 110 ? `${description.slice(0, 110)}...` : description;

  return {
    id: job.id,
    title,
    company,
    location,
    workMode: jobType,
    jobType,
    experience,
    description,
    source: cleanJobField(job.source) || 'CareerPath',
    date: job.created_at
      ? String(job.created_at).slice(0, 10)
      : cleanJobField(job.date) || 'Recently posted',
    applyUrl: cleanJobField(job.source_url ?? job.applyUrl),
    matchScore,
    matchedSkills: matched,
    missingSkills: missing,
    matchError: matchScore === null
      ? cleanJobField(job.matchError) || batchMatchError || 'Match score unavailable.'
      : '',
    reasons: [
      ...(totalReq > 0 ? [`Matches ${matched.length} of ${totalReq} required skills`] : []),
      snippet,
    ],
  };
}

export function filterJobs(
  jobs = [],
  {
    roleFilter = '',
    locationFilter = '',
    modeFilter = 'All',
    experienceFilter = 'All',
  } = {},
) {
  const roleNeedle = roleFilter.trim().toLowerCase();
  const locationNeedle = locationFilter.trim().toLowerCase();
  const normalizedMode = modeFilter.trim().toLowerCase();
  const normalizedExp = experienceFilter.trim().toLowerCase();

  return jobs.filter((rawJob) => {
    const job = normalizeJobCard(rawJob);
    const matchesRole = !roleNeedle
      || job.title.toLowerCase().includes(roleNeedle)
      || job.company.toLowerCase().includes(roleNeedle);
    const matchesLoc = !locationNeedle
      || job.location.toLowerCase().includes(locationNeedle);
    const matchesMode = normalizedMode === 'all'
      || job.workMode.toLowerCase() === normalizedMode
      || (normalizedMode === 'remote' && (
        job.location.toLowerCase().includes('remote')
        || job.title.toLowerCase().includes('remote')
      ));
    const matchesExp = normalizedExp === 'all'
      || job.experience.toLowerCase() === normalizedExp;

    return matchesRole && matchesLoc && matchesMode && matchesExp;
  });
}
