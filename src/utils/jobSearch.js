const asStrings = (value) => {
  const values = Array.isArray(value) ? value : typeof value === 'string' ? [value] : [];
  return values
    .map((item) => typeof item === 'string' ? item : item?.name || item?.skill_name || '')
    .filter((item) => item.trim() !== '');
};

const getSearchFields = (job) => {
  const skills = [
    ...asStrings(job.jobSkills),
    ...asStrings(job.skills),
    ...asStrings(job.required_skills),
    ...asStrings(job.matchedSkills),
    ...asStrings(job.missingSkills),
  ];
  const roles = [
    job.roleCategory,
    job.role_category,
    job.category,
    job.role,
    job.job_role,
  ].filter((value) => typeof value === 'string' && value.trim() !== '');

  return {
    title: asStrings(job.title),
    skill: skills,
    role: roles,
    company: asStrings(job.company),
    searchable: [
      ...asStrings(job.title),
      ...asStrings(job.company),
      ...asStrings(job.location),
      ...asStrings(job.workMode),
      ...asStrings(job.jobType),
      ...skills,
      ...roles,
      ...asStrings(job.description),
    ],
  };
};

export const getJobSearchText = (job) => getSearchFields(job).searchable.join(' ').toLowerCase();

export const jobMatchesSearch = (job, query) => {
  const queryTokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (queryTokens.length === 0) return true;
  const searchableText = getJobSearchText(job);
  return queryTokens.every((token) => searchableText.includes(token));
};

export const createJobSearchSuggestions = (jobs, query, limit = 8) => {
  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery) return [];

  const suggestionsByKey = new Map();
  const kinds = ['title', 'skill', 'role', 'company'];

  jobs.forEach((job) => {
    const fields = getSearchFields(job);
    const seenForJob = new Set();
    kinds.forEach((kind) => {
      fields[kind].forEach((value) => {
        const normalizedValue = value.trim().toLowerCase();
        const queryTokens = normalizedQuery.split(/\s+/).filter(Boolean);
        if (!queryTokens.every((token) => normalizedValue.includes(token))) return;
        const key = `${kind}:${normalizedValue}`;
        if (seenForJob.has(key)) return;
        seenForJob.add(key);
        const suggestion = suggestionsByKey.get(key) || { value: value.trim(), kind, count: 0 };
        suggestion.count += 1;
        suggestionsByKey.set(key, suggestion);
      });
    });
  });

  const kindOrder = new Map(kinds.map((kind, index) => [kind, index]));
  return [...suggestionsByKey.values()]
    .sort((first, second) => {
      const firstStartsWithQuery = first.value.toLowerCase().startsWith(normalizedQuery);
      const secondStartsWithQuery = second.value.toLowerCase().startsWith(normalizedQuery);
      if (firstStartsWithQuery !== secondStartsWithQuery) return firstStartsWithQuery ? -1 : 1;
      if (kindOrder.get(first.kind) !== kindOrder.get(second.kind)) {
        return kindOrder.get(first.kind) - kindOrder.get(second.kind);
      }
      return first.value.localeCompare(second.value);
    })
    .slice(0, limit)
    .map((suggestion) => ({
      ...suggestion,
      kind: suggestion.kind[0].toUpperCase() + suggestion.kind.slice(1),
    }));
};