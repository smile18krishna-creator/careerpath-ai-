
import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  Briefcase,
  CheckCircle2,
  ClipboardList,
  ExternalLink,
  FileCheck2,
  FileText,
  Sparkles,
  Target,
  X,
} from 'lucide-react';
import {
  careerApi,
  getCurrentUserId,
  getUserCachedData,
  loadCachedApplications,
  loadCachedJobMatches,
  loadCachedJobs,
  loadCachedSkillGap,
  loadLatestResumeAnalysis,
  loadLatestResumeMetadata,
  loadUserCachedData,
} from '../services/api';

import { normalizeAtsAssessment } from '../utils/resumeAnalysisData';

const DASHBOARD_CACHE_KEY = 'dashboard:ats-v1';

const EMPTY_DASHBOARD = {
  candidateName: '',
  resumeStatus: 'Not Uploaded',
  atsScore: null,
  skillsCount: 0,
  priorityGaps: [],
  missingCount: 0,
  skillGapLoaded: false,
  applicationsCount: 0,
  jobs: [],
  projects: [],
  appliedJobIds: [],
};

const normalizeList = (value) => (
  Array.isArray(value)
    ? value.filter((item) => typeof item === 'string').map((item) => item.trim()).filter(Boolean)
    : []
);

const percentage = (value) => {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const parsed = typeof value === 'string'
    ? Number.parseFloat(value.replace('%', '').trim())
    : value;
  return Number.isFinite(parsed) ? Math.min(100, Math.max(0, parsed)) : null;
};

const scoreFrom = (sources, keys) => {
  for (const source of sources) {
    if (!source || typeof source !== 'object') continue;
    for (const key of keys) {
      const score = percentage(source[key]);
      if (score !== null) return score;
    }
  }
  return null;
};

const getJobScores = (job, match) => {
  const breakdown = match?.score_breakdown || match?.breakdown || {};
  const sources = [match, job, breakdown];
  const explicitSkillScoreSource = sources.find((source) => (
    source && Object.prototype.hasOwnProperty.call(source, 'required_skills_match_score')
  ));
  const skillScore = explicitSkillScoreSource
    ? percentage(explicitSkillScoreSource.required_skills_match_score)
    : scoreFrom(sources, [
    'skill_match_score',
    'skills_score',
    'required_skills_score',
    'required_skills_match',
    'required_skills_match_score',
    'match_percentage',
    'matchScore',
    ]);
  const semanticScore = scoreFrom(sources, [
    'semantic_score',
    'semantic_fit',
    'semantic_role_fit',
    'semantic_role_fit_score',
    'semantic_and_role_fit',
    'role_fit_score',
  ]);
  const experienceScore = scoreFrom(sources, [
    'experience_project_score',
    'experience_score',
    'experience_project_relevance',
    'experience_and_project_relevance',
    'project_relevance_score',
    'experience_relevance',
  ]);
  const suppliedAtsScore = scoreFrom(sources, [
    'ats_score',
    'atsScore',
    'total_ats_fit',
    'total_ats_score',
    'overall_score',
  ]);
  const suppliedBasis = sources.find((source) => (
    typeof source?.score_basis === 'string' && source.score_basis.trim()
  ))?.score_basis;
  const availableScores = [
    [skillScore, 50],
    [semanticScore, 30],
    [experienceScore, 20],
  ].filter(([score]) => score !== null);
  const atsScore = suppliedAtsScore ?? (availableScores.length === 3
    ? Math.round(
        availableScores.reduce((total, [score, weight]) => total + score * weight, 0)
        / availableScores.reduce((total, [, weight]) => total + weight, 0),
      )
    : null);

  return {
    skillScore,
    semanticScore,
    experienceScore,
    atsScore,
    scoreBasis: suppliedBasis || (suppliedAtsScore !== null
      ? 'Weighted score from job match data'
      : availableScores.length === 3
        ? 'Weighted score from all three available evidence dimensions'
        : skillScore !== null
          ? 'ATS score withheld until skills, role keywords, and experience/project evidence are all available'
          : 'ATS score unavailable'),
  };
};

