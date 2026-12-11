import { useEffect, useMemo, useState } from 'react';
import {
  BookmarkPlus,
  Briefcase,
  Building2,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  Clock3,
  ExternalLink,
  MapPin,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import {
  careerApi,
  getCurrentUserId,
  getUserCachedData,
  invalidateUserDataCache,
  loadCachedApplications,
  loadCachedJobMatches,
  loadCachedJobs,
  loadUserCachedData,
} from '../services/api';
import {
  EXPERIENCE_OPTIONS,
  filterAndSortJobs,
  getUniqueJobRoles,
} from '../utils/jobFilters';
import './Jobs.css';

const EMPTY_FILTERS = {
  roles: [],
  experience: [],
  minMatchScore: '',
};

const asText = (value) => (typeof value === 'string' ? value.trim() : '');

function levelForMinimum(minimum) {
  if (minimum < 2) return 'Entry Level';
  if (minimum < 5) return 'Mid-Level';
  if (minimum < 8) return 'Senior Level';
  return 'Lead/Principal';
}

function formatExperienceRange(minimum, maximum) {
  if (maximum === Infinity) return `${minimum}+ years`;
  if (minimum === null) return 'Unknown';
  return `${minimum}-${maximum} years`;
}

function getExperience(job) {
  const rawMinValue = job.experience_min_years ?? job.min_experience_years;
  const rawMaxValue = job.experience_max_years ?? job.max_experience_years;
  const rawMin = Number(rawMinValue);
  const rawMax = Number(rawMaxValue);
  const hasMin = rawMinValue !== null
    && rawMinValue !== undefined
    && rawMinValue !== ''
    && Number.isFinite(rawMin);
  const hasMax = rawMaxValue !== null
    && rawMaxValue !== undefined
    && rawMaxValue !== ''
    && Number.isFinite(rawMax);
  const storedLevel = asText(job.experience_level);
  const recognizedLevel = EXPERIENCE_OPTIONS.some((option) => option.level === storedLevel);

  if (recognizedLevel) {
    if (storedLevel === 'Unknown') {
      return {
        label: 'Unknown',
        min: hasMin ? rawMin : null,
        max: hasMax ? rawMax : null,
        level: storedLevel,
      };
    }

    const option = EXPERIENCE_OPTIONS.find((item) => item.level === storedLevel);
    const min = hasMin ? rawMin : option.min;
    const max = hasMax ? rawMax : option.max;
    return {
      label: formatExperienceRange(min, max),
      min,
      max,
      level: storedLevel,
    };
  }

  if (hasMin) {
    const max = hasMax ? rawMax : Infinity;
    return {
      label: formatExperienceRange(rawMin, max),
      min: rawMin,
      max,
      level: levelForMinimum(rawMin),
    };
  }

  if (hasMax) {
    return { label: 'Unknown', min: null, max: rawMax, level: 'Unknown' };
  }

  const directExperience = asText(job.experience || job.experience_level);
  const description = asText(job.description);
  const text = `${directExperience}\n${description}`;
  const minimum = text.match(/minimum\s+experience\s*:?\s*(\d+(?:\.\d+)?)/i);
  const maximum = text.match(/maximum\s+experience\s*:?\s*(\d+(?:\.\d+)?)/i);

  if (minimum || maximum) {
    const min = minimum ? Number(minimum[1]) : null;
    const max = maximum ? Number(maximum[1]) : null;
    return {
      label: min !== null
        ? formatExperienceRange(min, max ?? Infinity)
        : 'Unknown',
      min,
      max: max ?? (min === null ? null : Infinity),
      level: min === null ? 'Unknown' : levelForMinimum(min),
    };
  }

  const range = text.match(/\b(\d+(?:\.\d+)?)\s*(?:-|to)\s*(\d+(?:\.\d+)?)\s*(?:years?|yrs?)\b/i);
  if (range) {
    const min = Number(range[1]);
    const max = Number(range[2]);
    return {
      label: formatExperienceRange(min, max),
      min,
      max,
      level: levelForMinimum(min),
    };
  }

  const openRange = text.match(/\b(\d+(?:\.\d+)?)\s*\+\s*(?:years?|yrs?)\b/i);
  if (openRange) {
    const min = Number(openRange[1]);
    return { label: formatExperienceRange(min, Infinity), min, max: Infinity, level: levelForMinimum(min) };
  }

  const single = text.match(/\b(\d+(?:\.\d+)?)\s*(?:years?|yrs?)\b/i);
  if (single) {
    const years = Number(single[1]);
    return { label: `${years} years`, min: years, max: years, level: levelForMinimum(years) };
  }

  return directExperience
    ? { label: directExperience, min: null, max: null, level: 'Unknown' }
    : { label: 'Unknown', min: null, max: null, level: 'Unknown' };
}

function skillNames(values) {
  if (!Array.isArray(values)) return [];
  return values
    .map((value) => (typeof value === 'string' ? value : asText(value?.name)))
    .filter(Boolean);
}

function formatPostedDate(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return asText(value);
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date);
}

