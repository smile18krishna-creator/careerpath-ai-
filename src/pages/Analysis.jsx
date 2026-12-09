import { useState, useEffect } from 'react';
import { CheckCircle2, AlertTriangle, Edit3, ExternalLink, Save, Sparkles, RefreshCw } from 'lucide-react';
import {
  careerApi,
  getCurrentUserId,
  getStoredResumeMetadata,
  getUserCachedData,
  loadLatestResumeAnalysis,
  setUserCachedData,
} from '../services/api';
import { normalizeAtsAssessment, normalizeResumeAnalysis } from '../utils/resumeAnalysisData';

const EMPTY_CANDIDATE = {
  name: '',
  education: [],
  experience: [],
  projects: [],
  certifications: [],
  skills: [],
};

const EMPTY_ANALYSIS = {
  strengths: [],
  missingInfo: [],
  roleCategories: [],
  extractedLinks: [],
  atsScore: null,
  atsScoreBreakdown: [],
};

const mapBackendData = (parsed = {}, aiData = null) => {
  const structured = aiData?.structured_resume || parsed;
  const mainSection = aiData?.main_section || parsed?.main_section;

  const skills = Array.isArray(structured?.skills)
    ? structured.skills
    : Array.isArray(parsed?.skills) ? parsed.skills : [];
  const rawProjects = structured?.projects || parsed?.projects;
  const projects = Array.isArray(rawProjects)
    ? rawProjects.map((project) =>
        typeof project === 'string' ? project : project.title || project.name || JSON.stringify(project))
    : [];

  const rawEducation = structured?.education || parsed?.education;
  const education = Array.isArray(rawEducation)
    ? rawEducation.map((item) =>
        typeof item === 'string'
          ? { degree: item, institution: '', year: '' }
          : {
              degree: item.degree || item.qualification || '',
              institution: item.institution || item.college || '',
              year: item.year || item.graduation_year || '',
            })
    : [];

  const rawExperience = structured?.experience || parsed?.experience;
  const experience = Array.isArray(rawExperience)
    ? rawExperience.map((item) =>
        typeof item === 'string'
          ? { role: item, company: '', duration: '' }
          : {
              role: item.role || item.title || '',
              company: item.company || item.organization || '',
              duration: item.duration || item.years || '',
            })
    : [];

  const rawCertifications = structured?.certifications || parsed?.certifications;
  const certifications = Array.isArray(rawCertifications)
    ? rawCertifications
    : rawCertifications ? [String(rawCertifications)] : [];

  return {
    candidate: {
      name: mainSection?.candidate_name || structured?.name || '',
      education,
      experience,
      projects,
      certifications,
      skills,
    },
    analysis: {
      ...normalizeResumeAnalysis(parsed, aiData),
      ...normalizeAtsAssessment(parsed, aiData),
    },
  };
};