const normalizeDashboardData = (value) => {
  const cached = value && typeof value === 'object' ? value : {};
  const jobs = Array.isArray(cached.jobs)
    ? cached.jobs.filter((job) => job && typeof job === 'object').map((job) => {
        const matchData = {
          ...job,
          match_percentage: job.match_percentage ?? job.matchScore,
          matching_skills: job.matchingSkills ?? job.matching_skills,
          missing_skills: job.missingSkills ?? job.missing_skills,
          partial_skills: job.partialSkills ?? job.partial_skills,
          matching_keywords: job.matchingKeywords ?? job.matching_keywords,
        };
        const scores = getJobScores(job, matchData);
        return {
          ...job,
          ...scores,
          title: job.title || 'Untitled role',
          company: job.company || 'Company not specified',
          location: job.location || 'Not specified',
          experienceRequirement: job.experience_requirement || 'Not specified',
          description: job.description || '',
          sourceUrl: job.sourceUrl || job.source_url || '',
          jobType: job.jobType || job.job_type || '',
          matchScore: scores.atsScore === null ? null : Math.round(scores.atsScore),
          matchingSkills: normalizeList(matchData.matching_skills),
          missingSkills: normalizeList(matchData.missing_skills),
          partialSkills: normalizeList(matchData.partial_skills),
          matchingKeywords: normalizeList(matchData.matching_keywords),
          aiInsight: typeof job.aiInsight === 'string'
            ? job.aiInsight
            : typeof job.ai_insight === 'string' ? job.ai_insight : '',
        };
      })
    : [];

  return {
    ...EMPTY_DASHBOARD,
    ...cached,
    jobs,
    projects: Array.isArray(cached.projects) ? cached.projects : [],
    appliedJobIds: Array.isArray(cached.appliedJobIds) ? cached.appliedJobIds : [],
    priorityGaps: normalizeList(cached.priorityGaps),
  };
};

const normalizeProjectLinks = (resumeAnalysis) => {
  const structured = resumeAnalysis?.ai_analysis?.structured_resume || resumeAnalysis || {};
  const projects = structured.projects || resumeAnalysis?.projects;
  if (!Array.isArray(projects)) return [];

  return projects.flatMap((project) => {
    if (!project || typeof project !== 'object') return [];
    const name = project.name || project.title;
    const rawLinks = Array.isArray(project.links) ? project.links : [];
    const links = rawLinks.flatMap((link) => {
      const url = typeof link === 'string' ? link : link?.url;
      if (typeof url !== 'string') return [];
      try {
        const parsed = new URL(url);
        if (!['http:', 'https:'].includes(parsed.protocol)) return [];
        return [{ url: parsed.href, label: typeof link === 'object' && link.label ? link.label : 'Project link' }];
      } catch {
        return [];
      }
    });
    return name && links.length ? [{ name, links }] : [];
  });
};