function enrichJobs(jobList, matches, batchMatchError) {
  const matchesByJobId = new Map(matches.map((match) => [match.job_id, match]));

  return jobList.map((job) => {
    const match = matchesByJobId.get(job.id);
    const matchedSkills = skillNames(match?.matching_skills);
    const missingSkills = skillNames(match?.missing_skills);
    const matchScore = Number.isFinite(match?.match_percentage)
      ? match.match_percentage
      : null;
    const atsScore = Number.isFinite(match?.ats_score) ? match.ats_score : null;
    const postedDate = job.posted_at || job.posted_date || job.created_at || '';
    const experience = getExperience(job);

    return {
      ...job,
      discoveryVersion: 3,
      employmentType: asText(job.employment_type || job.job_type),
      experienceLabel: experience?.label || '',
      experienceMin: experience?.min ?? null,
      experienceMax: experience?.max ?? null,
      experienceLevel: experience?.level || 'Unknown',
      postedDate: formatPostedDate(postedDate),
      applyUrl: asText(job.source_url || job.apply_url),
      matchScore,
      atsScore,
      skillScore: Number.isFinite(match?.required_skills_match_score)
        ? match.required_skills_match_score
        : matchScore,
      roleScore: Number.isFinite(match?.semantic_role_fit_score)
        ? match.semantic_role_fit_score
        : null,
      experienceScore: Number.isFinite(match?.experience_project_relevance_score)
        ? match.experience_project_relevance_score
        : null,
      scoreBasis: asText(match?.score_basis),
      matchedSkills,
      missingSkills,
      searchSkills: skillNames(job.required_skills)
        .concat(skillNames(job.skills), matchedSkills, missingSkills),
      matchError: matchScore === null
        ? batchMatchError || 'Match score unavailable.'
        : '',
    };
  });
}

function toggleSelection(values, value) {
  return values.includes(value)
    ? values.filter((item) => item !== value)
    : [...values, value];
}

