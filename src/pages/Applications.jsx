import { useState, useEffect } from 'react';
import { ExternalLink, Plus } from 'lucide-react';
import {
  careerApi,
  getCurrentUserId,
  getUserCachedData,
  loadCachedApplications,
  loadCachedJobs,
  loadUserCachedData,
  setUserCachedData,
} from '../services/api';

const STATUS_OPTIONS = ['Saved', 'Applied', 'Interview', 'Rejected', 'Accepted'];

const STATUS_COLORS = {
  Saved: { bg: 'rgba(148, 163, 184, 0.16)', border: 'rgba(148, 163, 184, 0.35)', text: '#cbd5e1' },
  Applied: { bg: 'rgba(34, 211, 238, 0.16)', border: 'rgba(34, 211, 238, 0.4)', text: '#67e8f9' },
  Interview: { bg: 'rgba(99, 102, 241, 0.22)', border: 'rgba(129, 140, 248, 0.45)', text: '#a5b4fc' },
  Rejected: { bg: 'rgba(244, 114, 182, 0.16)', border: 'rgba(244, 114, 182, 0.35)', text: '#f9a8d4' },
  Accepted: { bg: 'rgba(16, 185, 129, 0.16)', border: 'rgba(16, 185, 129, 0.35)', text: '#6ee7b7' },
};

const formatStatusLabel = (status = '') => {
  const s = status.toLowerCase();
  return STATUS_OPTIONS.find((opt) => opt.toLowerCase() === s) || status;
};

const mapApplications = (appList, jobs) => {
  const jobsMap = new Map(jobs.map((job) => [job.id, job]));
  return appList.map((app) => {
    const job = app.job || jobsMap.get(app.job_id) || {};
    return {
      id: app.id,
      jobId: app.job_id,
      jobTitle: job.title || 'Job details unavailable',
      company: job.company || '',
      applyUrl: job.source_url || '',
      status: formatStatusLabel(app.status),
    };
  });
};

