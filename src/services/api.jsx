import axios from 'axios';
import {
  clearUserDataCache,
  getStoredResumeMetadata,
  getUserCachedData,
  hasUserCachedData,
  invalidateUserDataCache,
  loadUserCachedData,
  setStoredResumeMetadata,
  setUserCachedData,
} from '../utils/userDataCache';
import { supabaseStorage } from './supabase';

const configuredApiUrl = import.meta.env.VITE_API_URL?.trim();
const API_BASE_URL = configuredApiUrl || (import.meta.env.DEV ? 'http://localhost:8000' : '');

if (import.meta.env.PROD && !configuredApiUrl) {
  console.error('VITE_API_URL must point to the deployed API in production.');
}

export const api = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
  headers: { 'Content-Type': 'application/json' },
});

api.interceptors.request.use(async (config) => {
  if (!config.url?.startsWith('/api/users/me/skills') || !supabaseStorage) return config;

  try {
    const { data, error } = await supabaseStorage.auth.getSession();
    if (error) {
      console.warn('Could not read the active Supabase session token:', error.message);
    } else if (data.session?.access_token) {
      config.headers.Authorization = `Bearer ${data.session.access_token}`;
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn('Could not read the active Supabase session token; using the session cookie:', message);
  }

  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401 && error.config?.url !== '/api/users/google') {
      clearUserDataCache(getCurrentUserId());
      localStorage.removeItem('careerpath_session_active');
      localStorage.removeItem('careerpath_user');
      window.dispatchEvent(new Event('careerpath:unauthorized'));
    }
    return Promise.reject(error);
  },
);

export const getCurrentUserId = () => {
  try {
    const saved = JSON.parse(localStorage.getItem('careerpath_user') || '{}');
    return saved.id || null;
  } catch {
    return null;
  }
};

const currentUserId = () => {
  const userId = getCurrentUserId();
  if (!userId) throw new Error('Sign in before making this request.');
  return userId;
};

