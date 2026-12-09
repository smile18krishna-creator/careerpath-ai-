import { useState, useEffect } from 'react';
import { Check, Copy, RefreshCw } from 'lucide-react';
import {
  careerApi,
  getCurrentUserId,
  getStoredResumeMetadata,
  getUserCachedData,
  loadCachedResumeFixes,
  setUserCachedData,
} from '../services/api';

// Normalize Member 3's fix_my_resume Pydantic output into UI card items
function mapFixMyResumeToCards(fixData) {
  if (!fixData) return [];

  // Case 1: Array of objects [{ section, original, suggested / improved / rewritten }, ...]
  if (Array.isArray(fixData)) {
    return fixData.map((entry, idx) => {
      if (typeof entry === 'string') {
        return {
          id: `ai-fix-${idx}`,
          section: 'Suggestion',
          original: '',
          suggested: entry,
          accepted: false,
        };
      }
      return {
        id: `ai-fix-${idx}`,
        section: entry.section || entry.area || entry.category || 'Suggestion',
        original: entry.original || entry.before || entry.current || '',
        suggested: entry.suggested || entry.improved || entry.rewritten || entry.after || entry.recommendation || JSON.stringify(entry),
        accepted: false,
      };
    });
  }

  // Case 2: Object / Dict { improvements: [...], summary: "...", bullet_rewrites: [...] }
  if (typeof fixData === 'object') {
    const listCandidate =
      fixData.improvements ||
      fixData.suggestions ||
      fixData.rewrites ||
      fixData.edits ||
      fixData.items;

    if (Array.isArray(listCandidate)) {
      return mapFixMyResumeToCards(listCandidate);
    }

    // Key-value sections e.g. { summary: "...", experience: "..." }
    const entries = Object.entries(fixData).filter(([, val]) => val);
    return entries.map(([key, val], idx) => {
      if (typeof val === 'object' && !Array.isArray(val)) {
        return {
          id: `ai-fix-${idx}`,
          section: key.replace(/_/g, ' '),
          original: val.original || val.before || '',
          suggested: val.suggested || val.improved || val.after || JSON.stringify(val),
          accepted: false,
        };
      }
      return {
        id: `ai-fix-${idx}`,
        section: key.replace(/_/g, ' '),
        original: '',
        suggested: Array.isArray(val) ? val.join(' • ') : String(val),
        accepted: false,
      };
    });
  }

  return [];
}

