import { useEffect, useState } from 'react';
import { Check, Copy, RefreshCw, Search, Sparkles, TrendingUp } from 'lucide-react';
import {
  careerApi,
  getCurrentUserId,
  getStoredResumeMetadata,
  getUserCachedData,
  loadCachedResumeFixes,
  setUserCachedData,
} from '../services/api';

function mapFixMyResumeToCards(fixData) {
  if (!fixData) return [];

  if (Array.isArray(fixData)) {
    return fixData.map((entry, index) => {
      if (typeof entry === 'string') {
        return {
          id: `ai-fix-${index}`,
          section: 'Suggestion',
          original: '',
          suggested: entry,
          priority: 'Medium',
          reason: '',
          keywords: [],
          accepted: false,
        };
      }

      const keywords = entry.keywords_added || entry.keywords || [];
      return {
        id: `ai-fix-${index}`,
        section: entry.section || entry.area || entry.category || 'Suggestion',
        original: entry.original_text || entry.original || entry.before || entry.current || '',
        suggested: entry.suggested_text
          || entry.suggested
          || entry.improved
          || entry.rewritten
          || entry.after
          || entry.recommendation
          || JSON.stringify(entry),
        priority: ['High', 'Medium', 'Low'].includes(entry.priority) ? entry.priority : 'Medium',
        reason: entry.reason || entry.explanation || '',
        keywords: Array.isArray(keywords) ? keywords.filter((keyword) => typeof keyword === 'string') : [],
        accepted: false,
      };
    });
  }

  if (typeof fixData === 'object') {
    const listCandidate =
      fixData.improvements
      || fixData.suggestions
      || fixData.rewrites
      || fixData.edits
      || fixData.items;

    if (Array.isArray(listCandidate)) return mapFixMyResumeToCards(listCandidate);

    return Object.entries(fixData)
      .filter(([, value]) => value)
      .map(([key, value], index) => ({
        id: `ai-fix-${index}`,
        section: key.replace(/_/g, ' '),
        original: typeof value === 'object' && !Array.isArray(value)
          ? value.original_text || value.original || value.before || ''
          : '',
        suggested: typeof value === 'object' && !Array.isArray(value)
          ? value.suggested_text || value.suggested || value.improved || value.after || JSON.stringify(value)
          : Array.isArray(value) ? value.join(' • ') : String(value),
        priority: typeof value === 'object' && ['High', 'Medium', 'Low'].includes(value.priority)
          ? value.priority
          : 'Medium',
        reason: typeof value === 'object' ? value.reason || '' : '',
        keywords: typeof value === 'object' && Array.isArray(value.keywords_added)
          ? value.keywords_added.filter((keyword) => typeof keyword === 'string')
          : [],
        accepted: false,
      }));
  }

  return [];
}