export const careerApi = {
  // 1. Users & Skills (users.py & user_skills.py)
  googleSignIn: (idToken) => api.post('/api/users/google', { id_token: idToken }),
  getCurrentUser: () => api.get('/api/users/me'),
  logout: () => api.post('/api/users/logout'),
  getUserSkills: () => api.get('/api/users/me/skills'),
  addUserSkill: async (skillName) => {
    const response = await api.post('/api/users/me/skills', { skill_name: skillName });
    invalidateSkillDependentData(response.data.user_id);
    return response;
  },
  removeUserSkill: async (skillId) => {
    const response = await api.delete(`/api/users/me/skills/${skillId}`);
    invalidateSkillDependentData(response.data.user_id);
    return response;
  },

  // 2. Resume Upload & Parsing (resumes.py)
  createResumeUploadUrl: (payload) => api.post('/api/resumes/prepare-upload', payload),
  completeResumeUpload: async (payload) => {
    const response = await api.post('/api/resumes/complete-upload', payload);
    invalidateResumeDependentData(currentUserId());
    return response;
  },
  uploadResume: async (formData) => {
    const response = await api.post('/api/resumes/upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    invalidateResumeDependentData(currentUserId());
    return response;
  },
  getUserResumes: () => api.get(`/api/resumes/user/${currentUserId()}`),
  analyzeResume: async (resumeId) => {
    const response = await api.get(`/api/resumes/${resumeId}/analyze`);
    invalidateResumeDependentData(currentUserId());
    return response;
  },
  getResumeAnalysis: (resumeId) => api.get(`/api/resumes/${resumeId}/analysis`),
  saveResumeSkills: async (resumeId) => {
    const response = await api.post(`/api/resumes/${resumeId}/save-skills`);
    invalidateSkillDependentData(currentUserId());
    return response;
  },

  // 3. Gemini AI Resume Analysis & Fix My Resume (ai_resume.py & resume_analysis.py)
  analyzeResumeWithAI: async (resumeId, targetRole = null) => {
    const response = await api.post(`/api/ai-resume/${resumeId}/analyze`, null, {
      params: targetRole ? { target_role: targetRole } : {},
    });
    invalidateUserDataCache(currentUserId(), ['resumeAnalysis', 'resumeFixes', 'dashboard']);
    return response;
  },
  getAiResumeAnalysis: (resumeId) => api.get(`/api/ai-resume/${resumeId}/analysis`),
  compareResumeWithJob: (resumeId, jobId) =>
    api.get(`/api/resume-analysis/${resumeId}/${jobId}`),

  // 4. Jobs & Matching (jobs.py & job_matching.py)
  getJobs: (params) => api.get('/api/jobs/', { params }),
  createJob: async (payload) => {
    const response = await api.post('/api/jobs/', payload);
    invalidateUserDataCache(currentUserId(), ['jobs', 'jobsPage', 'jobMatches', 'dashboard', 'learning:*', 'skillGap:*']);
    return response;
  },
  addJobSkill: async (jobId, skillName) => {
    const response = await api.post(`/api/jobs/${jobId}/skills`, { skill_name: skillName });
    invalidateUserDataCache(currentUserId(), [
      'jobs',
      'jobsPage',
      'jobMatches',
      'dashboard',
      'learning:*',
      'skillGap:*',
    ]);
    return response;
  },
  getJobMatches: () => api.get(`/api/matching/${currentUserId()}`),
  matchJob: (userId, jobId) => {
    const resolvedJobId = jobId !== undefined ? jobId : userId;
    return api.get(`/api/matching/${currentUserId()}/${resolvedJobId}`);
  },

  // 5. Skill Gap & Learning Recommendations (skill_gap.py & learning_recommendations.py)
  getSkillGap: (userId, jobId) => {
    const resolvedJobId = jobId !== undefined ? jobId : userId;
    return api.get(`/api/skill-gap/${currentUserId()}/${resolvedJobId}`);
  },
  getLearningRecommendations: (userId, jobId) => {
    const resolvedJobId = jobId !== undefined ? jobId : userId;
    return api.get(`/api/learning/${currentUserId()}/${resolvedJobId}`);
  },

  // 6. Application Tracking (applications.py)
  getUserApplications: () => api.get(`/api/applications/user/${currentUserId()}`),
  saveApplication: async (userId, jobId, notes = '') => {
    const resolvedUserId = currentUserId();
    const resolvedJobId = typeof jobId === 'number' ? jobId : userId;
    const resolvedNotes = typeof jobId === 'number' ? notes : jobId || '';
    const response = await api.post(`/api/applications/${resolvedUserId}/${resolvedJobId}`, {
      notes: resolvedNotes,
    });
    invalidateApplicationDependentData(resolvedUserId);
    return response;
  },
  updateApplicationStatus: async (applicationId, status) => {
    const response = await api.patch(`/api/applications/${applicationId}/status`, { status });
    invalidateApplicationDependentData(currentUserId());
    return response;
  },

  // 7. GitHub Profile Analyzer (github.py)
  analyzeGithub: (username) => api.get(`/api/github/${encodeURIComponent(username)}`),
};

const invalidateApplicationDependentData = (userId) =>
  invalidateUserDataCache(userId, ['applications', 'applicationsPage', 'dashboard']);

const invalidateSkillDependentData = (userId) =>
  invalidateUserDataCache(userId, [
    'profileSkills',
    'resumeAnalysis',
    'resumeFixes',
    'jobsPage',
    'jobMatches',
    'dashboard',
    'skillGap:*',
    'learning:*',
  ]);

const invalidateResumeDependentData = (userId) =>
  invalidateUserDataCache(userId, [
    'activeResumeMetadata',
    'resumeAnalysis',
    'resumeFixes',
    'dashboard',
    'jobsPage',
    'jobMatches',
    'skillGap:*',
    'learning:*',
  ]);

export const loadLatestResumeMetadata = (userId) =>
  loadUserCachedData(userId, 'activeResumeMetadata', async () => {
    try {
      const { data } = await careerApi.getUserResumes(userId);
      const resumes = data?.resumes || [];
      const latestResume = resumes[resumes.length - 1] || null;
      setStoredResumeMetadata(userId, latestResume);
      return latestResume;
    } catch (error) {
      const fallback = getStoredResumeMetadata(userId);
      if (!fallback) throw error;
      console.warn('Using locally cached resume metadata because the API request failed.', error);
      return fallback;
    }
  });

export const loadLatestResumeAnalysis = (userId) =>
  loadUserCachedData(userId, 'resumeAnalysis', async () => {
    const resume = await loadLatestResumeMetadata(userId);
    if (!resume?.resume_id) return { resume: null, analysis: {} };

    const { data } = await careerApi.getResumeAnalysis(resume.resume_id);
    return {
      resume,
      analysis: data?.analysis || {},
    };
  });

export const loadCachedJobs = (userId) =>
  loadUserCachedData(userId, 'jobs', async () => {
    const { data } = await careerApi.getJobs();
    return Array.isArray(data) ? data : [];
  });

export const loadCachedJobMatches = (userId) =>
  loadUserCachedData(userId, 'jobMatches', async () => {
    const { data } = await careerApi.getJobMatches();
    return Array.isArray(data) ? data : [];
  });

export const loadCachedApplications = (userId) =>
  loadUserCachedData(userId, 'applications', async () => {
    const { data } = await careerApi.getUserApplications(userId);
    return Array.isArray(data) ? data : [];
  });

export const loadCachedSkillGap = (userId, jobId) =>
  loadUserCachedData(userId, `skillGap:${jobId}`, async () => {
    const { data } = await careerApi.getSkillGap(userId, jobId);
    return data;
  });

export const loadCachedLearningRecommendations = (userId, jobId) =>
  loadUserCachedData(userId, `learning:${jobId}`, async () => {
    const { data } = await careerApi.getLearningRecommendations(userId, jobId);
    return data;
  });

export const loadCachedProfileSkills = (userId) =>
  loadUserCachedData(userId, 'profileSkills', async () => {
    const { data } = await careerApi.getUserSkills();
    if (String(data?.user_id) !== String(userId)) {
      throw new Error('Authenticated user does not match the active profile. Sign in again.');
    }
    return Array.isArray(data.skills) ? data.skills : [];
  });

export const loadCachedGithubProfile = (userId, username) =>
  loadUserCachedData(userId, `githubProfile:${username.trim().toLowerCase()}`, async () => {
    const { data } = await careerApi.analyzeGithub(username);
    return data;
  });

export const loadCachedResumeFixes = (userId) =>
  loadUserCachedData(userId, 'resumeFixes', async () => {
    const resume = await loadLatestResumeMetadata(userId);
    if (!resume?.resume_id) return { resume: null, aiAnalysis: null };

    try {
      const { data } = await careerApi.getAiResumeAnalysis(resume.resume_id);
      return { resume, aiAnalysis: data?.ai_analysis || null };
    } catch (error) {
      if (error.response?.status === 404) return { resume, aiAnalysis: null };
      throw error;
    }
  });

export {
  clearUserDataCache,
  getStoredResumeMetadata,
  getUserCachedData,
  hasUserCachedData,
  invalidateUserDataCache,
  loadUserCachedData,
  setStoredResumeMetadata,
  setUserCachedData,
};