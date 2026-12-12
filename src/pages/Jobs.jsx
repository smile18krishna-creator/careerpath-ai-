import { useState, useEffect, useRef } from 'react';
import {
  Briefcase,
  BookmarkPlus,
  Check,
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  Layers3,
  MapPin,
  Search,
  Sparkles,
  Target,
  X,
} from 'lucide-react';
import './Jobs.css';
import {
  getExperienceLevelForYears,
  jobMatchesExperienceFilters,
  selectExperienceLevel as getNextExperienceLevel,
} from '../utils/jobExperience.js';
import { createJobSearchSuggestions, jobMatchesSearch } from '../utils/jobSearch.js';
import {
  EMPTY_JOB_FILTERS,
  persistJobDiscoverState,
  readJobDiscoverState,
  selectTargetRole,
} from '../utils/jobDiscoverState.js';
import {
  careerApi,
  getCurrentUserId,
  getUserCachedData,
  loadCachedApplications,
  loadCachedJobMatches,
  loadCachedJobs,
  loadUserCachedData,
  setUserCachedData,
} from '../services/api';

const ROLE_OPTIONS = [
  { label: 'Cyber Security Engineer', terms: ['cyber', 'security'] },
  { label: 'Backend Developer', terms: ['backend', 'back-end', 'fastapi'] },
  { label: 'AI / ML Engineer', terms: ['ai engineer', 'machine learning', 'ml engineer'] },
  { label: 'Full Stack Engineer', terms: ['full stack', 'full-stack'] },
  { label: 'Cloud Solutions Architect', terms: ['cloud', 'solutions architect'] },
  { label: 'DevOps Engineer', terms: ['devops', 'dev ops'] },
];

const EXPERIENCE_OPTIONS = [
  { id: 'entry', label: 'Entry Level (0 - 2 Years) - Match Resume (Cyber Security, M.Tech 2025)', summary: 'Entry Level (0-2 yrs)' },
  { id: 'mid', label: 'Mid-Level (2 - 5 Years)', summary: 'Mid-Level (2-5 yrs)' },
  { id: 'senior', label: 'Senior Level (5 - 8 Years)', summary: 'Senior Level (5-8 yrs)' },
  { id: 'lead', label: 'Lead / Principal (8+ Years)', summary: 'Lead / Principal (8+ yrs)' },
];

const EXPERIENCE_LEVEL_YEARS = { entry: 2, mid: 5, senior: 8, lead: 12 };

const SCORE_OPTIONS = [
  { value: 0, label: 'Any match score', summary: 'Any', className: 'is-neutral' },
  { value: 50, label: 'Above 50%', summary: 'Good Match', className: 'is-cyan' },
  { value: 75, label: 'Above 75%', summary: 'High Match', className: 'is-emerald' },
];

const roleMatches = (title, role) => {
  const normalizedTitle = title.toLowerCase();
  return role.terms.some((term) => normalizedTitle.includes(term));
};

const inferWorkMode = (job) => {
  const details = `${job.title || ''} ${job.location || ''} ${job.description || ''}`.toLowerCase();
  const isRemote = /\bremote\b|work from home|\bwfh\b/.test(details);
  const isHybrid = /\bhybrid\b/.test(details);
  if (isRemote && isHybrid) return 'Remote / Hybrid';
  if (isRemote) return 'Remote';
  if (isHybrid) return 'Hybrid';
  if (/on[- ]?site|in[- ]person|work from office/.test(details)) return 'On-site';
  return 'Work mode not specified';
};

const formatPostedDate = (dateValue) => {
  const postedDate = new Date(dateValue);
  if (Number.isNaN(postedDate.getTime())) return dateValue || 'Date unavailable';
  const daysAgo = Math.max(0, Math.floor((Date.now() - postedDate.getTime()) / 86400000));
  if (daysAgo === 0) return 'Posted today';
  if (daysAgo === 1) return 'Posted 1 day ago';
  return `Posted ${daysAgo} days ago`;
};

