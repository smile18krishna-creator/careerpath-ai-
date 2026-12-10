import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BadgeCheck,
  Briefcase,
  CheckCircle2,
  Edit3,
  ExternalLink,
  FolderKanban,
  GraduationCap,
  RefreshCw,
  Save,
  Sparkles,
  UserRound,
  Wrench,
} from 'lucide-react';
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
  profileLinks: [],
  certificateLinks: [],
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

function AnalysisLinksCard({ title, icon: Icon, links, emptyText, actionLabel }) {
  return (
    <article className="ai-card analysis-info-card">
      <h2 className="analysis-card-title">
        <Icon size={16} aria-hidden="true" />
        {title}
      </h2>
      {links.length ? (
        <ul className="analysis-link-list">
          {links.map((link) => (
            <li className="analysis-link-row" key={link.url}>
              <div className="analysis-link-copy">
                <strong>{link.label}</strong>
                <span>{link.url}</span>
              </div>
              <a
                className="analysis-link-button"
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`${actionLabel}: ${link.label}`}
              >
                {actionLabel} <ExternalLink size={12} aria-hidden="true" />
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p className="analysis-empty">{emptyText}</p>
      )}
    </article>
  );
}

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
      } catch (loadError) {
        if (active) setError(loadError.response?.data?.detail || 'Could not fetch saved resume analysis.');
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
    } catch (requestError) {
      setError(
        requestError.response?.data?.detail
          || 'Gemini AI analysis failed. Check GEMINI_API_KEY in backend/.env.',
      );
    } finally {
      setRunningAi(false);
    }
  };

  const handleSaveCorrections = async () => {
    const updatedCandidate = {
      ...candidate,
      skills: skillsText.split(',').map((skill) => skill.trim()).filter(Boolean),
      projects: projectsText.split(',').map((project) => project.trim()).filter(Boolean),
    };
    setCandidate(updatedCandidate);
    setEditing(false);

    if (resumeId) await handleRunGeminiAI();
  };

  return (
    <section className="analysis-page">
      <header className="analysis-header">
        <div>
          <h1>Resume Analysis</h1>
          <p>
            {loading
              ? 'Loading extracted resume data...'
              : `Review your extracted resume details${resumeId ? ` · Resume #${resumeId}` : ''}.`}
          </p>
        </div>
        <div className="analysis-header-actions">
          <button type="button" onClick={handleRunGeminiAI} disabled={runningAi} className="ai-btn-primary">
            <RefreshCw size={15} className={runningAi ? 'analysis-spinning' : ''} />
            {runningAi ? 'Running Gemini AI...' : 'Run Gemini AI Analysis'}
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
      </header>

      {error && <div className="analysis-error" role="alert">{error}</div>}

      <div className="analysis-dashboard-grid">
        <article className="ai-card analysis-info-card">
          <h2 className="analysis-card-title"><GraduationCap size={16} /> Education</h2>
          {candidate.education.length ? candidate.education.map((education, index) => (
            <div className="analysis-entry" key={`${education.degree}-${index}`}>
              <strong>{education.degree || 'Education'}</strong>
              {(education.institution || education.year) && (
                <span>{[education.institution, education.year].filter(Boolean).join(' · ')}</span>
              )}
            </div>
          )) : <p className="analysis-empty">No education details found.</p>}
        </article>

        <article className="ai-card analysis-info-card">
          <h2 className="analysis-card-title"><Briefcase size={16} /> Experience & Certifications</h2>
          {candidate.experience.length ? candidate.experience.map((experience, index) => (
            <div className="analysis-entry" key={`${experience.role}-${index}`}>
              <strong>{experience.role || 'Experience'}</strong>
              {(experience.company || experience.duration) && (
                <span>{[experience.company, experience.duration].filter(Boolean).join(' · ')}</span>
              )}
            </div>
          )) : <p className="analysis-empty">No experience details found.</p>}
          <h3 className="analysis-subheading">Certifications</h3>
          {candidate.certifications.length ? (
            <ul className="analysis-plain-list">
              {candidate.certifications.map((certification, index) => (
                <li key={`${certification}-${index}`}>{certification}</li>
              ))}
            </ul>
          ) : <p className="analysis-empty">No certifications found.</p>}
        </article>

        <article className="ai-card analysis-info-card">
          <h2 className="analysis-card-title"><FolderKanban size={16} /> Projects</h2>
          {editing ? (
            <textarea
              rows={4}
              aria-label="Edit project names"
              value={projectsText}
              onChange={(event) => setProjectsText(event.target.value)}
              className="ai-input"
            />
          ) : candidate.projects.length ? (
            <ul className="analysis-project-list">
              {candidate.projects.map((projectName, index) => {
                const project = analysis.projects.find(
                  (item) => item.name.toLowerCase() === String(projectName).toLowerCase(),
                );
                return (
                  <li key={`${projectName}-${index}`}>
                    <span>{projectName}</span>
                    <div className="analysis-project-links">
                      {project?.links.map((link) => (
                        <a
                          key={link.url}
                          href={link.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="analysis-link-button"
                        >
                          {link.label} <ExternalLink size={12} />
                        </a>
                      ))}
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : <p className="analysis-empty">No projects found.</p>}
        </article>

        <article className="ai-card analysis-info-card">
          <h2 className="analysis-card-title"><Wrench size={16} /> Extracted Skills</h2>
          {editing ? (
            <textarea
              rows={4}
              aria-label="Edit extracted skills"
              value={skillsText}
              onChange={(event) => setSkillsText(event.target.value)}
              className="ai-input"
            />
          ) : candidate.skills.length ? (
            <div className="analysis-skill-list">
              {candidate.skills.map((skill, index) => (
                <span className="analysis-skill-chip" key={`${skill}-${index}`}>{skill}</span>
              ))}
            </div>
          ) : <p className="analysis-empty">No skills found.</p>}
        </article>

        <AnalysisLinksCard
          title="Profile Links"
          icon={UserRound}
          links={analysis.profileLinks}
          emptyText="No profile links found."
          actionLabel="Visit"
        />

        <AnalysisLinksCard
          title="Verified Certificate Links"
          icon={BadgeCheck}
          links={analysis.certificateLinks}
          emptyText="No certificate verification links found."
          actionLabel="Verify"
        />

        <article className="ai-card analysis-info-card analysis-assessment-card">
          <div className="analysis-assessment-header">
            <h2 className="analysis-card-title"><Sparkles size={16} /> AI Profile Assessment</h2>
            <span className="analysis-ats-badge">
              ATS {analysis.atsScore === null ? '—' : `${analysis.atsScore}/100`}
            </span>
          </div>
          <div className="analysis-assessment-grid">
            <section className="analysis-assessment-panel strengths-panel">
              <h3><CheckCircle2 size={14} /> Key Strengths</h3>
              <ul>
                {analysis.strengths.length
                  ? analysis.strengths.map((strength, index) => <li key={`${strength}-${index}`}>{strength}</li>)
                  : <li>No assessment data available yet.</li>}
              </ul>
            </section>
            <section className="analysis-assessment-panel missing-panel">
              <h3><AlertTriangle size={14} /> Missing Information</h3>
              <ul>
                {analysis.missingInfo.length
                  ? analysis.missingInfo.map((item, index) => <li key={`${item}-${index}`}>{item}</li>)
                  : <li>No missing information identified.</li>}
              </ul>
            </section>
          </div>
          <div className="analysis-ats-details">
            <div className="analysis-ats-track" role="progressbar" aria-label="Estimated ATS readiness score" aria-valuemin={0} aria-valuemax={100} aria-valuenow={analysis.atsScore ?? undefined}>
              <div style={{ width: `${analysis.atsScore ?? 0}%` }} />
            </div>
            <p>Estimated resume readiness—not a guarantee of ranking by an applicant tracking system.</p>
            {analysis.atsScoreBreakdown.length > 0 && (
              <ul>
                {analysis.atsScoreBreakdown.map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}
              </ul>
            )}
          </div>
        </article>

        <article className="ai-card analysis-info-card analysis-roles-card">
          <h2 className="analysis-card-title"><UserRound size={16} /> Suggested Roles</h2>
          {analysis.roleCategories.length ? (
            <div className="analysis-role-list">
              {analysis.roleCategories.map((role) => <span key={role}>{role}</span>)}
            </div>
          ) : <p className="analysis-empty">No role suggestions available yet.</p>}
        </article>
      </div>
    </section>
  );
}