export default function Analysis() {
  const [initialResumeData] = useState(() =>
    getUserCachedData(getCurrentUserId(), 'resumeAnalysis'));
  const [initialMappedData] = useState(() =>
    initialResumeData
      ? mapBackendData(initialResumeData.analysis, initialResumeData.analysis?.ai_analysis || null)
      : null);
  const [resumeId, setResumeId] = useState(() => initialResumeData?.resume?.resume_id || '');
  const [candidate, setCandidate] = useState(() => initialMappedData?.candidate || EMPTY_CANDIDATE);
  const [editing, setEditing] = useState(false);
  const [skillsText, setSkillsText] = useState(() => initialMappedData?.candidate.skills.join(', ') || '');
  const [projectsText, setProjectsText] = useState(() => initialMappedData?.candidate.projects.join(', ') || '');
  const [analysis, setAnalysis] = useState(() => initialMappedData?.analysis || EMPTY_ANALYSIS);
  const [sourceData, setSourceData] = useState(() => initialResumeData?.analysis || {});
  const [loading, setLoading] = useState(() => !initialResumeData);
  const [runningAi, setRunningAi] = useState(false);
  const [error, setError] = useState(() =>
    initialResumeData && !initialResumeData.resume
      ? 'No resume uploaded yet. Upload a resume to see your analysis.'
      : '');

  const applyBackendData = (parsed = {}, aiData = null) => {
    const mapped = mapBackendData(parsed, aiData);
    setSourceData(parsed);
    setCandidate(mapped.candidate);
    setSkillsText(mapped.candidate.skills.join(', '));
    setProjectsText(mapped.candidate.projects.join(', '));
    setAnalysis(mapped.analysis);
  };

  useEffect(() => {
    let active = true;
    const loadResumeData = async () => {
      setError('');

      const userId = getCurrentUserId();
      if (!userId) {
        setError('Sign in to view resume analysis.');
        setLoading(false);
        return;
      }

      const cachedData = getUserCachedData(userId, 'resumeAnalysis');
      if (cachedData) {
        setResumeId(cachedData.resume?.resume_id || '');
        if (cachedData.resume) applyBackendData(cachedData.analysis, cachedData.analysis?.ai_analysis || null);
        else setError('No resume uploaded yet. Upload a resume to see your analysis.');
        setLoading(false);
        return;
      }

      setLoading(true);
      try {
        const latest = await loadLatestResumeAnalysis(userId);
        if (!active) return;
        if (!latest.resume) {
          setError('No resume uploaded yet. Upload a resume to see your analysis.');
          return;
        }

        setResumeId(latest.resume.resume_id);
        applyBackendData(latest.analysis, latest.analysis.ai_analysis || null);
      } catch (err) {
        if (active) setError(err.response?.data?.detail || 'Could not fetch saved resume analysis.');
      } finally {
        if (active) setLoading(false);
      }
    };

    void loadResumeData();
    return () => {
      active = false;
    };
  }, []);

  const handleRunGeminiAI = async () => {
    if (!resumeId) {
      setError('No uploaded resume found. Please upload a resume first.');
      return;
    }
    setRunningAi(true);
    setError('');
    try {
      const { data } = await careerApi.analyzeResumeWithAI(resumeId);
      if (data?.ai_analysis) {
        const updatedSource = { ...sourceData, ai_analysis: data.ai_analysis };
        const userId = getCurrentUserId();
        const resume = getStoredResumeMetadata(userId) || { resume_id: resumeId };
        setUserCachedData(userId, 'resumeAnalysis', { resume, analysis: updatedSource });
        applyBackendData(updatedSource, data.ai_analysis);
      }
    } catch (err) {
      setError(err.response?.data?.detail || 'Gemini AI analysis failed. Check GEMINI_API_KEY in backend/.env.');
    } finally {
      setRunningAi(false);
    }
  };

  const handleSaveCorrections = async () => {
    const updatedCandidate = {
      ...candidate,
      skills: skillsText.split(',').map((s) => s.trim()).filter(Boolean),
      projects: projectsText.split(',').map((p) => p.trim()).filter(Boolean),
    };
    setCandidate(updatedCandidate);
    setEditing(false);

    if (resumeId) {
      await handleRunGeminiAI();
    }
  };

  return (
    <div className="analysis-page">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '22px', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h1 style={{ fontSize: '24px', fontWeight: '700', marginBottom: '4px' }}>Resume Analysis</h1>
          <p style={{ color: '#b0bdcf', fontSize: '14px' }}>
            {loading ? 'Loading extracted resume data...' : `Review extracted resume details${resumeId ? ` (Resume #${resumeId})` : ''} and run Gemini AI analysis.`}
          </p>
        </div>

        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <button type="button" onClick={handleRunGeminiAI} disabled={runningAi} className="ai-btn-primary">
            <RefreshCw size={15} /> {runningAi ? 'Running Gemini AI...' : 'Run Gemini AI Analysis'}
          </button>

          {!editing ? (
            <button type="button" onClick={() => setEditing(true)} className="ai-btn-secondary">
              <Edit3 size={15} /> Correct Extracted Details
            </button>
          ) : (
            <button type="button" onClick={handleSaveCorrections} className="ai-btn-primary">
              <Save size={15} /> Save & Re-Analyze
            </button>
          )}
        </div>
      </div>

      {error && (
        <div style={{ marginBottom: '18px', padding: '12px 14px', background: 'rgba(239, 68, 68, 0.14)', border: '1px solid rgba(239, 68, 68, 0.35)', borderRadius: '10px', color: '#fca5a5', fontSize: '13px' }}>
          {error}
        </div>
      )}

      <section
        className="ai-card"
        aria-labelledby="ats-score-heading"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '24px',
          flexWrap: 'wrap',
          padding: '20px 22px',
          marginBottom: '20px',
          background: 'linear-gradient(120deg, rgba(8, 47, 73, 0.72), rgba(30, 27, 75, 0.72))',
          border: '1px solid rgba(103, 232, 249, 0.24)',
        }}
      >
        <div
          role="progressbar"
          aria-label="Estimated ATS readiness score"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={analysis.atsScore ?? undefined}
          style={{
            width: '112px',
            height: '112px',
            flex: '0 0 112px',
            display: 'grid',
            placeItems: 'center',
            borderRadius: '50%',
            background: analysis.atsScore === null
              ? 'rgba(148, 163, 184, 0.2)'
              : `conic-gradient(#67e8f9 ${analysis.atsScore}%, rgba(148, 163, 184, 0.2) 0)`,
          }}
        >
          <div style={{
            width: '88px',
            height: '88px',
            display: 'grid',
            placeContent: 'center',
            textAlign: 'center',
            borderRadius: '50%',
            background: '#0b1220',
          }}>
            <strong style={{ color: '#f8fafc', fontSize: '29px', lineHeight: 1.1 }}>
              {analysis.atsScore ?? '—'}
            </strong>
            <span style={{ color: '#94a3b8', fontSize: '11px' }}>out of 100</span>
          </div>
        </div>
        <div style={{ flex: '1 1 320px', minWidth: 0 }}>
          <h2 id="ats-score-heading" style={{ color: '#67e8f9', fontSize: '17px', fontWeight: '700', marginBottom: '4px' }}>
            ATS Score
          </h2>
          <p style={{ color: '#94a3b8', fontSize: '12px', marginBottom: '12px' }}>
            Estimated resume readiness; not a guarantee of ranking by an applicant tracking system.
          </p>
          <div style={{
            height: '8px',
            overflow: 'hidden',
            borderRadius: '999px',
            background: 'rgba(148, 163, 184, 0.2)',
            marginBottom: '12px',
          }}>
            <div
              style={{
                width: `${analysis.atsScore ?? 0}%`,
                height: '100%',
                borderRadius: 'inherit',
                background: 'linear-gradient(90deg, #22d3ee, #818cf8)',
                transition: 'width 300ms ease',
              }}
            />
          </div>
          {analysis.atsScoreBreakdown.length ? (
            <ul style={{ paddingLeft: '18px', margin: 0, color: '#cbd5e1', fontSize: '13px' }}>
              {analysis.atsScoreBreakdown.map((item, index) => (
                <li key={`${item}-${index}`} style={{ marginBottom: '4px' }}>{item}</li>
              ))}
            </ul>
          ) : (
            <p style={{ color: '#94a3b8', fontSize: '13px', margin: 0 }}>
              ATS feedback is not available yet. Run Gemini AI analysis to generate it.
            </p>
          )}
        </div>
      </section>

      <div className="analysis-content-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))', gap: '16px', marginBottom: '22px' }}>
        <div className="ai-card" style={{ padding: '18px' }}>
          <h3 style={{ fontSize: '15px', fontWeight: '700', color: '#67e8f9', marginBottom: '10px' }}>Education</h3>
          {candidate.education.length ? candidate.education.map((edu, idx) => (
            <div key={idx} style={{ fontSize: '14px', color: '#f1f5f9', marginBottom: '6px' }}>
              <strong>{edu.degree}</strong>
              {(edu.institution || edu.year) && (
                <div style={{ color: '#b0bdcf', fontSize: '13px' }}>
                  {[edu.institution, edu.year].filter(Boolean).join(' · ')}
                </div>
              )}
            </div>
          )) : <div style={{ fontSize: '13px', color: '#94a3b8' }}>No education details found.</div>}
        </div>

        <div className="ai-card" style={{ padding: '18px' }}>
          <h3 style={{ fontSize: '15px', fontWeight: '700', color: '#a5b4fc', marginBottom: '10px' }}>Experience & Certifications</h3>
          {candidate.experience.length ? candidate.experience.map((exp, idx) => (
            <div key={idx} style={{ fontSize: '14px', color: '#f1f5f9', marginBottom: '8px' }}>
              <strong>{exp.role}</strong> {exp.company && `— ${exp.company}`} {exp.duration && `(${exp.duration})`}
            </div>
          )) : <div style={{ fontSize: '13px', color: '#94a3b8' }}>No experience details found.</div>}
          <div style={{ fontSize: '13px', color: '#b0bdcf' }}>
            Certifications: {candidate.certifications.length ? candidate.certifications.join(', ') : 'None found.'}
          </div>
        </div>

        <div className="ai-card" style={{ padding: '18px' }}>
          <h3 style={{ fontSize: '15px', fontWeight: '700', color: '#67e8f9', marginBottom: '10px' }}>Projects</h3>
          {editing ? (
            <textarea rows={3} value={projectsText} onChange={(e) => setProjectsText(e.target.value)} className="ai-input" />
          ) : (
            <ul style={{ paddingLeft: '18px', fontSize: '14px', color: '#cbd5e1' }}>
              {candidate.projects.length
                ? candidate.projects.map((proj, i) => {
                    const project = analysis.projects.find(
                      (item) => item.name.toLowerCase() === String(proj).toLowerCase(),
                    );
                    return (
                      <li key={i} style={{ marginBottom: '8px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                          <span>{proj}</span>
                          {project?.links.map((link) => (
                            <a
                              key={link.url}
                              href={link.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                padding: '3px 8px',
                                border: '1px solid rgba(34, 211, 238, 0.35)',
                                borderRadius: '999px',
                                background: 'rgba(34, 211, 238, 0.12)',
                                color: '#67e8f9',
                                fontSize: '12px',
                                textDecoration: 'none',
                              }}
                            >
                              {link.label} <ExternalLink size={12} />
                            </a>
                          ))}
                        </div>
                      </li>
                    );
                  })
                : <li>No projects found.</li>}
            </ul>
          )}
        </div>

        <div className="ai-card" style={{ padding: '18px' }}>
          <h3 style={{ fontSize: '15px', fontWeight: '700', color: '#a5b4fc', marginBottom: '10px' }}>Extracted Skills</h3>
          {editing ? (
            <textarea rows={3} value={skillsText} onChange={(e) => setSkillsText(e.target.value)} className="ai-input" />
          ) : (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '7px' }}>
              {candidate.skills.length ? candidate.skills.map((skill, i) => (
                <span key={i} style={{ background: 'rgba(34, 211, 238, 0.14)', border: '1px solid rgba(34, 211, 238, 0.35)', color: '#67e8f9', padding: '4px 10px', borderRadius: '999px', fontSize: '13px', fontWeight: '600' }}>
                  {skill}
                </span>
              )) : <span style={{ fontSize: '13px', color: '#94a3b8' }}>No skills found.</span>}
            </div>
          )}
        </div>

        <div className="ai-card" style={{ padding: '18px' }}>
          <h3 style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '15px', fontWeight: '700', color: '#67e8f9', marginBottom: '10px' }}>
            <ExternalLink size={16} /> Extracted Links
          </h3>
          {analysis.extractedLinks.length ? (
            <ul style={{ paddingLeft: '18px', fontSize: '13px', color: '#cbd5e1' }}>
              {analysis.extractedLinks.map((link) => (
                <li key={link.url} style={{ marginBottom: '7px', overflowWrap: 'anywhere' }}>
                  <a
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ color: '#67e8f9', textDecoration: 'underline' }}
                  >
                    {link.label}: {link.url}
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <div style={{ fontSize: '13px', color: '#94a3b8' }}>No links found.</div>
          )}
        </div>
      </div>

      <div className="ai-card" style={{ padding: '22px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '16px' }}>
          <Sparkles size={18} color="#67e8f9" />
          <h2 style={{ fontSize: '17px', fontWeight: '700', color: '#f8fafc' }}>
            AI Profile Assessment {runningAi && '(Analyzing with Gemini...)'}
          </h2>
        </div>

        <div className="analysis-assessment-grid">
          <div style={{ background: 'rgba(16, 185, 129, 0.12)', border: '1px solid rgba(16, 185, 129, 0.3)', borderRadius: '12px', padding: '14px' }}>
            <div style={{ fontWeight: '700', color: '#6ee7b7', fontSize: '14px', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <CheckCircle2 size={16} /> Key Strengths
            </div>
            <ul style={{ paddingLeft: '18px', fontSize: '13px', color: '#d1fae5' }}>
              {analysis.strengths.length
                ? analysis.strengths.map((item, i) => <li key={i} style={{ marginBottom: '4px' }}>{item}</li>)
                : <li>No assessment data available yet.</li>}
            </ul>
          </div>

          <div style={{ background: 'rgba(245, 158, 11, 0.12)', border: '1px solid rgba(245, 158, 11, 0.3)', borderRadius: '12px', padding: '14px' }}>
            <div style={{ fontWeight: '700', color: '#fbbf24', fontSize: '14px', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <AlertTriangle size={16} /> Missing Information
            </div>
            <ul style={{ paddingLeft: '18px', fontSize: '13px', color: '#fef3c7' }}>
              {analysis.missingInfo.length
                ? analysis.missingInfo.map((item, i) => <li key={i} style={{ marginBottom: '4px' }}>{item}</li>)
                : <li>No assessment data available yet.</li>}
            </ul>
          </div>

          <div style={{ background: 'rgba(99, 102, 241, 0.14)', border: '1px solid rgba(99, 102, 241, 0.35)', borderRadius: '12px', padding: '14px' }}>
            <div style={{ fontWeight: '700', color: '#a5b4fc', fontSize: '14px', marginBottom: '8px' }}>
              Suggested Role Categories
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
              {analysis.roleCategories.length
                ? analysis.roleCategories.map((role) => (
                    <span
                      key={role}
                      style={{
                        border: '1px solid rgba(129, 140, 248, 0.45)',
                        borderRadius: '999px',
                        background: 'rgba(99, 102, 241, 0.22)',
                        color: '#e0e7ff',
                        padding: '6px 11px',
                        fontSize: '13px',
                        fontWeight: '600',
                      }}
                    >
                      {role}
                    </span>
                  ))
                : <span style={{ fontSize: '13px', color: '#94a3b8' }}>No role suggestions available yet.</span>}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}