const highlightSearchMatch = (value, query) => {
  const normalizedQuery = query.trim();
  const start = value.toLowerCase().indexOf(normalizedQuery.toLowerCase());
  if (!normalizedQuery || start < 0) return value;
  const end = start + normalizedQuery.length;
  return (
    <>
      {value.slice(0, start)}
      <mark>{value.slice(start, end)}</mark>
      {value.slice(end)}
    </>
  );
};

const buildEnrichedJobs = (jobList, matches = [], batchMatchError = '') => {
  const matchesByJobId = new Map(matches.map((match) => [match.job_id, match]));

  return jobList.map((job) => {
    const match = matchesByJobId.get(job.id);
    const matched = match?.matching_skills || [];
    const missing = match?.missing_skills || [];
    const totalReq = matched.length + missing.length;
    const matchScore = totalReq > 0 && Number.isFinite(match?.match_percentage)
      ? Math.round(match.match_percentage)
      : null;
    const atsScore = Number.isFinite(match?.ats_score) ? Math.round(match.ats_score) : null;

    return {
      id: job.id,
      title: job.title,
      company: job.company,
      location: job.location || 'Not specified',
      experienceRequirement: job.experience_requirement || 'Not specified',
      workMode: inferWorkMode(job),
      jobType: job.job_type || 'Not specified',
      roleCategory: job.role_category || job.roleCategory || job.category || job.role || '',
      jobSkills: [job.required_skills, job.skills]
        .flatMap((skills) => Array.isArray(skills) ? skills : [])
        .map((skill) => typeof skill === 'string' ? skill : skill?.name)
        .filter(Boolean),
      description: job.description || '',
      source: job.source || 'CareerPath',
      date: job.created_at ? job.created_at.slice(0, 10) : 'Date unavailable',
      applyUrl: job.source_url || '',
      matchScore,
      atsScore,
      scoreBasis: match?.score_basis || '',
      skillScore: Object.prototype.hasOwnProperty.call(match || {}, 'required_skills_match_score')
        ? (Number.isFinite(match?.required_skills_match_score)
          ? match.required_skills_match_score : null)
        : matchScore,
      roleScore: Number.isFinite(match?.semantic_role_fit_score)
        ? match.semantic_role_fit_score : null,
      experienceScore: Number.isFinite(match?.experience_project_relevance_score)
        ? match.experience_project_relevance_score : null,
      matchedSkills: matched,
      missingSkills: missing,
      matchError: matchScore === null
        ? batchMatchError || 'Match score unavailable.'
        : '',
      reasons: [
        ...(totalReq > 0 ? [`Matches ${matched.length} of ${totalReq} required skills`] : []),
        ...(job.description ? [job.description.slice(0, 90) + (job.description.length > 90 ? '...' : '')] : []),
      ],
    };
  });
};

const getHydratedCachedJobs = (userId) => {
  if (!userId) return undefined;
  const cachedPage = getUserCachedData(userId, 'jobsPage');
  if (Array.isArray(cachedPage)) return cachedPage;

  const cachedJobs = getUserCachedData(userId, 'jobs');
  const cachedMatches = getUserCachedData(userId, 'jobMatches');
  if (Array.isArray(cachedJobs) && Array.isArray(cachedMatches)) {
    const enriched = buildEnrichedJobs(cachedJobs, cachedMatches);
    setUserCachedData(userId, 'jobsPage', enriched);
    return enriched;
  }
  return undefined;
};

