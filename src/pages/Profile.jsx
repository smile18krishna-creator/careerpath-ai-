import { useState, useEffect } from 'react';
import { GitBranch, Plus, CheckCircle2, X } from 'lucide-react';
import {
  careerApi,
  getCurrentUserId,
  getUserCachedData,
  loadCachedGithubProfile,
  loadCachedProfileSkills,
  setUserCachedData,
} from '../services/api';

function parseGithubResponse(ghData, username) {
  const analysis = ghData?.github_analysis || ghData || {};
  const publicRepos =
    analysis.public_repos ??
    analysis.total_repos ??
    analysis.repo_count ??
    (Array.isArray(analysis.repositories) ? analysis.repositories.length : null);

  let detectedLanguages = [];
  if (Array.isArray(analysis.top_languages)) {
    detectedLanguages = analysis.top_languages;
  } else if (Array.isArray(analysis.languages)) {
    detectedLanguages = analysis.languages;
  } else if (analysis.languages && typeof analysis.languages === 'object') {
    detectedLanguages = Object.keys(analysis.languages);
  }

  const summary = analysis.summary || analysis.bio || (
    publicRepos !== null ? `Analyzed @${username}: ${publicRepos} public repositories detected on GitHub.` : ''
  );

  return {
    publicRepos,
    detectedLanguages,
    summary,
  };
}

const getApiErrorMessage = (error) => {
  const detail = error.response?.data?.detail;
  if (typeof detail === 'string') return detail;
  if (detail !== undefined) return JSON.stringify(detail);
  return error.message || '';
};

