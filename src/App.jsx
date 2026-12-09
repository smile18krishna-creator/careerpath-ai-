import { useCallback, useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import Login from './pages/login';
import Layout from './components/Layout';
import Dashboard from './pages/Dashboard';
import ResumeUpload from './pages/ResumeUpload';
import Analysis from './pages/Analysis';
import Jobs from './pages/Jobs';
import Profile from './pages/Profile';
import Improve from './pages/Improve';
import Learning from './pages/Learning';
import Applications from './pages/Applications';
import { careerApi, clearUserDataCache, getCurrentUserId } from './services/api';

function ProtectedPage({ children, user, onLogout }) {
  if (!user) return <Navigate to="/login" replace />;
  return (
    <Layout user={user} onLogout={onLogout}>
      {children}
    </Layout>
  );
}

export default function App() {
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(() => {
    try {
      return Boolean(localStorage.getItem('careerpath_session_active'));
    } catch {
      return false;
    }
  });
  const [authError, setAuthError] = useState('');

  useEffect(() => {
    if (!authLoading) return undefined;

    let active = true;

    const restoreSession = async () => {
      try {
        const { data } = await careerApi.getCurrentUser();
        if (!active) return;

        const profile = data.user;
        const authenticatedUser = {
          id: profile.id,
          name: profile.full_name || profile.email.split('@')[0],
          email: profile.email,
          location: profile.location || '',
          provider: 'google',
        };
        localStorage.setItem('careerpath_session_active', '1');
        localStorage.setItem('careerpath_user', JSON.stringify(authenticatedUser));
        setUser(authenticatedUser);
      } catch (error) {
        if (!active) return;
        localStorage.removeItem('careerpath_session_active');
        localStorage.removeItem('careerpath_user');
        if (error.response?.status !== 401) {
          console.error('Failed to restore the authenticated session:', error);
          setAuthError('Could not verify your session. Check the backend connection and sign in again.');
        }
      } finally {
        if (active) setAuthLoading(false);
      }
    };

    void restoreSession();
    return () => {
      active = false;
    };
  }, [authLoading]);

  const handleLogout = () => {
    clearUserDataCache(user?.id || getCurrentUserId());
    careerApi.logout().catch(() => null).finally(() => {
      localStorage.removeItem('careerpath_session_active');
      localStorage.removeItem('careerpath_user');
      setUser(null);
    });
  };

  useEffect(() => {
    const handleUnauthorized = () => setUser(null);
    window.addEventListener('careerpath:unauthorized', handleUnauthorized);
    return () => window.removeEventListener('careerpath:unauthorized', handleUnauthorized);
  }, []);

  const handleLogin = useCallback((authenticatedUser) => {
    setAuthError('');
    setUser(authenticatedUser);
  }, []);

  return (
    <BrowserRouter>
      {authLoading ? (
        <div role="status" style={{ padding: '32px', color: '#b0bdcf' }}>Checking your session...</div>
      ) : (
        <Routes>
          <Route
            path="/login"
            element={user
              ? <Navigate to="/dashboard" replace />
              : <Login onLogin={handleLogin} authError={authError} />}
          />
          <Route path="/dashboard" element={<ProtectedPage user={user} onLogout={handleLogout}><Dashboard user={user} /></ProtectedPage>} />
          <Route path="/resume" element={<ProtectedPage user={user} onLogout={handleLogout}><ResumeUpload /></ProtectedPage>} />
          <Route path="/analysis" element={<ProtectedPage user={user} onLogout={handleLogout}><Analysis /></ProtectedPage>} />
          <Route path="/jobs" element={<ProtectedPage user={user} onLogout={handleLogout}><Jobs /></ProtectedPage>} />
          <Route path="/profile" element={<ProtectedPage user={user} onLogout={handleLogout}><Profile user={user} /></ProtectedPage>} />
          <Route path="/improve" element={<ProtectedPage user={user} onLogout={handleLogout}><Improve /></ProtectedPage>} />
          <Route path="/learning" element={<ProtectedPage user={user} onLogout={handleLogout}><Learning /></ProtectedPage>} />
          <Route path="/applications" element={<ProtectedPage user={user} onLogout={handleLogout}><Applications /></ProtectedPage>} />
          <Route path="*" element={<Navigate to={user ? '/dashboard' : '/login'} replace />} />
        </Routes>
      )}
    </BrowserRouter>
  );
}