import { useState, useEffect } from 'react';
import { Briefcase, MapPin, ExternalLink, BookmarkPlus, CheckCircle2 } from 'lucide-react';
import {
  careerApi,
  getCurrentUserId,
  getUserCachedData,
  loadCachedApplications,
  loadCachedJobMatches,
  loadCachedJobs,
  loadUserCachedData,
} from '../services/api';

export default function Jobs() {
  const [initialJobs] = useState(() =>
    getUserCachedData(getCurrentUserId(), 'jobsPage'));
  const [jobs, setJobs] = useState(() => initialJobs || []);
  const [loading, setLoading] = useState(() => !initialJobs);
  const [error, setError] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [locationFilter, setLocationFilter] = useState('');
  const [modeFilter, setModeFilter] = useState('All');
  const [savedIds, setSavedIds] = useState([]);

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

      const cachedJobs = getUserCachedData(userId, 'jobsPage');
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
            const matchesByJobId = new Map(matches.map((match) => [match.job_id, match]));

            const enriched = jobList.map((job) => {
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
                workMode: job.job_type || 'Not specified',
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

            enriched.sort((a, b) => {
              const aHasAtsScore = Number.isFinite(a.atsScore);
              const bHasAtsScore = Number.isFinite(b.atsScore);
              if (aHasAtsScore && bHasAtsScore) return b.atsScore - a.atsScore;
              if (aHasAtsScore !== bHasAtsScore) return aHasAtsScore ? -1 : 1;
              return (b.matchScore ?? -1) - (a.matchScore ?? -1);
            });
            return enriched;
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

  const filteredJobs = jobs.filter((job) => {
    const matchesRole = job.title.toLowerCase().includes(roleFilter.toLowerCase());
    const matchesLoc = job.location.toLowerCase().includes(locationFilter.toLowerCase());
    const matchesMode = modeFilter === 'All' || job.workMode.toLowerCase() === modeFilter.toLowerCase();
    return matchesRole && matchesLoc && matchesMode;
  });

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
    <div style={{ maxWidth: '960px' }}>
      <h1 style={{ fontSize: '24px', fontWeight: '700', color: '#f8fafc', marginBottom: '6px' }}>
        Job Discovery & Match Scores
      </h1>
      <p style={{ color: '#b0bdcf', marginBottom: '20px', fontSize: '14px' }}>
        {loading
          ? 'Fetching jobs and calculating skill match scores...'
          : 'Listings use weighted ATS scores when multiple evidence dimensions are available; otherwise, the skill match is shown separately.'}
      </p>

      {error && (
        <div style={{ marginBottom: '16px', padding: '12px 14px', background: 'rgba(239, 68, 68, 0.14)', border: '1px solid rgba(239, 68, 68, 0.35)', borderRadius: '10px', color: '#fca5a5', fontSize: '13px' }}>
          {error}
        </div>
      )}

      {/* Filters */}
      <div
        className="ai-card"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
          gap: '12px',
          padding: '16px',
          marginBottom: '20px',
        }}
      >
        <input
          type="text"
          placeholder="Filter by role (e.g. Frontend)"
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          className="ai-input"
        />
        <input
          type="text"
          placeholder="Filter by location (e.g. Chennai)"
          value={locationFilter}
          onChange={(e) => setLocationFilter(e.target.value)}
          className="ai-input"
        />
        <select
          value={modeFilter}
          onChange={(e) => setModeFilter(e.target.value)}
          className="ai-input"
        >
          <option value="All">All Work Modes</option>
          <option value="On-site">On-site</option>
          <option value="Hybrid">Hybrid</option>
          <option value="Remote">Remote</option>
          <option value="Full-time">Full-time</option>
        </select>
      </div>

      {/* Job Cards */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {filteredJobs.map((job) => {
          const isSaved = savedIds.includes(job.id);
          const atsScore = Number.isFinite(job.atsScore) ? job.atsScore : null;
          return (
            <div key={job.id} className="ai-card" style={{ padding: '22px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px', marginBottom: '14px' }}>
                <div>
                  <h2 style={{ fontSize: '18px', fontWeight: '700', color: '#f8fafc', margin: '0 0 6px' }}>{job.title}</h2>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '14px', fontSize: '13px', color: '#b0bdcf' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', color: '#cbd5e1' }}>
                      <Briefcase size={14} color="#a5b4fc" /> {job.company}
                    </span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                      <MapPin size={14} color="#67e8f9" /> {job.location} ({job.workMode})
                    </span>
                    <span>Experience required: {job.experienceRequirement || 'Not specified'}</span>
                    <span>Source: {job.source} · {job.date}</span>
                  </div>
                </div>

                <div
                  style={{
                    background: 'linear-gradient(135deg, rgba(99, 102, 241, 0.25), rgba(34, 211, 238, 0.2))',
                    border: '1px solid rgba(34, 211, 238, 0.45)',
                    color: '#67e8f9',
                    padding: '6px 14px',
                    borderRadius: '999px',
                    fontWeight: '700',
                    fontSize: '14px',
                    boxShadow: '0 0 14px rgba(34, 211, 238, 0.2)',
                  }}
                >
                  {atsScore === null
                    ? `Skill Match: ${job.matchScore === null ? 'Unavailable' : `${job.matchScore}%`}`
                    : `ATS Fit: ${atsScore}%`}
                </div>
              </div>

              {/* Match Breakdown & Reasons */}
              <div style={{ background: 'rgba(9, 13, 22, 0.65)', border: '1px solid rgba(148, 163, 184, 0.14)', borderRadius: '12px', padding: '14px', marginBottom: '16px', fontSize: '13px' }}>
                {atsScore !== null && (
                  <div style={{ marginBottom: '8px', color: '#b0bdcf' }}>
                    Skill match {Number.isFinite(job.skillScore) ? job.skillScore : '—'}% · Role keywords {Number.isFinite(job.roleScore) ? job.roleScore : '—'}% · Experience/projects {Number.isFinite(job.experienceScore) ? job.experienceScore : '—'}%
                    <div style={{ marginTop: '4px' }}>{job.scoreBasis}</div>
                  </div>
                )}
                <div style={{ marginBottom: '6px', color: '#cbd5e1' }}>
                  <strong style={{ color: '#6ee7b7' }}>Matched Skills:</strong>{' '}
                  {job.matchScore === null ? 'Unavailable' : job.matchedSkills.length > 0 ? job.matchedSkills.join(', ') : 'None'}
                </div>
                <div style={{ marginBottom: '8px', color: '#cbd5e1' }}>
                  <strong style={{ color: '#fca5a5' }}>Missing Skills:</strong>{' '}
                  {job.matchScore === null ? 'Unavailable' : job.missingSkills.length > 0 ? job.missingSkills.join(', ') : 'None'}
                </div>
                {job.matchError && <div style={{ color: '#fca5a5', marginBottom: '8px' }}>{job.matchError}</div>}
                <div style={{ color: '#b0bdcf' }}>
                  {job.reasons.length > 0 && (
                    <>
                      <strong style={{ color: '#e2e8f0' }}>Why it matches:</strong>
                      <ul style={{ margin: '4px 0 0', paddingLeft: '18px' }}>
                        {job.reasons.map((r, idx) => (
                          <li key={idx} style={{ marginBottom: '3px' }}>{r}</li>
                        ))}
                      </ul>
                    </>
                  )}
                </div>
              </div>

              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                {job.applyUrl && (
                  <a
                    href={job.applyUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="ai-btn-primary"
                    style={{ textDecoration: 'none' }}
                  >
                    Official Application Link <ExternalLink size={14} />
                  </a>
                )}

                <button
                  type="button"
                  onClick={() => handleSaveJob(job)}
                  className="ai-btn-secondary"
                  style={isSaved ? { borderColor: '#6ee7b7', color: '#6ee7b7', background: 'rgba(16, 185, 129, 0.12)' } : undefined}
                >
                  {isSaved ? <><CheckCircle2 size={15} /> Saved to Tracker</> : <><BookmarkPlus size={15} /> Save Job</>}
                </button>
              </div>
            </div>
          );
        })}
        {!loading && filteredJobs.length === 0 && (
          <div className="ai-card" style={{ padding: '20px', color: '#b0bdcf', fontSize: '14px' }}>
            {jobs.length === 0 ? 'No job listings are available yet.' : 'No jobs match the selected filters.'}
          </div>
        )}
      </div>
    </div>
  );
}