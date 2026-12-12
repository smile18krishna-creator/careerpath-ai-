const WORD_PATTERN = /[a-z0-9+#.]+/gi;
const STOP_WORDS = new Set([
  'and', 'for', 'the', 'with', 'from', 'this', 'that', 'role', 'job',
  'years', 'year', 'yrs', 'yr', 'experience', 'required', 'skills', 'skill',
  'you', 'your', 'our', 'will', 'are', 'who', 'what', 'about', 'work',
]);

const normalizeText = (value) => (
  typeof value === 'string' ? value : ''
);

export const atsTokens = (value) => new Set(
  normalizeText(value).match(WORD_PATTERN)
    ?.map((token) => token.toLowerCase())
    .filter((token) => !STOP_WORDS.has(token)) || [],
);

export const calculateRoleScore = (job, resumeData) => {
  const structured = resumeData?.ai_analysis?.structured_resume
    || resumeData?.structured_resume
    || resumeData
    || {};
  const targetText = [
    job?.title,
    job?.roleCategory,
    job?.role_category,
    job?.role,
    job?.description,
  ].filter(Boolean).join(' ');
  const candidateText = [
    resumeData?.summary,
    resumeData?.headline,
    resumeData?.professional_title,
    structured.summary,
    structured.headline,
    structured.professional_title,
    ...(Array.isArray(structured.skills) ? structured.skills : []),
  ].filter(Boolean).join(' ');

  const targetTokens = atsTokens(targetText);
  const candidateTokens = atsTokens(candidateText);
  if (!targetTokens.size || !candidateTokens.size) return null;
  const overlap = [...targetTokens].filter((token) => candidateTokens.has(token)).length;
  return Math.round(overlap / targetTokens.size * 100);
};

export const parseExperienceRange = (value) => {
  if (typeof value !== 'string') return null;
  const range = value.match(/(\d+(?:\.\d+)?)\s*(?:-|–|—|\bto\b)\s*(\d+(?:\.\d+)?)/i);
  if (range) return { min: Number(range[1]), max: Number(range[2]) };
  const minimum = value.match(/(\d+(?:\.\d+)?)\s*\+\s*(?:years?|yrs?)?/i);
  if (minimum) return { min: Number(minimum[1]), max: Infinity };
  return null;
};

const getCandidateExperienceYears = (resumeData) => {
  const structured = resumeData?.ai_analysis?.structured_resume
    || resumeData?.structured_resume
    || resumeData
    || {};
  for (const key of ['experience_years', 'years_of_experience', 'total_experience_years']) {
    const value = Number.parseFloat(structured[key]);
    if (Number.isFinite(value) && value >= 0) return value;
  }
  if (!Array.isArray(structured.experience)) return null;
  const years = structured.experience.reduce((total, item) => {
    const duration = typeof item?.duration === 'string' ? item.duration : '';
    const range = duration.match(/(?:19|20)\d{2}\s*(?:-|–|—|to)\s*(?:19|20)\d{2}|present|current/i);
    if (range) {
      const explicitYears = duration.match(/(\d+(?:\.\d+)?)\s*(?:-|–|—|to)\s*(\d+(?:\.\d+)?)/);
      if (explicitYears) return total + Math.abs(Number(explicitYears[2]) - Number(explicitYears[1]));
    }
    const single = duration.match(/(\d+(?:\.\d+)?)\s*(?:years?|yrs?)/i);
    return total + (single ? Number(single[1]) : 0);
  }, 0);
  return years > 0 ? years : null;
};

export const calculateExperienceScore = (job, resumeData) => {
  const structured = resumeData?.ai_analysis?.structured_resume
    || resumeData?.structured_resume
    || resumeData
    || {};
  const requiredRange = parseExperienceRange(job?.experienceRequirement
    || job?.experience_requirement);
  const candidateYears = getCandidateExperienceYears(resumeData);
  const projects = Array.isArray(structured.projects) ? structured.projects : [];
  const projectCountScore = Math.min(projects.length, 3) / 3 * 100;
  if (requiredRange) {
    const requiredYears = requiredRange.max === Infinity
      ? requiredRange.min
      : (requiredRange.min + requiredRange.max) / 2;
    if (candidateYears === null && !projects.length) return null;
    const yearsScore = candidateYears === null
      ? 0
      : requiredYears > 0
        ? Math.min(100, candidateYears / requiredYears * 100)
        : 100;
    return Math.round(yearsScore * 0.7 + projectCountScore * 0.3);
  }
  if (candidateYears !== null && projects.length) {
    return Math.round((Math.min(100, candidateYears / 3 * 100) + projectCountScore) / 2);
  }
  if (candidateYears !== null) return Math.round(Math.min(100, candidateYears / 3 * 100));
  if (projects.length) return Math.round(projectCountScore);
  return null;
};

export const calculateWeightedAtsScore = (skillsScore, roleScore, experienceScore) => {
  if (![skillsScore, roleScore, experienceScore].every(Number.isFinite)) return null;
  return Math.round(skillsScore * 0.5 + roleScore * 0.3 + experienceScore * 0.2);
};