export default function Profile({ user }) {
  const initialGithub = user?.github || '';
  const userId = getCurrentUserId();
  const [initialSkills] = useState(() => getUserCachedData(userId, 'profileSkills') || []);
  const [initialGithubData] = useState(() =>
    initialGithub.trim()
      ? getUserCachedData(userId, `githubProfile:${initialGithub.trim().toLowerCase()}`)
      : null);
  const [form, setForm] = useState({
    fullName: user?.name || '',
    email: user?.email || '',
    linkedin: user?.linkedin || '',
    github: user?.github || '',
  });
  const [skills, setSkills] = useState(initialSkills);
  const [newSkill, setNewSkill] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [deletingSkillId, setDeletingSkillId] = useState(null);
  const [insights, setInsights] = useState(() =>
    initialGithubData
      ? parseGithubResponse(initialGithubData, initialGithub.trim())
      : {
          publicRepos: null,
          detectedLanguages: [],
          summary: 'Enter a GitHub username to analyze public profile data.',
        });
  const [savedMsg, setSavedMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Load saved Supabase skills & initial GitHub analysis on mount
  useEffect(() => {
    const loadProfileData = async () => {
      if (!userId) {
        setErrorMsg('Sign in to load your profile data.');
        return;
      }

      try {
        const savedSkills = await loadCachedProfileSkills(userId);
        setSkills(savedSkills);
      } catch (err) {
        setErrorMsg(err.response?.data?.detail || 'Could not load profile skills.');
      }

      if (initialGithub.trim()) {
        try {
          const data = await loadCachedGithubProfile(userId, initialGithub.trim());
          setInsights(parseGithubResponse(data, initialGithub.trim()));
        } catch (err) {
          setInsights({ publicRepos: null, detectedLanguages: [], summary: '' });
          setErrorMsg(err.response?.data?.detail || 'Could not load GitHub profile data.');
        }
      }
    };

    loadProfileData();
  }, [initialGithub, userId]);

  const addSkill = async () => {
    const trimmed = newSkill.trim();
    if (!trimmed || skills.some((skill) => skill.name.toLowerCase() === trimmed.toLowerCase())) return;

    setErrorMsg('');
    try {
      const { data } = await careerApi.addUserSkill(trimmed);
      const addedSkill = data.skill;
      setSkills((prev) => {
        const updated = prev.some((skill) => skill.id === addedSkill.id)
          ? prev
          : [...prev, addedSkill];
        setUserCachedData(data.user_id, 'profileSkills', updated);
        return updated;
      });
      setNewSkill('');
      setSavedMsg(`Added "${trimmed}" to your Supabase profile skills.`);
    } catch (err) {
      const message = getApiErrorMessage(err) || 'Could not save skill to backend.';
      console.error('Failed to add profile skill:', message, err);
      setErrorMsg(message);
    }
  };

  const removeSkill = async (skill) => {
    if (!window.confirm(`Remove ${skill.name} from your profile?`)) return;

    const previousSkills = skills;
    const updatedSkills = previousSkills.filter((item) => item.id !== skill.id);
    setDeletingSkillId(skill.id);
    setSkills(updatedSkills);
    setUserCachedData(userId, 'profileSkills', updatedSkills);
    setErrorMsg('');
    setSavedMsg('');

    try {
      const { data } = await careerApi.removeUserSkill(skill.id);
      setUserCachedData(data.user_id, 'profileSkills', updatedSkills);
      setSavedMsg(`Removed "${skill.name}" from your profile skills.`);
    } catch (err) {
      setSkills(previousSkills);
      setUserCachedData(userId, 'profileSkills', previousSkills);
      const message = getApiErrorMessage(err) || 'Could not remove skill from your profile.';
      console.error('Failed to remove profile skill:', message, err);
      setErrorMsg(message);
    } finally {
      setDeletingSkillId(null);
    }
  };

  const handleAnalyzeProfile = async (e) => {
    e.preventDefault();
    setAnalyzing(true);
    setSavedMsg('');
    setErrorMsg('');

    try {
      // Analyze the live GitHub profile; skills are persisted when added.
      if (form.github.trim()) {
        const data = await loadCachedGithubProfile(userId, form.github.trim());
        setInsights(parseGithubResponse(data, form.github.trim()));
      } else {
        setInsights({ publicRepos: null, detectedLanguages: [], summary: '' });
        setSavedMsg('Enter a GitHub username to analyze public profile data.');
        return;
      }

      setSavedMsg(`Live GitHub signals synced for @${form.github.trim()}.`);
    } catch (err) {
      setInsights({ publicRepos: null, detectedLanguages: [], summary: '' });
      setErrorMsg(err.response?.data?.detail || 'GitHub analysis failed. Check username or network.');
    } finally {
      setAnalyzing(false);
    }
  };

  return (
    <div style={{ maxWidth: '840px' }}>
      <h1 style={{ fontSize: '24px', fontWeight: '700', marginBottom: '6px' }}>Profile & GitHub Details</h1>
      <p style={{ color: '#b0bdcf', marginBottom: '24px', fontSize: '14px' }}>
        Manage your Supabase profile skills and inspect live public GitHub repository signals.
      </p>

      <form onSubmit={handleAnalyzeProfile} className="ai-card" style={{ padding: '24px', marginBottom: '20px' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '16px', marginBottom: '18px' }}>
          <div>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: '600', color: '#cbd5e1', marginBottom: '6px' }}>Full Name</label>
            <input type="text" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} className="ai-input" />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: '600', color: '#cbd5e1', marginBottom: '6px' }}>Email</label>
            <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="ai-input" />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: '600', color: '#cbd5e1', marginBottom: '6px' }}>LinkedIn Profile URL</label>
            <input type="text" value={form.linkedin} onChange={(e) => setForm({ ...form, linkedin: e.target.value })} className="ai-input" />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: '600', color: '#cbd5e1', marginBottom: '6px' }}>GitHub Username</label>
            <input type="text" value={form.github} onChange={(e) => setForm({ ...form, github: e.target.value })} className="ai-input" />
          </div>
        </div>

        <div style={{ marginBottom: '20px' }}>
          <label style={{ display: 'block', fontSize: '13px', fontWeight: '600', color: '#cbd5e1', marginBottom: '8px' }}>Core Skills (Synced with Supabase)</label>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '10px' }}>
            {skills.length ? skills.map((skill) => (
              <span key={skill.id} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', background: 'rgba(34, 211, 238, 0.14)', border: '1px solid rgba(34, 211, 238, 0.35)', color: '#67e8f9', padding: '6px 10px', borderRadius: '999px', fontSize: '13px', fontWeight: '600' }}>
                {skill.name}
                <button
                  type="button"
                  aria-label={deletingSkillId === skill.id ? `Removing ${skill.name}` : `Remove ${skill.name}`}
                  title={`Remove ${skill.name}`}
                  aria-busy={deletingSkillId === skill.id}
                  disabled={deletingSkillId !== null}
                  onClick={() => removeSkill(skill)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    border: 0,
                    borderRadius: '50%',
                    padding: '2px',
                    background: 'transparent',
                    color: 'inherit',
                    cursor: deletingSkillId !== null ? 'wait' : 'pointer',
                    opacity: deletingSkillId === skill.id ? 0.55 : 1,
                  }}
                >
                  {deletingSkillId === skill.id ? '…' : <X size={14} />}
                </button>
              </span>
            )) : <span style={{ fontSize: '13px', color: '#94a3b8' }}>No saved skills yet.</span>}
          </div>

          <div style={{ display: 'flex', gap: '8px', maxWidth: '340px' }}>
            <input
              type="text"
              placeholder="Add a skill (e.g. SQL)"
              value={newSkill}
              onChange={(e) => setNewSkill(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addSkill())}
              className="ai-input"
            />
            <button type="button" onClick={addSkill} className="ai-btn-secondary">
              <Plus size={15} /> Add
            </button>
          </div>
        </div>

        {savedMsg && (
          <div style={{ marginBottom: '14px', color: '#6ee7b7', fontSize: '13px', display: 'flex', alignItems: 'center', gap: '6px', fontWeight: '600' }}>
            <CheckCircle2 size={16} /> {savedMsg}
          </div>
        )}

        {errorMsg && (
          <div style={{ marginBottom: '14px', color: '#fca5a5', fontSize: '13px', fontWeight: '600' }}>
            {errorMsg}
          </div>
        )}

        <button type="submit" disabled={analyzing} className="ai-btn-primary">
          <GitBranch size={16} /> {analyzing ? 'Analyzing Profile...' : 'Save & Analyze Profile'}
        </button>
      </form>

      <div className="ai-card" style={{ padding: '20px' }}>
        <h2 style={{ fontSize: '16px', fontWeight: '700', color: '#67e8f9', marginBottom: '8px' }}>
          Public GitHub Signal Summary (@{form.github})
        </h2>
        <p style={{ fontSize: '14px', color: '#cbd5e1', marginBottom: '10px' }}>{insights.summary}</p>
        <div style={{ fontSize: '13px', color: '#b0bdcf' }}>
          Public Repositories: <strong style={{ color: '#f8fafc' }}>{insights.publicRepos ?? '—'}</strong> · Detected Languages:{' '}
          <strong style={{ color: '#67e8f9' }}>{insights.detectedLanguages.join(', ') || '—'}</strong>
        </div>
      </div>
    </div>
  );
}