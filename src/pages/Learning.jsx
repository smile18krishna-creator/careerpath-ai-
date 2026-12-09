import { useState, useEffect } from 'react';
import { CheckCircle2, AlertCircle, BookOpen, ExternalLink } from 'lucide-react';
import {
  getCurrentUserId,
  getUserCachedData,
  loadCachedJobs,
  loadCachedLearningRecommendations,
  loadCachedSkillGap,
  setUserCachedData,
} from '../services/api';

const learningCacheKey = (jobId) => `learning:${jobId}`;

const mapLearningData = (gapData, learnData) => ({
  presentSkills: gapData.current_skills || [],
  missingSkills: gapData.missing_skills || [],
  completionPct: gapData.completion_percentage ?? null,
  plan: (learnData.recommendations || []).map((rec) => ({
    skill: rec.skill,
    priority: rec.level || '',
    resource: rec.topic || '',
    steps: [rec.next_step].filter(Boolean),
    links: Array.isArray(rec.resources) ? rec.resources : [],
  })),
});

const EMPTY_LEARNING = {
  presentSkills: [],
  missingSkills: [],
  completionPct: null,
  plan: [],
};

export default function Learning() {
  const userId = getCurrentUserId();
  const [initialJobs] = useState(() => getUserCachedData(userId, 'jobs') || []);
  const [jobs, setJobs] = useState(initialJobs);
  const [selectedJobId, setSelectedJobId] = useState(() =>
    initialJobs.length ? String(initialJobs[0].id) : '');
  const [initialLearning] = useState(() =>
    selectedJobId ? getUserCachedData(userId, learningCacheKey(selectedJobId)) : undefined);
  const [loadedLearning, setLoadedLearning] = useState(() => ({
    jobId: selectedJobId,
    data: initialLearning,
    loaded: Boolean(initialLearning),
  }));
  const [loadingRequest, setLoadingRequest] = useState(false);
  const [error, setError] = useState('');
  const cachedLearning = selectedJobId
    ? getUserCachedData(userId, learningCacheKey(selectedJobId))
    : undefined;
  const currentLearning = cachedLearning
    || (loadedLearning.jobId === selectedJobId && loadedLearning.loaded
      ? loadedLearning.data
      : EMPTY_LEARNING);
  const { presentSkills, missingSkills, completionPct, plan } = currentLearning || EMPTY_LEARNING;
  const loading = loadingRequest && !cachedLearning
    && !(loadedLearning.jobId === selectedJobId && loadedLearning.loaded);

  // 1. Fetch available jobs for target role selection
  useEffect(() => {
    let active = true;
    const loadJobs = async () => {
      try {
        const jobList = await loadCachedJobs(userId);
        if (!active) return;
        setJobs(jobList);
        setSelectedJobId((current) => current || (jobList.length ? String(jobList[0].id) : ''));
      } catch (err) {
        if (active) setError(err.response?.data?.detail || 'Failed to load target jobs.');
      }
    };
    void loadJobs();
    return () => {
      active = false;
    };
  }, [userId]);

  // 2. Fetch real skill gaps & learning plan whenever target job changes
  useEffect(() => {
    if (!selectedJobId) return;

    const cachedData = getUserCachedData(userId, learningCacheKey(selectedJobId));
    if (cachedData) return;

    let active = true;
    const loadGapAndLearning = async () => {
      setLoadingRequest(true);
      setError('');
      try {
        if (!userId) throw new Error('Sign in to view skill gaps and learning recommendations.');
        const [gapRes, learnRes] = await Promise.all([
          loadCachedSkillGap(userId, selectedJobId),
          loadCachedLearningRecommendations(userId, selectedJobId),
        ]);

        const result = mapLearningData(gapRes, learnRes);
        setUserCachedData(userId, learningCacheKey(selectedJobId), result);
        if (!active) return;
        setLoadedLearning({ jobId: selectedJobId, data: result, loaded: true });
      } catch (err) {
        if (!active) return;
        setLoadedLearning({ jobId: selectedJobId, data: EMPTY_LEARNING, loaded: true });
        setError(err.response?.data?.detail || err.message || 'Failed to load skill gaps and learning recommendations.');
      } finally {
        if (active) setLoadingRequest(false);
      }
    };

    void loadGapAndLearning();
    return () => {
      active = false;
    };
  }, [selectedJobId, userId]);

  return (
    <div style={{ maxWidth: '940px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: '16px', marginBottom: '22px' }}>
        <div>
          <h1 style={{ fontSize: '24px', fontWeight: '700', color: '#f8fafc', marginBottom: '6px' }}>
            Skill Gaps & Learning Plan
          </h1>
          <p style={{ color: '#b0bdcf', fontSize: '14px' }}>
            {loading
              ? 'Analyzing skill gaps for selected target job...'
              : 'Compare your current skills against target job requirements and follow practical learning steps.'}
          </p>
        </div>

        {jobs.length > 0 && (
          <div style={{ minWidth: '250px' }}>
            <label style={{ display: 'block', fontSize: '12px', color: '#b0bdcf', marginBottom: '6px' }}>
              Target Job Role {completionPct !== null && `(${completionPct}% Ready)`}
            </label>
            <select
              value={selectedJobId}
              onChange={(e) => {
                setError('');
                setSelectedJobId(e.target.value);
              }}
              className="ai-input"
            >
              {jobs.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.title} — {j.company}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {error && (
        <div style={{ marginBottom: '18px', padding: '12px 14px', background: 'rgba(239, 68, 68, 0.14)', border: '1px solid rgba(239, 68, 68, 0.35)', borderRadius: '10px', color: '#fca5a5', fontSize: '13px' }}>
          {error}
        </div>
      )}

      {jobs.length === 0 && !error && (
        <div className="ai-card" style={{ padding: '20px', marginBottom: '20px', color: '#b0bdcf', fontSize: '14px' }}>
          No target jobs are available yet. Skill gap analysis will appear when jobs are added.
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '16px', marginBottom: '26px' }}>
        <div className="ai-card" style={{ padding: '20px' }}>
          <h3 style={{ fontSize: '15px', fontWeight: '700', color: '#6ee7b7', marginBottom: '12px', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <CheckCircle2 size={17} /> Skills Already Present
          </h3>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            {presentSkills.length > 0 ? (
              presentSkills.map((s) => (
                <span key={s} style={{ background: 'rgba(16, 185, 129, 0.15)', border: '1px solid rgba(52, 211, 153, 0.35)', color: '#6ee7b7', padding: '5px 12px', borderRadius: '999px', fontSize: '13px', fontWeight: '600' }}>
                  {s}
                </span>
              ))
            ) : (
              <span style={{ color: '#94a3b8', fontSize: '13px' }}>No current skills available.</span>
            )}
          </div>
        </div>

        <div className="ai-card" style={{ padding: '20px' }}>
          <h3 style={{ fontSize: '15px', fontWeight: '700', color: '#f9a8d4', marginBottom: '12px', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <AlertCircle size={17} /> Missing & Priority Skills
          </h3>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            {missingSkills.length > 0 ? (
              missingSkills.map((s) => (
                <span
                  key={s}
                  style={{
                    background: 'rgba(244, 114, 182, 0.16)',
                    color: '#f9a8d4',
                    border: '1px solid rgba(244, 114, 182, 0.45)',
                    padding: '5px 12px',
                    borderRadius: '999px',
                    fontSize: '13px',
                    fontWeight: '600',
                  }}
                >
                  {s}
                </span>
              ))
            ) : (
              <span style={{ color: '#94a3b8', fontSize: '13px' }}>
                {completionPct === null ? 'No skill gap data available.' : 'No missing skills reported.'}
              </span>
            )}
          </div>
        </div>
      </div>

      <h2 style={{ fontSize: '18px', fontWeight: '700', color: '#f8fafc', marginBottom: '14px' }}>
        Recommended Learning Steps
      </h2>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        {plan.length === 0 ? (
          <div className="ai-card" style={{ padding: '20px', color: '#b0bdcf', fontSize: '14px' }}>
            No learning recommendations are available for this role.
          </div>
        ) : (
          plan.map((item) => (
            <div key={item.skill} className="ai-card" style={{ padding: '20px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                <span style={{ fontSize: '16px', fontWeight: '700', color: '#f8fafc', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <BookOpen size={17} color="#67e8f9" /> {item.skill}
                </span>
                {item.priority && (
                  <span style={{ background: 'rgba(99, 102, 241, 0.22)', border: '1px solid rgba(99, 102, 241, 0.45)', color: '#a5b4fc', padding: '4px 11px', borderRadius: '999px', fontSize: '12px', fontWeight: '700' }}>
                    {item.priority}
                  </span>
                )}
              </div>
              {item.resource && (
                <div style={{ fontSize: '13px', color: '#b0bdcf', marginBottom: '10px' }}>
                  Topic: <strong style={{ color: '#67e8f9' }}>{item.resource}</strong>
                </div>
              )}
              <ol style={{ paddingLeft: '20px', fontSize: '14px', color: '#cbd5e1', lineHeight: 1.6 }}>
                {item.steps.map((step, i) => (
                  <li key={i} style={{ marginBottom: '4px' }}>{step}</li>
                ))}
              </ol>

              {item.links && item.links.length > 0 && (
                <div style={{ marginTop: '10px', display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                  {item.links.map((res, idx) => {
                    const url = typeof res === 'string' ? res : res.url || res.link;
                    const label = typeof res === 'string' ? `Resource ${idx + 1}` : res.title || res.name || `Resource ${idx + 1}`;
                    return url ? (
                      <a
                        key={idx}
                        href={url}
                        target="_blank"
                        rel="noreferrer"
                        className="ai-btn-secondary"
                        style={{ textDecoration: 'none', fontSize: '12px', padding: '5px 10px' }}
                      >
                        {label} <ExternalLink size={12} />
                      </a>
                    ) : null;
                  })}
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}