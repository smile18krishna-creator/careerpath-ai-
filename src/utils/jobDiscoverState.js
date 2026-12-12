export const JOB_DISCOVER_SESSION_KEY = 'careerpath:job-discover:v1';

export const EMPTY_JOB_FILTERS = {
  search: '',
  roles: '',
  experience: '',
  score: 0,
  years: 4,
  yearsActive: false,
};

export const INITIAL_JOB_FILTERS = { ...EMPTY_JOB_FILTERS, score: 75 };

const getSessionStorage = () => {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    return null;
  }
};

const normalizeFilters = (value, fallback) => {
  const saved = value && typeof value === 'object' ? value : {};
  const roles = Array.isArray(saved.roles)
    ? saved.roles.find((role) => typeof role === 'string') || ''
    : typeof saved.roles === 'string' ? saved.roles : fallback.roles;
  const legacyExperience = Array.isArray(saved.experience);
  const experience = legacyExperience
    ? saved.experience.filter((level) => typeof level === 'string').at(-1) || ''
    : typeof saved.experience === 'string' ? saved.experience : fallback.experience;
  const legacySliderValues = { entry: 2, mid: 5, senior: 8, lead: 12 };
  return {
    ...fallback,
    search: typeof saved.search === 'string' ? saved.search : fallback.search,
    roles,
    experience,
    score: Number.isFinite(saved.score) ? saved.score : fallback.score,
    years: legacyExperience
      ? legacySliderValues[experience] ?? fallback.years
      : Number.isFinite(saved.years) ? saved.years : fallback.years,
    yearsActive: typeof saved.yearsActive === 'boolean' ? saved.yearsActive : fallback.yearsActive,
  };
};

export const readJobDiscoverState = (storage = getSessionStorage()) => {
  const defaults = {
    filters: { ...INITIAL_JOB_FILTERS },
    appliedFilters: { ...INITIAL_JOB_FILTERS },
    showHighestFirst: true,
  };
  if (!storage) return defaults;

  try {
    const stored = JSON.parse(storage.getItem(JOB_DISCOVER_SESSION_KEY) || 'null');
    if (!stored || typeof stored !== 'object') return defaults;
    const savedFilters = normalizeFilters(stored.filters, INITIAL_JOB_FILTERS);
    return {
      filters: savedFilters,
      appliedFilters: normalizeFilters(stored.appliedFilters ?? stored.filters, INITIAL_JOB_FILTERS),
      showHighestFirst: typeof stored.showHighestFirst === 'boolean' ? stored.showHighestFirst : true,
    };
  } catch {
    return defaults;
  }
};

const isEmptyFilters = (filters) => (
  filters.search === ''
  && filters.roles === ''
  && filters.experience === ''
  && filters.score === EMPTY_JOB_FILTERS.score
  && filters.years === EMPTY_JOB_FILTERS.years
  && !filters.yearsActive
);

export const persistJobDiscoverState = (state, storage = getSessionStorage()) => {
  if (!storage) return;

  try {
    if (
      isEmptyFilters(state.filters)
      && isEmptyFilters(state.appliedFilters)
      && state.showHighestFirst
    ) {
      storage.removeItem(JOB_DISCOVER_SESSION_KEY);
      return;
    }
    storage.setItem(JOB_DISCOVER_SESSION_KEY, JSON.stringify(state));
  } catch {
    // Storage can be unavailable in private or restricted browsing contexts.
  }
};

export const selectTargetRole = (currentRole, nextRole) => (
  currentRole === nextRole ? '' : nextRole
);