export default function Improve() {
  const [initialFixes] = useState(() => getUserCachedData(getCurrentUserId(), 'resumeFixes'));
  const [resumeId, setResumeId] = useState(() => initialFixes?.resume?.resume_id || '');
  const [items, setItems] = useState(() =>
    mapFixMyResumeToCards(initialFixes?.aiAnalysis?.main_section?.fix_my_resume));
  const [targetRole, setTargetRole] = useState('');
  const [activeFilter, setActiveFilter] = useState('all');
  const [loadingAi, setLoadingAi] = useState(() => !initialFixes);
  const [error, setError] = useState('');
  const [copiedId, setCopiedId] = useState('');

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

        setResumeId(String(cachedFixes.resume.resume_id));
        setItems(mapFixMyResumeToCards(cachedFixes.aiAnalysis?.main_section?.fix_my_resume));
      } catch (loadError) {
        setError(loadError.response?.data?.detail || 'Could not load resume suggestions.');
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
      const aiAnalysis = data?.ai_analysis;
      const mapped = mapFixMyResumeToCards(aiAnalysis?.main_section?.fix_my_resume);
      setItems(mapped);
      setActiveFilter('all');
      setUserCachedData(userId, 'resumeFixes', {
        resume: getStoredResumeMetadata(userId) || { resume_id: Number(resumeId) },
        aiAnalysis: aiAnalysis || null,
      });

      if (cachedResumeAnalysis) {
        setUserCachedData(userId, 'resumeAnalysis', {
          ...cachedResumeAnalysis,
          analysis: {
            ...cachedResumeAnalysis.analysis,
            suggested_roles: aiAnalysis?.suggested_roles
              || aiAnalysis?.main_section?.important_features?.suggested_roles
              || cachedResumeAnalysis.analysis?.suggested_roles,
            ai_analysis: aiAnalysis || null,
          },
        });
      }

      if (!mapped.length) setError('Gemini returned no rewrite items for this resume.');
    } catch (requestError) {
      setError(
        requestError.response?.data?.detail
          || 'Failed to generate AI resume fixes. Check backend Gemini API key.',
      );
    } finally {
      setLoadingAi(false);
    }
  };

  const acceptSuggestion = (id) => {
    setItems((currentItems) =>
      currentItems.map((item) => (item.id === id ? { ...item, accepted: true } : item)));
  };

  const handleCopy = async (id, text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(''), 1500);
    } catch {
      setError('Could not copy the suggestion. Check clipboard permissions and try again.');
    }
  };

  const visibleItems = items;
  const reviewCount = visibleItems.filter((item) => !item.accepted).length;
  const highPriorityCount = visibleItems.filter((item) => item.priority === 'High').length;
  const filteredItems = visibleItems.filter((item) => {
    if (activeFilter === 'high') return item.priority === 'High';
    if (activeFilter === 'review') return !item.accepted;
    return true;
  });

  const filters = [
    { id: 'all', label: 'All Fixes', count: visibleItems.length },
    { id: 'high', label: 'High Priority', count: highPriorityCount },
    { id: 'review', label: 'Review Needed', count: reviewCount },
  ];

  return (
    <section className="improve-page">
      <header className="improve-header">
        <div className="improve-heading">
          <h1>Fix My Resume <Sparkles size={19} aria-hidden="true" /></h1>
          <p>Review clearer wording and role-relevant keywords side-by-side using Gemini AI.</p>
        </div>

        <div className="improve-controls">
          <label className="improve-role-input">
            <Search size={16} aria-hidden="true" />
            <input
              type="text"
              aria-label="Target role"
              placeholder="Target Role (e.g., Software Engineer, Product Manager)"
              value={targetRole}
              onChange={(event) => setTargetRole(event.target.value)}
            />
          </label>
          <button
            type="button"
            onClick={handleRunFixMyResume}
            disabled={loadingAi}
            className="ai-btn-primary improve-generate-button"
          >
            {loadingAi ? <RefreshCw size={15} className="improve-spinning" /> : <Sparkles size={15} />}
            {loadingAi ? 'Analyzing...' : 'Generate AI Fixes'}
          </button>
        </div>
      </header>

      {error && <div className="improve-message improve-error" role="alert">{error}</div>}
      {loadingAi && (
        <div className="improve-message improve-loading" role="status">
          <RefreshCw size={15} className="improve-spinning" />
          Loading your resume suggestions...
        </div>
      )}

      <div className="improve-tabs" role="tablist" aria-label="Filter resume suggestions">
        {filters.map((filter) => (
          <button
            key={filter.id}
            type="button"
            role="tab"
            aria-selected={activeFilter === filter.id}
            className={`improve-tab${activeFilter === filter.id ? ' is-active' : ''}`}
            onClick={() => setActiveFilter(filter.id)}
          >
            {filter.label} <span>({filter.count})</span>
          </button>
        ))}
      </div>

      <div className="improve-list">
        {filteredItems.map((item) => (
          <article className="improve-card" key={item.id}>
            <div className="improve-card-header">
              <div className="improve-card-labels">
                <h2>{item.section}</h2>
                <span className={`improve-priority priority-${item.priority.toLowerCase()}`}>
                  {item.priority} Priority
                </span>
                <span className="improve-ai-badge"><Sparkles size={12} /> AI Suggested Edit</span>
              </div>
              <span className={`improve-status${item.accepted ? ' is-accepted' : ''}`}>
                {item.accepted ? <Check size={13} /> : <TrendingUp size={13} />}
                {item.accepted ? 'Accepted' : 'Ready to review'}
              </span>
            </div>

            <div className="improve-comparison">
              <section className="improve-text-panel original-panel">
                <h3>Original Text</h3>
                <p>{item.original || 'No original text was provided for this suggestion.'}</p>
              </section>
              <section className="improve-text-panel suggested-panel">
                <h3>Suggested Text</h3>
                <p>{item.suggested}</p>
              </section>
            </div>

            <div className="improve-details">
              <section className="improve-reason">
                <h3>Why this works</h3>
                <p>{item.reason || 'A clearer, more role-relevant rewrite of the original resume content.'}</p>
              </section>
              {item.keywords.length > 0 && (
                <section className="improve-keywords">
                  <h3>Keywords Added</h3>
                  <div className="improve-keyword-list">
                    {item.keywords.map((keyword, index) => (
                      <span className="improve-keyword" key={`${item.id}-keyword-${index}`}>{keyword}</span>
                    ))}
                  </div>
                </section>
              )}
            </div>

            <div className="improve-actions">
              <button
                type="button"
                onClick={() => acceptSuggestion(item.id)}
                disabled={item.accepted}
                aria-pressed={item.accepted}
                className="ai-btn-primary improve-accept-button"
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
          </article>
        ))}

        {!loadingAi && filteredItems.length === 0 && (
          <div className="improve-empty">
            {items.length === 0 && !error
              ? 'No resume suggestions are available yet. Generate AI fixes to create suggestions from your resume.'
              : 'No suggestions match this filter.'}
          </div>
        )}
      </div>
    </section>
  );
}
