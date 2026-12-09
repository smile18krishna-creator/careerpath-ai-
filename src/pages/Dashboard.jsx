import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { FileCheck2, Briefcase, Target, ClipboardList, ArrowRight, Sparkles } from 'lucide-react';
import {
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

const EMPTY_DASHBOARD = {
  candidateName: '',
  resumeStatus: 'Not Uploaded',
  skillsCount: 0,
  priorityGaps: [],
  missingCount: 0,
  skillGapLoaded: false,
  applicationsCount: 0,
  jobs: [],
  skillBars: [],
};

export default function Dashboard({ user }) {
  const [initialDashboard] = useState(() =>
    getUserCachedData(user?.id || getCurrentUserId(), 'dashboard'));
  const [data, setData] = useState(() => initialDashboard?.data || EMPTY_DASHBOARD);
  const [loading, setLoading] = useState(() => !initialDashboard);
  const [error, setError] = useState(() => initialDashboard?.error || '');

  useEffect(() => {
    let active = true;
    const loadDashboard = async () => {
      const userId = user?.id || getCurrentUserId();
      if (!userId) {
        setData({ ...EMPTY_DASHBOARD, candidateName: user?.name || 'Candidate' });
        setLoading(false);
        return;
      }

      const cachedDashboard = getUserCachedData(userId, 'dashboard');
      if (cachedDashboard) {
        setData(cachedDashboard.data);
        setError(cachedDashboard.error);
        setLoading(false);
        return;
      }

      setLoading(true);
      setError('');
      try {
        const result = await loadUserCachedData(userId, 'dashboard', async () => {
          const [latestResume, jobList, appList] = await Promise.all([
            loadLatestResumeMetadata(userId),
            loadCachedJobs(userId),
            loadCachedApplications(userId),
          ]);

          let resumeStatus = 'Not Uploaded';
          let extractedSkills = [];
          if (latestResume) {
            resumeStatus = ['analyzed', 'ai_analyzed'].includes(latestResume.status)
              ? 'Analyzed'
              : 'Uploaded';
            try {
              const latestAnalysis = await loadLatestResumeAnalysis(userId);
              const parsed = latestAnalysis.analysis || {};
              extractedSkills = parsed.skills || parsed.ai_analysis?.structured_resume?.skills || [];
            } catch (analysisError) {
              console.warn('Resume analysis is not available for dashboard stats yet.', analysisError);
            }
          }
          const skillsCount = extractedSkills.length;

          let rankedJobs = [];
          let missingCount = 0;
          let priorityGaps = [];
          let skillGapLoaded = false;
          let matchError = '';

          if (jobList.length > 0) {
            let matches = [];
            try {
              matches = await loadCachedJobMatches(userId);
            } catch (matchRequestError) {
              console.error('Failed to load batch job matches:', matchRequestError);
              matchError = matchRequestError.response?.data?.detail || 'Match scores are unavailable.';
            }

            const matchesByJobId = new Map(matches.map((match) => [match.job_id, match]));
            const matchedJobs = jobList.map((job) => {
              const match = matchesByJobId.get(job.id);
              return {
                id: job.id,
                title: job.title,
                company: job.company,
                location: job.location || 'Not specified',
                matchScore: Number.isFinite(match?.match_percentage)
                  ? Math.round(match.match_percentage)
                  : null,
              };
            });

            matchedJobs.sort((a, b) => (b.matchScore ?? -1) - (a.matchScore ?? -1));
            rankedJobs = matchedJobs.slice(0, 3);

            if (latestResume && rankedJobs[0]?.matchScore !== null) {
              try {
                const gap = await loadCachedSkillGap(userId, rankedJobs[0].id);
                missingCount = gap.skill_gap_count ?? 0;
                priorityGaps = (gap.missing_skills || []).slice(0, 3);
                skillGapLoaded = true;
              } catch {
                missingCount = 0;
                priorityGaps = [];
              }
            }
          }

          const skillBars = [];
          if (extractedSkills.length > 0) {
            skillBars.push({ name: 'Core Extracted Skills', pct: Math.min(100, skillsCount * 12) });
          }
          const topJob = rankedJobs.find((job) => job.matchScore !== null);
          if (topJob) skillBars.push({ name: 'Top Role Match Readiness', pct: topJob.matchScore });
          if (skillGapLoaded) {
            skillBars.push({ name: 'Skill Gap Coverage', pct: Math.max(0, 100 - missingCount * 15) });
          }

          return {
            data: {
              candidateName: user?.name || 'Candidate',
              resumeStatus,
              skillsCount,
              priorityGaps,
              missingCount,
              skillGapLoaded,
              applicationsCount: appList.length,
              jobs: rankedJobs,
              skillBars,
            },
            error: matchError,
          };
        });
        if (active) {
          setData(result.data);
          setError(result.error);
        }
      } catch (err) {
        console.error('Failed to load live dashboard data:', err);
        if (active) {
          setError(err.response?.data?.detail || 'Could not load live dashboard data.');
          setData({
            ...EMPTY_DASHBOARD,
            candidateName: user?.name || 'Candidate',
          });
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    void loadDashboard();
    return () => {
      active = false;
    };
  }, [user?.id, user?.name]);

  const topJob = data.jobs.find((job) => job.matchScore !== null);
  const topMatch = topJob?.matchScore ?? 0;

  const stats = [
    {
      title: 'Resume Status',
      value: data.resumeStatus,
      sub: data.skillsCount > 0 ? `${data.skillsCount} skills extracted` : 'Upload resume to extract',
      color: '#67e8f9',
      icon: FileCheck2,
      to: data.resumeStatus === 'Not Uploaded' ? '/resume' : '/analysis',
    },
    {
      title: 'Job Matches',
      value: `${data.jobs.length} Roles`,
      sub: data.jobs.length === 0
        ? 'No matches yet'
        : topJob ? `Top match: ${topMatch}%` : 'Match scores unavailable',
      color: '#a5b4fc',
      icon: Briefcase,
      to: '/jobs',
    },
    {
      title: 'Skill Gaps',
      value: `${data.missingCount} Missing`,
      sub: data.priorityGaps.length > 0
        ? data.priorityGaps.join(', ')
        : data.skillGapLoaded ? 'No gaps detected' : 'No skill gap data yet',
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
      <div style={{ marginBottom: '26px' }}>
        <h1 style={{ fontSize: '26px', fontWeight: '700', color: '#f8fafc', marginBottom: '6px' }}>
          Welcome back, {user?.name || data.candidateName}
        </h1>
        <p style={{ color: '#b0bdcf', fontSize: '14px' }}>
          {loading
            ? 'Syncing live telemetry from Supabase...'
            : 'AI-powered resume intelligence, skill gap telemetry, and ranked job matches.'}
        </p>
      </div>

      {error && (
        <div style={{ marginBottom: '18px', padding: '12px 14px', background: 'rgba(239, 68, 68, 0.14)', border: '1px solid rgba(239, 68, 68, 0.35)', borderRadius: '10px', color: '#fca5a5', fontSize: '13px' }}>
          {error}
        </div>
      )}

      {/* Top 4 KPI Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px', marginBottom: '24px' }}>
        {stats.map(({ title, value, sub, color, icon: Icon, to }) => (
          <Link key={title} to={to} className="ai-card" style={{ textDecoration: 'none', padding: '20px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '13px', fontWeight: '600', color: '#b0bdcf' }}>{title}</span>
              <Icon size={18} color={color} />
            </div>
            <div style={{ fontSize: '24px', fontWeight: '700', color }}>{value}</div>
            <div style={{ fontSize: '12px', color: '#cbd5e1', display: 'flex', alignItems: 'center', gap: '4px' }}>
              <span>{sub}</span>
              <ArrowRight size={13} color={color} />
            </div>
          </Link>
        ))}
      </div>

      {/* Middle Visual Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '18px' }}>
        {/* Radial Resume Match Ring */}
        <div className="ai-card" style={{ padding: '24px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ width: '100%', fontSize: '15px', fontWeight: '700', color: '#f8fafc', marginBottom: '18px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Sparkles size={16} color="#67e8f9" /> Resume Skill Match
          </div>
          <div
            style={{
              width: '156px',
              height: '156px',
              borderRadius: '50%',
              background:
                topMatch > 0
                  ? `conic-gradient(#67e8f9 0% ${topMatch * 0.55}%, #6366f1 ${topMatch * 0.55}% ${topMatch}%, rgba(30,41,59,0.8) ${topMatch}% 100%)`
                  : 'rgba(30, 41, 59, 0.8)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: topMatch > 0 ? '0 0 28px rgba(34, 211, 238, 0.25)' : 'none',
            }}
          >
            <div style={{ width: '124px', height: '124px', borderRadius: '50%', background: '#0b1120', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
              <span style={{ fontSize: '30px', fontWeight: '800', color: '#f8fafc' }}>
                {data.jobs.length > 0 && !topJob ? '—' : `${topMatch}%`}
              </span>
              <span style={{ fontSize: '11px', color: '#67e8f9', fontWeight: '600' }}>TOP MATCH</span>
            </div>
          </div>
        </div>

        {/* Glowing Skill Gap Progress Bars */}
        <div className="ai-card" style={{ padding: '24px' }}>
          <div style={{ fontSize: '15px', fontWeight: '700', color: '#f8fafc', marginBottom: '16px' }}>
            Skill Readiness Breakdown
          </div>
          {data.skillBars.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {data.skillBars.map((bar) => (
                <div key={bar.name}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', marginBottom: '6px' }}>
                    <span style={{ color: '#cbd5e1' }}>{bar.name}</span>
                    <span style={{ color: '#67e8f9', fontWeight: '700' }}>{bar.pct}%</span>
                  </div>
                  <div style={{ width: '100%', height: '8px', background: 'rgba(30, 41, 59, 0.9)', borderRadius: '999px', overflow: 'hidden' }}>
                    <div
                      style={{
                        width: `${bar.pct}%`,
                        height: '100%',
                        background: 'linear-gradient(90deg, #6366f1, #67e8f9)',
                        borderRadius: '999px',
                        boxShadow: '0 0 10px rgba(34, 211, 238, 0.45)',
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div style={{ color: '#94a3b8', fontSize: '13px', padding: '24px 0' }}>
              No skill telemetry yet. Upload your resume to analyze readiness.
            </div>
          )}
        </div>

        {/* Top Ranked Job Matches */}
        <div className="ai-card" style={{ padding: '24px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
            <span style={{ fontSize: '15px', fontWeight: '700', color: '#f8fafc' }}>Top Job Matches</span>
            <Link to="/jobs" style={{ fontSize: '12px', color: '#67e8f9', textDecoration: 'none', fontWeight: '600' }}>View all →</Link>
          </div>
          {data.jobs.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {data.jobs.map((job) => (
                <div key={job.id} style={{ background: 'rgba(15, 23, 42, 0.9)', border: '1px solid rgba(99, 102, 241, 0.22)', borderRadius: '12px', padding: '14px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                    <span style={{ fontWeight: '700', fontSize: '14px', color: '#f8fafc' }}>{job.title}</span>
                    <span style={{ background: 'rgba(34, 211, 238, 0.15)', color: '#67e8f9', padding: '3px 9px', borderRadius: '999px', fontSize: '12px', fontWeight: '700' }}>
                      {job.matchScore === null ? 'Unavailable' : `${job.matchScore}%`}
                    </span>
                  </div>
                  <div style={{ fontSize: '12px', color: '#b0bdcf' }}>{job.company} · {job.location}</div>
                </div>
              ))}
            </div>
          ) : (
            <div style={{ color: '#94a3b8', fontSize: '13px', padding: '24px 0' }}>
              No jobs available yet. Check Job Discovery for live listings.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}