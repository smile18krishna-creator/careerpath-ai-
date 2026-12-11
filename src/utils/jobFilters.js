export const EXPERIENCE_OPTIONS = [
  { id: 'entry', level: 'Entry Level', label: 'Entry Level (0-2 years)', min: 0, max: 2 },
  { id: 'mid', level: 'Mid-Level', label: 'Mid-Level (2-5 years)', min: 2, max: 5 },
  { id: 'senior', level: 'Senior Level', label: 'Senior Level (5-8 years)', min: 5, max: 8 },
  { id: 'lead', level: 'Lead/Principal', label: 'Lead/Principal (8+ years)', min: 8, max: Infinity },
];

const normalizeText = (value) => String(value || '')
  .toLowerCase()
  .replace(/[-_/]+/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

const normalizeRole = (value) => String(value || '')
  .trim()
  .replace(/\s+/g, ' ')
  .toLowerCase();

export function getUniqueJobRoles(jobs) {
  const rolesByName = new Map();

  for (const job of jobs) {
    const role = String(job.title || '').trim().replace(/\s+/g, ' ');
    if (!role) continue;

    const key = normalizeRole(role);
    const existing = rolesByName.get(key);
    if (existing) {
      existing.jobCount += 1;
    } else {
      rolesByName.set(key, { role, jobCount: 1 });
    }
  }

  return [...rolesByName.values()]
    .sort((first, second) => first.role.localeCompare(second.role, undefined, { sensitivity: 'base' }));
}

function matchesExperience(job, selectedIds) {
  if (!selectedIds.length) return true;
  if (job.experienceLevel) {
    return EXPERIENCE_OPTIONS.some((option) => (
      selectedIds.includes(option.id) && option.level === job.experienceLevel
    ));
  }
  if (
    !Number.isFinite(job.experienceMin)
    || (job.experienceMax !== Infinity && !Number.isFinite(job.experienceMax))
  ) return false;

  return EXPERIENCE_OPTIONS.some((option) => (
    selectedIds.includes(option.id)
    && job.experienceMin <= option.max
    && job.experienceMax >= option.min
  ));
}

export function filterAndSortJobs(jobs, filters, searchQuery, sortByMatch) {
  const normalizedQuery = normalizeText(searchQuery);
  const filteredJobs = jobs.filter((job) => {
    const searchSkills = Array.isArray(job.searchSkills) ? job.searchSkills : [];
    const searchText = normalizeText([
      job.title,
      job.company,
      job.location,
      job.description,
      job.employmentType,
      ...searchSkills,
    ].join(' '));
    const matchScore = job.matchScore;

    if (normalizedQuery && !searchText.includes(normalizedQuery)) return false;
    if (
      filters.roles.length
      && !filters.roles.some((role) => normalizeRole(job.title) === normalizeRole(role))
    ) return false;
    if (!matchesExperience(job, filters.experience)) return false;
    if (filters.minMatchScore && (
      !Number.isFinite(matchScore) || matchScore <= Number(filters.minMatchScore)
    )) return false;
    return true;
  });

  if (!sortByMatch) return filteredJobs;
  return filteredJobs.sort((first, second) => (
    (second.matchScore ?? -1) - (first.matchScore ?? -1)
  ));
}