export default function Jobs() {
  const [initialJobs] = useState(() => getUserCachedData(getCurrentUserId(), 'jobsPage'));
  const [jobs, setJobs] = useState(() => initialJobs || []);
  const [loading, setLoading] = useState(() => !initialJobs);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [roleSearch, setRoleSearch] = useState('');
  const [draftFilters, setDraftFilters] = useState(EMPTY_FILTERS);
  const [appliedFilters, setAppliedFilters] = useState(EMPTY_FILTERS);
  const [sortByMatch, setSortByMatch] = useState(true);
  const [savedIds, setSavedIds] = useState([]);
  const [expandedJobIds, setExpandedJobIds] = useState([]);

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

      let cachedJobs = getUserCachedData(userId, 'jobsPage');
      if (Array.isArray(cachedJobs) && cachedJobs.some((job) => job?.discoveryVersion !== 3)) {
        invalidateUserDataCache(userId, ['jobs', 'jobsPage']);
        cachedJobs = null;
        setJobs([]);
      }

      if (Array.isArray(cachedJobs)) {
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
            } catch (matchRequestError) {
              batchMatchError = matchRequestError.response?.data?.detail || 'Match scores are unavailable.';
            }

            return enrichJobs(jobList, matches, batchMatchError);
          }),
          loadCachedApplications(userId),
        ]);

        if (active) {
          setJobs(enrichedJobs);
          setSavedIds(applications.map((application) => application.job_id));
        }
      } catch (requestError) {
        if (active) {
          setError(requestError.response?.data?.detail || 'Failed to load jobs from backend.');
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

  const visibleJobs = useMemo(
    () => filterAndSortJobs(jobs, appliedFilters, searchQuery, sortByMatch),
    [jobs, appliedFilters, searchQuery, sortByMatch],
  );
  const roleOptions = useMemo(() => getUniqueJobRoles(jobs), [jobs]);
  const visibleRoles = roleOptions.filter(({ role }) => role.toLowerCase().includes(roleSearch.toLowerCase()));

  const handleClearAll = () => {
    setSearchQuery('');
    setRoleSearch('');
    setDraftFilters(EMPTY_FILTERS);
    setAppliedFilters(EMPTY_FILTERS);
  };

  const handleSaveJob = async (job) => {
    if (savedIds.includes(job.id)) return;
    try {
      await careerApi.saveApplication(getCurrentUserId(), job.id, '');
      setSavedIds((currentIds) => [...currentIds, job.id]);
    } catch (requestError) {
      setError(requestError.response?.data?.detail || 'Could not save job application.');
    }
  };

  return (
    <main className="jobs-page">
      <header className="jobs-heading">
        <div>
          <p className="jobs-eyebrow"><Sparkles size={15} /> CareerPath AI</p>
          <h1>Discover your next opportunity</h1>
          <p className="jobs-subtitle">
            {loading
              ? 'Loading jobs and your skill matches...'
              : 'Explore roles ranked with your real skills and resume-derived profile.'}
          </p>
        </div>
      </header>

      {error && <div className="jobs-error" role="alert">{error}</div>}

      <section className="jobs-filter-panel" aria-label="Job filters">
        <div className="jobs-search-row">
          <label className="jobs-search">
            <Search size={18} aria-hidden="true" />
            <span className="sr-only">Search jobs, skills, companies, or keywords</span>
            <input
              type="search"
              placeholder="Search jobs, skills, companies, or keywords..."
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
            />
          </label>
          <div className="jobs-filter-actions">
            <button type="button" className="jobs-clear-button" onClick={handleClearAll}>
              Clear All
            </button>
            <button
              type="button"
              className="ai-btn-primary jobs-apply-button"
              onClick={() => setAppliedFilters({ ...draftFilters })}
            >
              <SlidersHorizontal size={16} /> Apply Filters
            </button>
          </div>
        </div>

        <div className="jobs-filter-grid">
          <div className="jobs-filter-field jobs-role-field">
            <details className="jobs-dropdown">
              <summary>
                <span>Target roles</span>
                <span className="jobs-dropdown-count">
                  {draftFilters.roles.length
                    ? `${draftFilters.roles.length} selected`
                    : roleOptions.length
                      ? `${roleOptions.length} available`
                      : 'Any role'}
                </span>
                <ChevronDown size={16} />
              </summary>
              <div className="jobs-dropdown-panel">
                <label className="jobs-dropdown-search">
                  <Search size={15} />
                  <span className="sr-only">Search target roles</span>
                  <input
                    type="search"
                    placeholder="Search roles..."
                    value={roleSearch}
                    onChange={(event) => setRoleSearch(event.target.value)}
                  />
                </label>
                <div className="jobs-checkbox-list">
                  {visibleRoles.map(({ role, jobCount }) => (
                    <label className="jobs-checkbox-option jobs-role-option" key={role}>
                      <input
                        type="checkbox"
                        checked={draftFilters.roles.includes(role)}
                        onChange={() => setDraftFilters((filters) => ({
                          ...filters,
                          roles: toggleSelection(filters.roles, role),
                        }))}
                      />
                      <span>{role}</span>
                      <span className="jobs-role-count">{jobCount} {jobCount === 1 ? 'job' : 'jobs'}</span>
                    </label>
                  ))}
                  {!visibleRoles.length && <span className="jobs-dropdown-empty">No roles found.</span>}
                </div>
              </div>
            </details>
            {!!draftFilters.roles.length && (
              <div className="jobs-selected-tags" aria-label="Selected target roles">
                {draftFilters.roles.map((role) => (
                  <button
                    type="button"
                    className="jobs-filter-tag"
                    key={role}
                    onClick={() => setDraftFilters((filters) => ({
                      ...filters,
                      roles: filters.roles.filter((item) => item !== role),
                    }))}
                  >
                    {role}<X size={13} />
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="jobs-filter-field">
            <details className="jobs-dropdown">
              <summary>
                <span>Experience level</span>
                <span className="jobs-dropdown-count">
                  {draftFilters.experience.length ? `${draftFilters.experience.length} selected` : 'Any level'}
                </span>
                <ChevronDown size={16} />
              </summary>
              <div className="jobs-dropdown-panel">
                <div className="jobs-checkbox-list">
                  {EXPERIENCE_OPTIONS.map((option) => (
                    <label className="jobs-checkbox-option" key={option.id}>
                      <input
                        type="checkbox"
                        checked={draftFilters.experience.includes(option.id)}
                        onChange={() => setDraftFilters((filters) => ({
                          ...filters,
                          experience: toggleSelection(filters.experience, option.id),
                        }))}
                      />
                      <span>{option.label}</span>
                    </label>
                  ))}
                </div>
              </div>
            </details>
            {!!draftFilters.experience.length && (
              <div className="jobs-selected-tags" aria-label="Selected experience levels">
                {EXPERIENCE_OPTIONS.filter((option) => draftFilters.experience.includes(option.id)).map((option) => (
                  <button
                    type="button"
                    className="jobs-filter-tag"
                    key={option.id}
                    onClick={() => setDraftFilters((filters) => ({
                      ...filters,
                      experience: filters.experience.filter((item) => item !== option.id),
                    }))}
                  >
                    {option.label}<X size={13} />
                  </button>
                ))}
              </div>
            )}
          </div>

          <label className="jobs-filter-select">
            <span>Minimum match score</span>
            <select
              value={draftFilters.minMatchScore}
              onChange={(event) => setDraftFilters((filters) => ({
                ...filters,
                minMatchScore: event.target.value,
              }))}
            >
              <option value="">Any score</option>
              <option value="50">Above 50%</option>
              <option value="75">Above 75%</option>
              <option value="90">Above 90%</option>
            </select>
          </label>

        </div>
      </section>

      <section className="jobs-results" aria-label="Job matches">
        <div className="jobs-results-heading">
          <div>
            <h2>Job matches</h2>
            <p>{loading ? 'Loading listings...' : `${visibleJobs.length} matching ${visibleJobs.length === 1 ? 'job' : 'jobs'}`}</p>
          </div>
          <label className="jobs-sort-toggle">
            <input
              type="checkbox"
              checked={sortByMatch}
              onChange={(event) => setSortByMatch(event.target.checked)}
            />
            <span>Highest AI match first</span>
          </label>
        </div>

        <div className="jobs-card-grid">
          {visibleJobs.map((job) => {
            const isSaved = savedIds.includes(job.id);
            const isExpanded = expandedJobIds.includes(job.id);
            const matchDataAvailable = job.matchScore !== null;
            const atsScoreAvailable = job.atsScore !== null;

            return (
              <article className="jobs-card" key={job.id}>
                <div className="jobs-card-top">
                  <div className="jobs-card-title-wrap">
                    <h3>{job.title || 'Untitled role'}</h3>
                    <p className="jobs-company"><Building2 size={15} /> {job.company || 'Company not specified'}</p>
                  </div>
                  <div className={`jobs-match-badge${matchDataAvailable || atsScoreAvailable ? '' : ' jobs-match-badge--unavailable'}`}>
                    {atsScoreAvailable
                      ? `${Math.round(job.atsScore)}% ATS fit`
                      : matchDataAvailable ? `${Math.round(job.matchScore)}% skill match` : 'Match unavailable'}
                  </div>
                </div>

                <div className="jobs-meta">
                  {job.location && <span><MapPin size={15} />{job.location}</span>}
                  {job.employmentType && <span><Briefcase size={15} />{job.employmentType}</span>}
                  {job.experienceLabel && <span><Clock3 size={15} />{job.experienceLabel}</span>}
                  {job.postedDate && <span><CalendarDays size={15} />Posted {job.postedDate}</span>}
                </div>

                <div className="jobs-skills">
                  {atsScoreAvailable && (
                    <p className="jobs-score-breakdown">
                      Skills {job.skillScore ?? '—'}% · Role fit {job.roleScore ?? '—'}% · Experience/projects {job.experienceScore ?? '—'}%
                      {job.scoreBasis && <span> {job.scoreBasis}</span>}
                    </p>
                  )}
                  <div>
                    <h4>Matched skills</h4>
                    {matchDataAvailable && job.matchedSkills.length
                      ? <div className="jobs-skill-tags">{job.matchedSkills.map((skill) => <span className="jobs-skill-tag jobs-skill-tag--matched" key={skill}>{skill}</span>)}</div>
                      : <p>{matchDataAvailable ? 'No matched skills reported.' : 'Unavailable without a match result.'}</p>}
                  </div>
                  <div>
                    <h4>Skills to build</h4>
                    {matchDataAvailable && job.missingSkills.length
                      ? <div className="jobs-skill-tags">{job.missingSkills.map((skill) => <span className="jobs-skill-tag jobs-skill-tag--missing" key={skill}>{skill}</span>)}</div>
                      : <p>{matchDataAvailable ? 'No missing skills reported.' : 'Unavailable without a match result.'}</p>}
                  </div>
                </div>

                {job.matchError && <p className="jobs-match-error">{job.matchError}</p>}

                {isExpanded && (
                  <div className="jobs-description">
                    <h4>Job details</h4>
                    {job.description
                      ? <p>{job.description}</p>
                      : <p>No additional description is available for this listing.</p>}
                  </div>
                )}

                <div className="jobs-card-actions">
                  <button
                    type="button"
                    className="jobs-outline-button"
                    onClick={() => setExpandedJobIds((current) => toggleSelection(current, job.id))}
                  >
                    {isExpanded ? 'Hide Details' : 'View Details'}
                  </button>
                  {job.applyUrl && (
                    <a className="ai-btn-primary jobs-external-apply" href={job.applyUrl} target="_blank" rel="noreferrer">
                      Apply on company site <ExternalLink size={14} />
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => handleSaveJob(job)}
                    className={`jobs-outline-button${isSaved ? ' jobs-saved-button' : ''}`}
                    disabled={isSaved}
                  >
                    {isSaved
                      ? <><CheckCircle2 size={15} /> Saved to tracker</>
                      : <><BookmarkPlus size={15} /> Save job</>}
                  </button>
                </div>
              </article>
            );
          })}
        </div>

        {!loading && visibleJobs.length === 0 && (
          <div className="jobs-empty-state">
            <Search size={25} />
            <h3>{jobs.length ? 'No jobs match your selected filters. Try changing your filters.' : 'No job listings available'}</h3>
            <p>{jobs.length ? 'Try adjusting your search or clearing one or more filters.' : 'Job listings will appear here when they are available.'}</p>
            {jobs.length > 0 && <button type="button" className="jobs-clear-button" onClick={handleClearAll}>Clear all filters</button>}
          </div>
        )}
      </section>
    </main>
  );
}