export default function Applications() {
  const userId = getCurrentUserId();
  const [initialApplications] = useState(() =>
    getUserCachedData(userId, 'applicationsPage'));
  const [applications, setApplications] = useState(() => initialApplications || []);
  const [loading, setLoading] = useState(() => !initialApplications);
  const [error, setError] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [company, setCompany] = useState('');
  const [applyUrl, setApplyUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Fetch saved applications + matching job details from backend
  useEffect(() => {
    const loadApplications = async () => {
      const cachedApplications = getUserCachedData(userId, 'applicationsPage');
      if (cachedApplications) {
        setApplications(cachedApplications);
        setLoading(false);
        return;
      }

      setLoading(true);
      setError('');
      try {
        const mapped = await loadUserCachedData(userId, 'applicationsPage', async () => {
          const [appList, jobs] = await Promise.all([
            loadCachedApplications(userId),
            loadCachedJobs(userId),
          ]);
          return mapApplications(appList, jobs);
        });

        if (!active) return;
        setApplications(mapped);
      } catch (err) {
        if (active) {
          setError(err.response?.data?.detail || 'Failed to load applications.');
          setApplications([]);
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    let active = true;
    void loadApplications();
    return () => {
      active = false;
    };
  }, [userId]);

  const handleStatusChange = async (id, newStatus) => {
    setError('');
    try {
      const { data: updatedApplication } = await careerApi.updateApplicationStatus(id, newStatus.toLowerCase());
      setApplications((current) => {
        const updated = current.map((app) =>
          app.id === id ? { ...app, status: formatStatusLabel(updatedApplication.status) } : app
        );
        setUserCachedData(userId, 'applicationsPage', updated);
        return updated;
      });
    } catch (err) {
      setError(err.response?.data?.detail || 'Failed to update status on server.');
    }
  };

  const handleAddApplication = async (e) => {
    e.preventDefault();
    if (!jobTitle.trim() || !company.trim()) return;

    setSubmitting(true);
    setError('');

    try {
      // 1. Create job record in backend first so it gets a valid job_id
      const { data: createdJob } = await careerApi.createJob({
        title: jobTitle.trim(),
        company: company.trim(),
        ...(applyUrl.trim() ? { source_url: applyUrl.trim() } : {}),
      });

      // 2. Save job to user's application tracker
      const { data: savedApp } = await careerApi.saveApplication(getCurrentUserId(), createdJob.id);

      const newRecord = {
        id: savedApp.id,
        jobId: createdJob.id,
        jobTitle: createdJob.title,
        company: createdJob.company,
        applyUrl: createdJob.source_url || '',
        status: formatStatusLabel(savedApp.status),
      };

      setApplications((prev) => {
        const updated = [newRecord, ...prev];
        setUserCachedData(userId, 'applicationsPage', updated);
        return updated;
      });
      setJobTitle('');
      setCompany('');
      setApplyUrl('');
    } catch (err) {
      setError(err.response?.data?.detail || 'Could not save application to backend.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ maxWidth: '940px' }}>
      <h1 style={{ fontSize: '24px', fontWeight: '700', color: '#f8fafc', marginBottom: '6px' }}>
        Application Tracker
      </h1>
      <p style={{ color: '#b0bdcf', marginBottom: '22px', fontSize: '14px' }}>
        {loading
          ? 'Loading tracked applications...'
          : 'Track saved jobs, access official application links, and update status (Saved, Applied, Interview, Rejected, Accepted).'}
      </p>

      {error && (
        <div style={{ marginBottom: '16px', padding: '12px 14px', background: 'rgba(239, 68, 68, 0.14)', border: '1px solid rgba(239, 68, 68, 0.35)', borderRadius: '10px', color: '#fca5a5', fontSize: '13px' }}>
          {error}
        </div>
      )}

      <form
        onSubmit={handleAddApplication}
        className="ai-card"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
          gap: '10px',
          padding: '16px',
          marginBottom: '20px',
        }}
      >
        <input
          type="text"
          placeholder="Job Title *"
          value={jobTitle}
          onChange={(e) => setJobTitle(e.target.value)}
          required
          className="ai-input"
        />
        <input
          type="text"
          placeholder="Company *"
          value={company}
          onChange={(e) => setCompany(e.target.value)}
          required
          className="ai-input"
        />
        <input
          type="url"
          placeholder="Official Application URL"
          value={applyUrl}
          onChange={(e) => setApplyUrl(e.target.value)}
          className="ai-input"
        />
        <button type="submit" disabled={submitting} className="ai-btn-primary">
          <Plus size={16} /> {submitting ? 'Saving...' : 'Add Record'}
        </button>
      </form>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {applications.map((app) => {
          const badge = STATUS_COLORS[app.status] || STATUS_COLORS.Saved;
          return (
            <div
              key={app.id}
              className="ai-card"
              style={{
                padding: '18px 20px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '12px',
              }}
            >
              <div>
                <div style={{ fontSize: '16px', fontWeight: '700', color: '#f8fafc' }}>{app.jobTitle}</div>
                {app.company && <div style={{ fontSize: '13px', color: '#b0bdcf', marginTop: '3px' }}>{app.company}</div>}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                {app.applyUrl && (
                  <a
                    href={app.applyUrl}
                    target="_blank"
                    rel="noreferrer"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      fontSize: '13px',
                      color: '#67e8f9',
                      textDecoration: 'none',
                      fontWeight: '600',
                    }}
                  >
                    Official Link <ExternalLink size={14} />
                  </a>
                )}

                <select
                  value={app.status}
                  onChange={(e) => handleStatusChange(app.id, e.target.value)}
                  style={{
                    padding: '7px 12px',
                    borderRadius: '10px',
                    border: `1px solid ${badge.border}`,
                    background: badge.bg,
                    color: badge.text,
                    fontWeight: '700',
                    fontSize: '13px',
                    cursor: 'pointer',
                    outline: 'none',
                  }}
                >
                  {STATUS_OPTIONS.map((status) => (
                    <option key={status} value={status} style={{ background: '#0f172a', color: '#f8fafc' }}>
                      {status}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          );
        })}
        {!loading && !error && applications.length === 0 && (
          <div className="ai-card" style={{ padding: '20px', color: '#b0bdcf', fontSize: '14px' }}>
            No applications tracked yet. Save a job or add an application to get started.
          </div>
        )}
      </div>
    </div>
  );
}