export default function Dashboard({ user }) {
  const [initialDashboard] = useState(() =>
    getUserCachedData(user?.id || getCurrentUserId(), 'dashboard'));
  const [data, setData] = useState(() => normalizeDashboardData(initialDashboard?.data));
  const [loading, setLoading] = useState(() => !initialDashboard);
  const [error, setError] = useState(
    () => initialDashboard?.error || ''
  );

  useEffect(() => {
    let active = true;

    const loadDashboard = async () => {
      const userId = user?.id || getCurrentUserId();

      if (!userId) {
        setData({
          ...EMPTY_DASHBOARD,
          candidateName: user?.name || 'Candidate',
        });
        setLoading(false);
        return;
      }

      const cachedDashboard = getUserCachedData(
        userId,
        DASHBOARD_CACHE_KEY
      );

      if (cachedDashboard) {
        setData(normalizeDashboardData(cachedDashboard.data));
        setError(cachedDashboard.error || '');
        setLoading(false);
        return;
      }

      setLoading(true);
      setError('');

      try {
        const result = await loadUserCachedData(
          userId,
          DASHBOARD_CACHE_KEY,
          async () => {
            const [latestResume, jobList, appList] =
              await Promise.all([
                loadLatestResumeMetadata(userId),
                loadCachedJobs(userId),
                loadCachedApplications(userId),
              ]);

          let resumeStatus = 'Not Uploaded';
          let extractedSkills = [];
          let resumeAnalysis = {};
          let atsScore = null;
          if (latestResume) {
            resumeStatus = ['analyzed', 'ai_analyzed'].includes(latestResume.status)
              ? 'Analyzed'
              : 'Uploaded';
            try {
              const latestAnalysis = await loadLatestResumeAnalysis(userId);
              const parsed = latestAnalysis.analysis || {};
              atsScore = normalizeAtsAssessment(
                parsed,
                parsed.ai_analysis || null,
              ).atsScore;
              resumeAnalysis = parsed;
              extractedSkills = normalizeList(
                parsed.skills || parsed.ai_analysis?.structured_resume?.skills,
              );
            } catch (analysisError) {
              console.warn('Resume analysis is not available for dashboard stats yet.', analysisError);
            }
          }
          const skillsCount = extractedSkills.length;
          const projects = normalizeProjectLinks(resumeAnalysis);

          let rankedJobs = [];
          let missingCount = 0;
          let priorityGaps = [];
          let skillGapLoaded = false;
          let matchError = '';
          const appliedJobIds = appList
            .map((application) => Number(application.job_id))
            .filter(Number.isFinite);

          if (jobList.length > 0) {
            let matches = [];
            try {
              matches = await loadCachedJobMatches(userId);
            } catch (matchRequestError) {
              console.error('Failed to load batch job matches:', matchRequestError);
              matchError = matchRequestError.response?.data?.detail || 'Match scores are unavailable.';
            }

            const matchesByJobId = new Map(
              matches.map((match) => [Number(match.job_id), match]),
            );
            const matchedJobs = jobList.map((job) => {
              const match = matchesByJobId.get(Number(job.id));
              const scores = getJobScores(job, match);
              return {
                id: job.id,
                title: job.title || 'Untitled role',
                company: job.company || 'Company not specified',
                location: job.location || 'Not specified',
                description: job.description || '',
                sourceUrl: job.source_url || '',
                jobType: job.job_type || '',
                matchScore: scores.atsScore === null ? null : Math.round(scores.atsScore),
                ...scores,
                matchingSkills: normalizeList(match?.matching_skills),
                missingSkills: normalizeList(match?.missing_skills),
                partialSkills: normalizeList(match?.partial_skills || match?.partially_matching_skills),
                matchingKeywords: normalizeList(match?.matching_keywords)
                  .concat(normalizeList(match?.matching_skills))
                  .filter((keyword, index, list) => list.indexOf(keyword) === index),
                aiInsight: typeof match?.ai_insight === 'string'
                  ? match.ai_insight
                  : typeof match?.insight === 'string' ? match.insight : '',
              };
            });

            matchedJobs.sort(
              (a, b) => (b.atsScore ?? b.skillScore ?? -1) - (a.atsScore ?? a.skillScore ?? -1),
            );
            rankedJobs = matchedJobs.slice(0, 5);

            if (latestResume && rankedJobs[0]?.id) {
              try {
                const gap = await loadCachedSkillGap(userId, rankedJobs[0].id);
                missingCount = Number.isFinite(gap?.skill_gap_count) ? gap.skill_gap_count : 0;
                priorityGaps = normalizeList(gap?.missing_skills).slice(0, 3);
                skillGapLoaded = true;
              } catch (gapError) {
                console.warn('Skill gap data is not available for the top job yet.', gapError);
              }
            }
          }

          return {
            data: {
              candidateName: user?.name || 'Candidate',
              resumeStatus,
              atsScore,
              skillsCount,
              priorityGaps,
              missingCount,
              skillGapLoaded,
              applicationsCount: appList.length,
              jobs: rankedJobs,
              projects,
              appliedJobIds,
            },
            error: matchError,
          };
        });
        if (active) {
          setData(result.data);
          setError(result.error);
        }
      } catch (err) {
        console.error(
          'Failed to load live dashboard data:',
          err
        );

        if (active) {
          setError(
            err.response?.data?.detail ||
            'Could not load live dashboard data.'
          );

          setData({
            ...EMPTY_DASHBOARD,
            candidateName: user?.name || 'Candidate',
          });
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    void loadDashboard();

    return () => {
      active = false;
    };
  }, [user?.id, user?.name]);

  const [applyingJobId, setApplyingJobId] = useState(null);
  const [applyFeedback, setApplyFeedback] = useState('');
  const [showJobDescription, setShowJobDescription] = useState(false);
  const [localAppliedJobIds, setLocalAppliedJobIds] = useState([]);
  const topJob = data.jobs[0] || null;
  const scoreRows = [
    { label: 'Required Skills Match', score: topJob?.skillScore ?? null, weight: '50%' },
    { label: 'Role Keyword Overlap', score: topJob?.semanticScore ?? null, weight: '30%' },
    { label: 'Experience & Project Relevance', score: topJob?.experienceScore ?? null, weight: '20%' },
  ];
  const activeJobApplied = topJob
    && (data.appliedJobIds || []).concat(localAppliedJobIds).includes(Number(topJob.id));

  const handleQuickApply = async () => {
    if (!topJob || !user?.id || activeJobApplied) return;
    setApplyingJobId(topJob.id);
    setApplyFeedback('');
    try {
      await careerApi.saveApplication(user.id, Number(topJob.id), 'Quick applied from Dashboard');
      setLocalAppliedJobIds((currentIds) => [...currentIds, Number(topJob.id)]);
      setData((currentData) => ({
        ...currentData,
        applicationsCount: currentData.applicationsCount + 1,
      }));
      setApplyFeedback('Added to your Applications as a saved job.');
    } catch (applyError) {
      setApplyFeedback(
        applyError.response?.data?.detail || 'Could not save this job. Please try again.',
      );
    } finally {
      setApplyingJobId(null);
    }
  };

  const atsScore = data.atsScore;

  const stats = [
    {
      title: 'Resume Status',
      value: data.resumeStatus,
      sub:
        data.skillsCount > 0
          ? `${data.skillsCount} skills extracted`
          : 'Upload resume to extract',
      color: '#67e8f9',
      icon: FileCheck2,
      to:
        data.resumeStatus === 'Not Uploaded'
          ? '/resume'
          : '/analysis',
    },
    {
      title: 'Resume ATS Score',
      value: atsScore === null ? '—' : `${Math.round(atsScore)}%`,
      sub: atsScore === null ? 'Analyze a resume to calculate' : 'Resume analysis score',
      color: '#67e8b7',
      icon: Sparkles,
      to: '/analysis',
    },

    {
      title: 'Job Matches',
      value: `${data.jobs.length} Roles`,
      sub: data.jobs.length === 0
        ? 'No matches yet'
        : topJob?.atsScore !== null && topJob?.atsScore !== undefined
          ? `Top ATS fit: ${Math.round(topJob.atsScore)}%`
          : topJob?.skillScore !== null && topJob?.skillScore !== undefined
            ? `Top skill match: ${Math.round(topJob.skillScore)}%`
            : 'Match scores unavailable',
      color: '#a5b4fc',
      icon: Briefcase,
      to: '/jobs',
    },

    {
      title: 'Skill Gaps',
      value: `${data.missingCount} Missing`,
      sub:
        data.priorityGaps.length > 0
          ? data.priorityGaps.join(', ')
          : data.skillGapLoaded
            ? 'No gaps detected'
            : 'No skill gap data yet',
      color: '#f9a8d4',
      icon: Target,
      to: '/learning',
    },

    {
      title: 'Applications',
      value: `${data.applicationsCount} Tracked`,
      sub: 'Active status tracker',
      color: '#6ee7b7',
      icon: ClipboardList,
      to: '/applications',
    },
  ];

  return (
    <div style={{ maxWidth: '1080px' }}>

      {/* Dashboard Welcome */}
      <div style={{ marginBottom: '26px' }}>
        <h1
          style={{
            fontSize: '26px',
            fontWeight: '700',
            color: '#f8fafc',
            marginBottom: '6px',
          }}
        >
          Welcome back, {user?.name || data.candidateName}
        </h1>

        <p style={{ color: '#b0bdcf', fontSize: '14px' }}>
          {loading
            ? 'Syncing live telemetry from Supabase...'
            : 'AI-powered resume intelligence, skill gap telemetry, and ranked job matches.'}
        </p>
      </div>

      {/* Error Message */}
      {error && (
        <div
          style={{
            marginBottom: '18px',
            padding: '12px 14px',
            background: 'rgba(239, 68, 68, 0.14)',
            border: '1px solid rgba(239, 68, 68, 0.35)',
            borderRadius: '10px',
            color: '#fca5a5',
            fontSize: '13px',
          }}
        >
          {error}
        </div>
      )}

      {/* Dashboard KPI Cards */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
          gap: '16px',
          marginBottom: '24px',
        }}
      >
        {stats.map(
          ({ title, value, sub, color, icon: Icon, to }) => (
            <Link
              key={title}
              to={to}
              className="ai-card"
              style={{
                textDecoration: 'none',
                padding: '20px',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <span
                  style={{
                    fontSize: '13px',
                    fontWeight: '600',
                    color: '#b0bdcf',
                  }}
                >
                  {title}
                </span>

                <Icon size={18} color={color} />
              </div>

              <div
                style={{
                  fontSize: '24px',
                  fontWeight: '700',
                  color,
                }}
              >
                {value}
              </div>

              <div
                style={{
                  fontSize: '12px',
                  color: '#cbd5e1',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                <span>{sub}</span>
                <ArrowRight size={13} color={color} />
              </div>
            </Link>
          )
        )}
      </div>

      <section className="dashboard-job-section" aria-label="Job match details">
        <article className="ai-card dashboard-active-job">
          <div className="dashboard-section-heading">
            <div>
              <span className="dashboard-eyebrow"><Sparkles size={14} /> Active Job</span>
              {topJob ? (
                <>
                  <h2>{topJob.title}</h2>
                  <p>{topJob.company} · {topJob.location}{topJob.jobType ? ` · ${topJob.jobType}` : ''}</p>
                  <p>Experience required: {topJob.experienceRequirement || 'Not specified'}</p>
                </>
              ) : (
                <h2>Job match details</h2>
              )}
            </div>
            {topJob && (
              <span className="dashboard-ats-badge" title={topJob.scoreBasis}>
                {topJob.atsScore === null ? 'ATS —' : `ATS ${Math.round(topJob.atsScore)}%`}
              </span>
            )}
          </div>

          {topJob ? (
            <>
              <div className="dashboard-active-summary">
                <div
                  className="dashboard-ats-ring"
                  role="progressbar"
                  aria-label="Estimated ATS fit"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={topJob.atsScore ?? undefined}
                  style={{
                    '--dashboard-ats-progress': `${topJob.atsScore ?? 0}%`,
                  }}
                >
                  <div className="dashboard-ats-ring-center">
                    <strong>{topJob.atsScore === null ? '—' : `${Math.round(topJob.atsScore)}%`}</strong>
                    <span>ATS FIT</span>
                  </div>
                </div>

                <div className="dashboard-score-breakdown">
                  <h3>ATS Score Breakdown</h3>
                  {scoreRows.map((row) => (
                    <div className="dashboard-score-row" key={row.label}>
                      <div className="dashboard-score-label">
                        <span>{row.label} <small>{row.weight} weight</small></span>
                        <strong>{row.score === null ? '—' : `${Math.round(row.score)}%`}</strong>
                      </div>
                      <div className="dashboard-progress-track">
                        <div style={{ width: `${row.score ?? 0}%` }} />
                      </div>
                    </div>
                  ))}
                  <p className="dashboard-score-note">{topJob.scoreBasis}</p>
                </div>
              </div>

              <div className="dashboard-match-columns">
                <section className="dashboard-match-block">
                  <h3><CheckCircle2 size={14} /> Matched Skills</h3>
                  <div className="dashboard-skill-pills">
                    {topJob.matchingSkills.length
                      ? topJob.matchingSkills.map((skill) => (
                          <span className="matched" key={skill}>{skill}</span>
                        ))
                      : <p>No matched skills returned by the API.</p>}
                  </div>
                </section>
                <section className="dashboard-match-block">
                  <h3><X size={14} /> Missing / Partial</h3>
                  <div className="dashboard-skill-pills">
                    {topJob.partialSkills.map((skill) => (
                      <span className="partial" key={`partial-${skill}`}>{skill} · Partial</span>
                    ))}
                    {topJob.missingSkills.map((skill) => (
                      <span className="missing" key={`missing-${skill}`}>{skill}</span>
                    ))}
                    {!topJob.partialSkills.length && !topJob.missingSkills.length && (
                      <p>No missing skills reported.</p>
                    )}
                  </div>
                </section>
              </div>

              <div className="dashboard-insight">
                <h3><Sparkles size={14} /> Evidence-based Insight</h3>
                <p>
                  {topJob.aiInsight
                    || `Skill-based insight: ${topJob.matchingSkills.length} required skills matched and ${topJob.missingSkills.length} missing. Detailed semantic and experience scoring is unavailable.`}
                </p>
                <div className="dashboard-keywords">
                  <strong>Matching keywords</strong>
                  <div className="dashboard-skill-pills">
                    {topJob.matchingKeywords.length
                      ? topJob.matchingKeywords.map((keyword) => (
                          <span className="keyword" key={keyword}>{keyword}</span>
                        ))
                      : <span className="dashboard-muted">No matching keywords available.</span>}
                  </div>
                </div>
              </div>

              <div className="dashboard-projects">
                <h3><BadgeCheck size={14} /> Verified Projects</h3>
                {data.projects.length ? (
                  <ul>
                    {data.projects.slice(0, 3).map((project) => (
                      <li key={project.name}>
                        <span>{project.name}</span>
                        <div>
                          {project.links.map((link) => (
                            <a href={link.url} key={link.url} target="_blank" rel="noopener noreferrer">
                              {link.label} <ExternalLink size={11} />
                            </a>
                          ))}
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>No linked projects were found in the analyzed resume.</p>
                )}
                <small>Project links are extracted from your resume and are not independently verified.</small>
              </div>

              {showJobDescription && (
                <div className="dashboard-job-description">
                  <h3><FileText size={14} /> Job Description</h3>
                  <p>{topJob.description || 'No job description was provided.'}</p>
                  {topJob.sourceUrl && (
                    <a href={topJob.sourceUrl} target="_blank" rel="noopener noreferrer">
                      Open original listing <ArrowUpRight size={12} />
                    </a>
                  )}
                </div>
              )}

              <footer className="dashboard-ats-footer">
                <div>
                  <strong>Total ATS Fit: {topJob.atsScore === null ? '—' : `${Math.round(topJob.atsScore)}%`}</strong>
                  <span>{topJob.scoreBasis}</span>
                </div>
                <div className="dashboard-job-actions">
                  <button
                    type="button"
                    className="dashboard-apply-button"
                    onClick={handleQuickApply}
                    disabled={Boolean(activeJobApplied) || applyingJobId === topJob.id}
                  >
                    {applyingJobId === topJob.id
                      ? 'Saving...'
                      : activeJobApplied ? 'Already in Applications' : 'Quick Apply via CareerPath'}
                  </button>
                  <button
                    type="button"
                    className="dashboard-secondary-button"
                    onClick={() => setShowJobDescription((visible) => !visible)}
                    aria-expanded={showJobDescription}
                  >
                    <FileText size={13} /> {showJobDescription ? 'Hide Job Description' : 'View Job Description'}
                  </button>
                  <Link to="/improve" className="dashboard-optimize-button">
                    <Sparkles size={13} /> Optimize Resume for 100%
                  </Link>
                </div>
                {applyFeedback && <p className="dashboard-apply-feedback" role="status">{applyFeedback}</p>}
              </footer>
            </>
          ) : (
            <div className="dashboard-empty-job">
              <p>No active job match is available yet.</p>
              <Link to="/jobs">Explore job opportunities <ArrowRight size={13} /></Link>
            </div>
          )}
        </article>

        <article className="ai-card dashboard-opportunities">
          <div className="dashboard-opportunities-heading">
            <div>
              <h2>Best-Matched Job Opportunities</h2>
              <p>ATS scores use multiple available evidence dimensions; skill-only matches are not labeled ATS.</p>
            </div>
            <Link to="/jobs">View all <ArrowRight size={13} /></Link>
          </div>

          {data.jobs.length ? (
            <div className="dashboard-opportunity-list">
              {data.jobs.map((job) => (
                <article className="dashboard-opportunity" key={job.id}>
                  <div className="dashboard-opportunity-top">
                    <div>
                      <h3>{job.title}</h3>
                      <p>{job.company} · {job.location}</p>
                    </div>
                    <span title={job.scoreBasis}>
                      {job.atsScore === null
                        ? job.skillScore === null ? 'ATS —' : `${Math.round(job.skillScore)}% skill`
                        : `${Math.round(job.atsScore)}% ATS`}
                    </span>
                  </div>
                  <div className="dashboard-opportunity-breakdown">
                    <span>Skills <strong>{job.skillScore === null ? '—' : `${Math.round(job.skillScore)}%`}</strong></span>
                    <span>Semantic <strong>{job.semanticScore === null ? '—' : `${Math.round(job.semanticScore)}%`}</strong></span>
                    <span>Experience <strong>{job.experienceScore === null ? '—' : `${Math.round(job.experienceScore)}%`}</strong></span>
                  </div>
                  <p className="dashboard-opportunity-skills">
                    {job.matchingSkills.length
                      ? `Matched: ${job.matchingSkills.slice(0, 4).join(', ')}`
                      : 'Skill match details unavailable.'}
                  </p>
                </article>
              ))}
            </div>
          ) : (
            <div className="dashboard-empty-job">
              <p>No jobs available yet. Check Job Discovery for live listings.</p>
            </div>
          )}
        </article>
      </section>
    </div>
  );
}