export default function Jobs() {
  const [initialDiscoverState] = useState(() => readJobDiscoverState());
  const [initialUserId] = useState(() => getCurrentUserId());
  const [initialJobs] = useState(() => getHydratedCachedJobs(initialUserId));
  const [initialSavedIds] = useState(() => {
    const cachedApps = initialUserId ? getUserCachedData(initialUserId, 'applications') : undefined;
    return Array.isArray(cachedApps) ? cachedApps.map((application) => application.job_id) : [];
  });
  const [jobs, setJobs] = useState(() => initialJobs || []);
  const [loading, setLoading] = useState(() => Boolean(initialUserId) && !Array.isArray(initialJobs));
  const [error, setError] = useState('');
  const [savedIds, setSavedIds] = useState(() => initialSavedIds);
  const [filters, setFilters] = useState(initialDiscoverState.filters);
  const [appliedFilters, setAppliedFilters] = useState(initialDiscoverState.appliedFilters);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [activeSuggestionIndex, setActiveSuggestionIndex] = useState(0);
  const searchContainerRef = useRef(null);
  const [openDropdown, setOpenDropdown] = useState('');
  const [showHighestFirst, setShowHighestFirst] = useState(initialDiscoverState.showHighestFirst);
  const [openDetails, setOpenDetails] = useState({});
  const [candidateName] = useState(() => {
    try {
      const user = JSON.parse(localStorage.getItem('careerpath_user') || '{}');
      return user.name || user.full_name || 'Candidate';
    } catch {
      return 'Candidate';
    }
  });

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setAppliedFilters((current) => current.search === filters.search
        ? current
        : { ...current, search: filters.search });
    }, 180);
    return () => window.clearTimeout(timer);
  }, [filters.search]);

  useEffect(() => {
    persistJobDiscoverState({ filters, appliedFilters, showHighestFirst });
  }, [filters, appliedFilters, showHighestFirst]);

  useEffect(() => {
    const dismissSuggestionsOutsideSearch = (event) => {
      if (!searchContainerRef.current?.contains(event.target)) setSuggestionsOpen(false);
    };
    document.addEventListener('pointerdown', dismissSuggestionsOutsideSearch);
    return () => document.removeEventListener('pointerdown', dismissSuggestionsOutsideSearch);
  }, []);

  useEffect(() => {
    let active = true;
    const fetchJobsAndMatches = async () => {
      setError('');
      const userId = getCurrentUserId();
      if (!userId) {
        setError('Sign in to calculate job match scores.');
        setLoading(false);
        return;
      }

      const cachedJobs = getHydratedCachedJobs(userId);
      if (cachedJobs) {
        setJobs(cachedJobs);
        setLoading(false);
        loadCachedApplications(userId)
          .then((applications) => {
            if (active) setSavedIds(applications.map((application) => application.job_id));
          })
          .catch((requestError) => {
            console.error('Could not load saved job IDs:', requestError);
          });
        return;
      }

      setLoading(true);
      try {
        const [enrichedJobs, applications] = await Promise.all([
          loadUserCachedData(userId, 'jobsPage', async () => {
            const jobList = await loadCachedJobs(userId);
            if (!jobList.length) return [];

            let matches = [];
            let batchMatchError = '';
            try {
              matches = await loadCachedJobMatches(userId);
            } catch (err) {
              batchMatchError = err.response?.data?.detail || 'Match scores are unavailable.';
            }

            return buildEnrichedJobs(jobList, matches, batchMatchError);
          }),
          loadCachedApplications(userId),
        ]);

        if (active) {
          setJobs(enrichedJobs);
          setSavedIds(applications.map((application) => application.job_id));
        }
      } catch (err) {
        if (active) {
          setError(err.response?.data?.detail || 'Failed to load jobs from backend.');
          setJobs([]);
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    void fetchJobsAndMatches();
    return () => {
      active = false;
    };
  }, []);

  const getFilteredJobs = (activeFilters) => jobs.filter((job) => {
    const matchesSearch = jobMatchesSearch(job, activeFilters.search);
    const selectedRole = ROLE_OPTIONS.find((option) => option.label === activeFilters.roles);
    const matchesRoles = !selectedRole || roleMatches(job.title, selectedRole);
    const matchesExperience = jobMatchesExperienceFilters(
      job.experienceRequirement,
      activeFilters.experience ? [activeFilters.experience] : [],
      activeFilters.yearsActive ? activeFilters.years : null,
    );
    const score = Number.isFinite(job.atsScore) ? job.atsScore : job.matchScore;
    const matchesScore = activeFilters.score === 0 || (score !== null && score >= activeFilters.score);
    return matchesSearch && matchesRoles && matchesExperience && matchesScore;
  });

  const previewJobs = getFilteredJobs(filters);
  const filteredJobs = getFilteredJobs(appliedFilters);
  const suggestions = createJobSearchSuggestions(jobs, filters.search);
  const showSuggestions = suggestionsOpen && filters.search.trim() !== '';
  if (showHighestFirst) {
    filteredJobs.sort((first, second) => {
      const firstScore = Number.isFinite(first.atsScore) ? first.atsScore : first.matchScore;
      const secondScore = Number.isFinite(second.atsScore) ? second.atsScore : second.matchScore;
      return (secondScore ?? -1) - (firstScore ?? -1);
    });
  }

  const updateFilter = (key, value) => setFilters((current) => ({ ...current, [key]: value }));
  const selectExperienceLevel = (level) => {
    const nextLevel = getNextExperienceLevel(filters.experience, level);
    setFilters((current) => ({
      ...current,
      experience: nextLevel,
      years: nextLevel ? EXPERIENCE_LEVEL_YEARS[nextLevel] : 4,
      yearsActive: Boolean(nextLevel),
    }));
  };
  const updateExperienceYears = (years) => {
    const experience = getExperienceLevelForYears(years);
    setFilters((current) => ({ ...current, experience, years, yearsActive: true }));
  };
  const applySearchImmediately = (search) => {
    setFilters((current) => ({ ...current, search }));
    setAppliedFilters((current) => ({ ...current, search }));
    setSuggestionsOpen(false);
    setActiveSuggestionIndex(0);
  };
  const selectSuggestion = (suggestion) => applySearchImmediately(suggestion.value);
  const handleSearchKeyDown = (event) => {
    if (event.key === 'Escape') {
      setSuggestionsOpen(false);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      applySearchImmediately(filters.search);
      return;
    }
    if (!showSuggestions || suggestions.length === 0) {
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveSuggestionIndex((current) => (current + 1) % suggestions.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveSuggestionIndex((current) => (current - 1 + suggestions.length) % suggestions.length);
    }
  };
  const toggleRoleSelection = (role) => {
    const roles = selectTargetRole(filters.roles, role);
    setFilters((current) => ({ ...current, roles }));
    setAppliedFilters((current) => ({ ...current, roles }));
    setOpenDropdown('');
  };
  const clearFilters = () => {
    const resetFilters = { ...EMPTY_JOB_FILTERS };
    setFilters(resetFilters);
    setAppliedFilters(resetFilters);
    setShowHighestFirst(true);
    persistJobDiscoverState({
      filters: resetFilters,
      appliedFilters: resetFilters,
      showHighestFirst: true,
    });
    setSuggestionsOpen(false);
    setActiveSuggestionIndex(0);
    setOpenDropdown('');
  };

  const handleSaveJob = async (job) => {
    if (savedIds.includes(job.id)) return;
    try {
      await careerApi.saveApplication(getCurrentUserId(), job.id, '');
      setSavedIds([...savedIds, job.id]);
    } catch (err) {
      setError(err.response?.data?.detail || 'Could not save job application.');
    }
  };

  return (
    <div className="jobs-page">
      <header className="jobs-page-heading">
        <div>
          <p className="jobs-eyebrow">CAREERPATH / DISCOVER</p>
          <h1>Find your next role</h1>
          <p>{loading ? 'Fetching jobs and calculating your match scores...' : 'A focused view of roles ranked against your resume.'}</p>
        </div>
      </header>

      {error && <div className="jobs-error">{error}</div>}

      <section className="jobs-filter-panel" aria-label="Job filters">
        <div className="jobs-search-row">
          <div className="jobs-search-container" ref={searchContainerRef}>
            <label className="jobs-search">
              <Search size={16} aria-hidden="true" />
              <input
                type="search"
                placeholder="Search jobs, skills, or titles (e.g., Python, FastAPI, Cyber Security)..."
                value={filters.search}
                onChange={(event) => {
                  updateFilter('search', event.target.value);
                  setSuggestionsOpen(Boolean(event.target.value.trim()));
                  setActiveSuggestionIndex(0);
                }}
                onFocus={() => setSuggestionsOpen(Boolean(filters.search.trim()))}
                onKeyDown={handleSearchKeyDown}
                aria-label="Search jobs, skills, or titles"
                aria-autocomplete="list"
                aria-controls="jobs-search-suggestions"
                aria-expanded={showSuggestions}
                aria-activedescendant={showSuggestions && suggestions[activeSuggestionIndex]
                  ? `job-search-suggestion-${activeSuggestionIndex}` : undefined}
              />
            </label>
            {showSuggestions && (
              <div id="jobs-search-suggestions" className="jobs-search-suggestions" role="listbox" aria-label="Job search suggestions">
                {suggestions.length > 0 ? suggestions.map((suggestion, index) => (
                  <button
                    type="button"
                    id={`job-search-suggestion-${index}`}
                    key={`${suggestion.kind}:${suggestion.value}`}
                    className={`jobs-search-suggestion${index === activeSuggestionIndex ? ' is-active' : ''}`}
                    role="option"
                    aria-selected={index === activeSuggestionIndex}
                    onMouseEnter={() => setActiveSuggestionIndex(index)}
                    onClick={() => selectSuggestion(suggestion)}
                  >
                    <span className="jobs-suggestion-copy">
                      <span className="jobs-suggestion-value">{highlightSearchMatch(suggestion.value, filters.search)}</span>
                      <span className="jobs-suggestion-kind">{suggestion.kind}</span>
                    </span>
                    <span className="jobs-suggestion-count">{suggestion.count} {suggestion.count === 1 ? 'job' : 'jobs'}</span>
                  </button>
                )) : (
                  <div className="jobs-search-no-suggestions">No matching suggestions</div>
                )}
              </div>
            )}
          </div>
          <div className="jobs-filter-actions">
            <button type="button" className="jobs-clear-button" onClick={clearFilters}>Clear All</button>
            <button
              type="button"
              className="jobs-apply-button"
              onClick={() => {
                setAppliedFilters({ ...filters });
                setSuggestionsOpen(false);
                setOpenDropdown('');
              }}
            >
              Apply Filters <span>({previewJobs.length} Jobs Found)</span>
            </button>
          </div>
        </div>

        <div className="jobs-filter-grid">
          <div className="jobs-filter-field jobs-role-field">
            <div className={`jobs-filter-control${openDropdown === 'roles' ? ' is-open' : ''}`}>
              <span className="jobs-filter-icon is-target"><Target size={15} /></span>
              <div className="jobs-filter-value">
                <div className="jobs-filter-label">
                  <span>Target Roles</span>
                </div>
                <div className="jobs-selected-pills">
                  {filters.roles ? (
                    <span className="jobs-filter-pill">
                      {filters.roles}
                      <button
                        type="button"
                        aria-label={`Remove ${filters.roles} filter`}
                        onClick={() => toggleRoleSelection(filters.roles)}
                      ><X size={11} /></button>
                    </span>
                  ) : <span className="jobs-control-placeholder">All Roles</span>}
                </div>
              </div>
              <button
                type="button"
                className="jobs-dropdown-toggle"
                aria-label="Toggle target roles"
                aria-expanded={openDropdown === 'roles'}
                onClick={() => setOpenDropdown(openDropdown === 'roles' ? '' : 'roles')}
              ><ChevronDown size={15} /></button>
              {openDropdown === 'roles' && (
                <div className="jobs-dropdown-menu" role="group" aria-label="Target roles">
                  {ROLE_OPTIONS.map((role) => {
                    const checked = filters.roles === role.label;
                    const count = jobs.filter((job) => roleMatches(job.title, role)).length;
                    return (
                      <label className="jobs-option-row" key={role.label}>
                        <input type="checkbox" checked={checked} onChange={() => toggleRoleSelection(role.label)} />
                        <span className="jobs-checkbox-mark">{checked && <Check size={11} />}</span>
                        <span className={`jobs-role-dot jobs-role-dot-${ROLE_OPTIONS.indexOf(role)}`} aria-hidden="true" />
                        <span className="jobs-option-label">{role.label}</span>
                        <span className="jobs-option-count">{count} jobs</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          <div className="jobs-filter-field jobs-experience-field">
            <div className={`jobs-filter-control${openDropdown === 'experience' ? ' is-open' : ''}`}>
              <span className="jobs-filter-icon is-experience"><Layers3 size={15} /></span>
              <button
                type="button"
                className="jobs-summary-trigger"
                aria-expanded={openDropdown === 'experience'}
                onClick={() => setOpenDropdown(openDropdown === 'experience' ? '' : 'experience')}
              >
                <span className="jobs-experience-trigger-copy">
                  <span className="jobs-filter-label">Experience Level</span>
                  <span className="jobs-experience-summary">
                    {filters.experience
                      ? <span className="jobs-filter-pill">{EXPERIENCE_OPTIONS.find((option) => option.id === filters.experience)?.summary}</span>
                      : <span className="jobs-control-placeholder">Any experience level</span>}
                  </span>
                </span>
                <ChevronDown size={15} />
              </button>
              {filters.experience && (
                <button
                  type="button"
                  className="jobs-inline-clear"
                  aria-label="Clear experience level"
                  onClick={() => selectExperienceLevel(filters.experience)}
                ><X size={13} /></button>
              )}
              {openDropdown === 'experience' && (
                <div className="jobs-dropdown-menu jobs-experience-menu" role="radiogroup" aria-label="Experience level">
                  <button
                    type="button"
                    className={`jobs-experience-option${filters.experience === '' ? ' is-selected' : ''}`}
                    role="radio"
                    aria-checked={filters.experience === ''}
                    onClick={() => {
                      setFilters((current) => ({ ...current, experience: '', years: 4, yearsActive: false }));
                    }}
                  >
                    <span className="jobs-radio-mark" />
                    <span className="jobs-option-label">Any Experience Level</span>
                  </button>
                  {EXPERIENCE_OPTIONS.map((option) => {
                    const checked = filters.experience === option.id;
                    return (
                      <button
                        type="button"
                        className={`jobs-experience-option${checked ? ' is-selected' : ''}`}
                        key={option.id}
                        role="radio"
                        aria-checked={checked}
                        onClick={() => selectExperienceLevel(option.id)}
                      >
                        <span className="jobs-radio-mark" />
                        <span className="jobs-option-label">{option.label}</span>
                      </button>
                    );
                  })}
                  <div className="jobs-years-control">
                    <div className="jobs-years-label"><span>0 years</span><span>Up to {filters.years} years</span></div>
                    <input
                      type="range"
                      min="0"
                      max="12"
                      value={filters.years}
                      aria-label="Experience years selected"
                      onChange={(event) => updateExperienceYears(Number(event.target.value))}
                    />
                    <div className="jobs-years-ticks" aria-hidden="true"><span>Entry</span><span>Mid</span><span>Senior</span><span>Lead</span></div>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="jobs-filter-field jobs-score-field">
            <div className={`jobs-filter-control${openDropdown === 'score' ? ' is-open' : ''}`}>
              <span className="jobs-filter-icon is-score"><Sparkles size={15} /></span>
              <button
                type="button"
                className="jobs-score-trigger"
                aria-expanded={openDropdown === 'score'}
                onClick={() => setOpenDropdown(openDropdown === 'score' ? '' : 'score')}
              >
                <span className="jobs-experience-trigger-copy">
                  <span className="jobs-filter-label">Match Score</span>
                  <span className={`jobs-match-pill ${SCORE_OPTIONS.find((option) => option.value === filters.score)?.className || (filters.score > 0 ? 'is-emerald' : 'is-neutral')}`}>
                    {SCORE_OPTIONS.find((option) => option.value === filters.score)?.summary || (filters.score > 0 ? `>${filters.score}%` : 'Any')}
                  </span>
                </span>
                <ChevronDown size={15} />
              </button>
              {filters.score > 0 && (
                <button
                  type="button"
                  className="jobs-inline-clear"
                  aria-label="Clear match score filter"
                  onClick={() => updateFilter('score', 0)}
                ><X size={13} /></button>
              )}
              {openDropdown === 'score' && (
                <div className="jobs-dropdown-menu jobs-score-menu" role="group" aria-label="Minimum match score">
                  {SCORE_OPTIONS.map((option) => (
                    <button
                      type="button"
                      key={option.value}
                      className={`jobs-score-option${filters.score === option.value ? ' is-selected' : ''}`}
                      onClick={() => {
                        updateFilter('score', option.value);
                        setOpenDropdown('');
                      }}
                    >
                      <span className={`jobs-match-pill ${option.className}`}>{option.summary}</span>
                      <span className="jobs-option-label">{option.label}</span>
                      {filters.score === option.value && <Check size={14} />}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

        </div>
      </section>

      <section className="jobs-results-section" aria-labelledby="jobs-results-title">
        <div className="jobs-results-heading">
          <div>
            <h2 id="jobs-results-title">Job Matches for {candidateName}</h2>
            <p>{filteredJobs.length} Matching Jobs based on Resume &amp; Selected Filters</p>
          </div>
          <label className="jobs-sort-toggle">
            <span>Show highest AI match score first</span>
            <input type="checkbox" checked={showHighestFirst} onChange={(event) => setShowHighestFirst(event.target.checked)} />
            <span className="jobs-switch" aria-hidden="true" />
          </label>
        </div>

        <div className="jobs-results-grid">
          {filteredJobs.map((job) => {
            const isSaved = savedIds.includes(job.id);
            const atsScore = Number.isFinite(job.atsScore) ? job.atsScore : null;
            const displayScore = atsScore ?? job.matchScore;
            const expanded = Boolean(openDetails[job.id]);
            return (
              <article key={job.id} className="jobs-result-card">
                <div className="jobs-card-heading">
                  <div className="jobs-card-title-block">
                    <h3>{job.title}</h3>
                    <p className="jobs-card-company">{job.company}</p>
                  </div>
                  <span className={`jobs-score-badge${displayScore === null ? ' is-unavailable' : ''}`}>
                    {displayScore === null ? 'Match unavailable' : `${displayScore}% AI Match Score`}
                  </span>
                </div>

                <div className="jobs-card-meta">
                  <span><MapPin size={14} />{job.workMode} · {job.location}</span>
                  <span><Briefcase size={14} />{job.experienceRequirement}</span>
                  <span>{job.jobType}</span>
                  <span>{formatPostedDate(job.date)}</span>
                </div>
                <p className="jobs-matched-skills">
                  <strong>Matches:</strong> {job.matchScore === null ? 'Skills unavailable' : job.matchedSkills.length ? job.matchedSkills.join(', ') : 'No matching skills listed'}
                </p>

                {expanded && (
                  <div className="jobs-card-details">
                    {atsScore !== null && <p>Skill match {Number.isFinite(job.skillScore) ? job.skillScore : '—'}% · Role keywords {Number.isFinite(job.roleScore) ? job.roleScore : '—'}% · Experience/projects {Number.isFinite(job.experienceScore) ? job.experienceScore : '—'}%</p>}
                    {job.scoreBasis && <p>{job.scoreBasis}</p>}
                    <p><strong>Missing skills:</strong> {job.matchScore === null ? 'Unavailable' : job.missingSkills.length ? job.missingSkills.join(', ') : 'None listed'}</p>
                    {job.matchError && <p className="jobs-match-error">{job.matchError}</p>}
                    {job.reasons.length > 0 && <p><strong>Why it matches:</strong> {job.reasons.join(' · ')}</p>}
                    <p className="jobs-card-source">{job.source}</p>
                  </div>
                )}

                <div className="jobs-card-actions">
                  <button
                    type="button"
                    className="jobs-details-button"
                    aria-expanded={expanded}
                    onClick={() => setOpenDetails((current) => ({ ...current, [job.id]: !current[job.id] }))}
                  >{expanded ? 'Hide Details' : 'View Details'}</button>
                  {job.applyUrl && (
                    <a href={job.applyUrl} target="_blank" rel="noreferrer" className="jobs-quick-apply">
                      Quick Apply <ExternalLink size={13} />
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => handleSaveJob(job)}
                    className={`jobs-save-button${isSaved ? ' is-saved' : ''}`}
                  >
                    {isSaved ? <><CheckCircle2 size={14} /> Saved</> : <><BookmarkPlus size={14} /> Save Job</>}
                  </button>
                </div>
              </article>
            );
          })}
          {!loading && filteredJobs.length === 0 && (
            <div className="jobs-empty-state">
              {jobs.length === 0 ? 'No job listings are available yet.' : 'No jobs match the selected filters.'}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}