export default function Improve() {
  const [initialFixes] = useState(() => getUserCachedData(getCurrentUserId(), 'resumeFixes'));
  const [resumeId, setResumeId] = useState(() => initialFixes?.resume?.resume_id || '');
  const [items, setItems] = useState(() =>
    mapFixMyResumeToCards(initialFixes?.aiAnalysis?.main_section?.fix_my_resume));
  const [targetRole, setTargetRole] = useState('');
  const [loadingAi, setLoadingAi] = useState(() => !initialFixes);
  const [error, setError] = useState('');
  const [copiedId, setCopiedId] = useState('');

  // Load existing AI fix_my_resume data on mount
  useEffect(() => {
    const fetchExistingFixes = async () => {
      const userId = getCurrentUserId();
      if (!userId) {
        setError('Sign in to view resume suggestions.');
        setLoadingAi(false);
        return;
      }

      try {
        const cachedFixes = await loadCachedResumeFixes(userId);
        if (!cachedFixes.resume) {
          setError('No resume uploaded yet. Upload a resume to get suggestions.');
          return;
        }

        const activeId = String(cachedFixes.resume.resume_id);
        setResumeId(activeId);
        const fixData = cachedFixes.aiAnalysis?.main_section?.fix_my_resume;
        setItems(mapFixMyResumeToCards(fixData));
      } catch (err) {
        setError(err.response?.data?.detail || 'Could not load resume suggestions.');
      } finally {
        setLoadingAi(false);
      }
    };

    fetchExistingFixes();
  }, []);

  const handleRunFixMyResume = async () => {
    if (!resumeId) {
      setError('No uploaded resume found. Please upload a resume first.');
      return;
    }
    const userId = getCurrentUserId();
    const cachedResumeAnalysis = getUserCachedData(userId, 'resumeAnalysis');
    setLoadingAi(true);
    setError('');
    try {
      const { data } = await careerApi.analyzeResumeWithAI(resumeId, targetRole.trim() || null);
      const fixData = data?.ai_analysis?.main_section?.fix_my_resume;
      const mapped = mapFixMyResumeToCards(fixData);
      setItems(mapped);
      setUserCachedData(userId, 'resumeFixes', {
        resume: getStoredResumeMetadata(userId) || { resume_id: Number(resumeId) },
        aiAnalysis: data?.ai_analysis || null,
      });
      if (cachedResumeAnalysis) {
        setUserCachedData(userId, 'resumeAnalysis', {
          ...cachedResumeAnalysis,
          analysis: {
            ...cachedResumeAnalysis.analysis,
            suggested_roles: data?.ai_analysis?.suggested_roles
              || data?.ai_analysis?.main_section?.important_features?.suggested_roles
              || cachedResumeAnalysis.analysis?.suggested_roles,
            ai_analysis: data?.ai_analysis || null,
          },
        });
      }
      if (mapped.length > 0) {
        setError('');
      } else {
        setError('Gemini returned no rewrite items for this resume.');
      }
    } catch (err) {
      setError(err.response?.data?.detail || 'Failed to generate AI resume fixes. Check backend Gemini API key.');
    } finally {
      setLoadingAi(false);
    }
  };

  const toggleAccept = (id) => {
    setItems(items.map((item) => (item.id === id ? { ...item, accepted: !item.accepted } : item)));
  };

  const handleCopy = (id, text) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(''), 1500);
  };

  return (
    <div style={{ maxWidth: '940px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: '14px', marginBottom: '22px' }}>
        <div>
          <h1 style={{ fontSize: '24px', fontWeight: '700', color: '#f8fafc', marginBottom: '6px' }}>Fix My Resume</h1>
          <p style={{ color: '#b0bdcf', fontSize: '14px' }}>
            Review clearer wording and role-relevant keywords side-by-side using Gemini AI.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
          <input
            type="text"
            placeholder="Target role (optional)"
            value={targetRole}
            onChange={(e) => setTargetRole(e.target.value)}
            className="ai-input"
            style={{ width: '210px' }}
          />
          <button type="button" onClick={handleRunFixMyResume} disabled={loadingAi} className="ai-btn-primary">
            <RefreshCw size={15} /> {loadingAi ? 'Analyzing...' : 'Generate AI Fixes'}
          </button>
        </div>
      </div>

      {error && (
        <div style={{ marginBottom: '16px', padding: '12px 14px', background: 'rgba(239, 68, 68, 0.14)', border: '1px solid rgba(239, 68, 68, 0.35)', borderRadius: '10px', color: '#fca5a5', fontSize: '13px' }}>
          {error}
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', marginBottom: '26px' }}>
        {items.map((item) => (
          <div
            key={item.id}
            className="ai-card"
            style={{
              padding: '20px',
              borderColor: item.accepted ? 'rgba(52, 211, 153, 0.55)' : undefined,
            }}
          >
            <div style={{ fontSize: '12px', fontWeight: '700', color: '#67e8f9', marginBottom: '12px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
              {item.section}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '14px', marginBottom: '16px' }}>
              {item.original && (
                <div style={{ background: 'rgba(9, 13, 22, 0.65)', border: '1px solid rgba(148, 163, 184, 0.15)', padding: '14px', borderRadius: '12px' }}>
                  <div style={{ fontSize: '12px', fontWeight: '600', color: '#b0bdcf', marginBottom: '6px' }}>Original Text</div>
                  <div style={{ fontSize: '14px', color: '#cbd5e1', lineHeight: 1.5 }}>{item.original}</div>
                </div>
              )}

              <div style={{ background: 'rgba(16, 185, 129, 0.1)', border: '1px solid rgba(52, 211, 153, 0.3)', padding: '14px', borderRadius: '12px' }}>
                <div style={{ fontSize: '12px', fontWeight: '600', color: '#6ee7b7', marginBottom: '6px' }}>AI Suggested Edit</div>
                <div style={{ fontSize: '14px', color: '#ecfdf5', fontWeight: '500', lineHeight: 1.5 }}>{item.suggested}</div>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '10px' }}>
              <button
                type="button"
                onClick={() => toggleAccept(item.id)}
                className={item.accepted ? 'ai-btn-primary' : 'ai-btn-secondary'}
              >
                <Check size={15} /> {item.accepted ? 'Accepted' : 'Accept Suggestion'}
              </button>

              <button
                type="button"
                onClick={() => handleCopy(item.id, item.suggested)}
                className="ai-btn-secondary"
              >
                <Copy size={14} /> {copiedId === item.id ? 'Copied!' : 'Copy Text'}
              </button>
            </div>
          </div>
        ))}
        {!items.length && !error && !loadingAi && (
          <div className="ai-card" style={{ padding: '20px', color: '#b0bdcf', fontSize: '14px' }}>
            No resume suggestions are available yet. Generate AI fixes to create suggestions from your resume.
          </div>
        )}
      </div>

    </div>
  );
}