import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import careerPathLogo from '../assets/careerpath-logo.png';
import { careerApi } from '../services/api';

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || '';
const GOOGLE_STATE_KEY = '__careerpathGsiState';

export default function Login({ onLogin, authError = '' }) {
  const navigate = useNavigate();
  const googleBtnRef = useRef(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(
    GOOGLE_CLIENT_ID ? '' : 'Missing VITE_GOOGLE_CLIENT_ID in frontend .env file.',
  );
  const [gsiReady, setGsiReady] = useState(false);

  useEffect(() => {
    if (!GOOGLE_CLIENT_ID) return;

    const handleCredentialResponse = async (response) => {
      if (!response?.credential) {
        setError('Google did not return a valid credential.');
        return;
      }

      setLoading(true);
      setError('');

      try {
        const { data } = await careerApi.googleSignIn(response.credential);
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
        onLogin(authenticatedUser);
        navigate('/dashboard');
      } catch (err) {
        const detail = err.response?.data?.detail || 'Google sign-in verification failed on server.';
        setError(typeof detail === 'string' ? detail : JSON.stringify(detail));
      } finally {
        setLoading(false);
      }
    };

    const googleState = window[GOOGLE_STATE_KEY] || {
      initializedClientId: null,
      credentialHandler: null,
    };
    window[GOOGLE_STATE_KEY] = googleState;
    googleState.credentialHandler = handleCredentialResponse;

    const initGoogleGSI = () => {
      if (!window.google?.accounts?.id) return false;

      if (googleState.initializedClientId !== GOOGLE_CLIENT_ID) {
        window.google.accounts.id.initialize({
          client_id: GOOGLE_CLIENT_ID,
          callback: (response) => window[GOOGLE_STATE_KEY]?.credentialHandler?.(response),
        });
        googleState.initializedClientId = GOOGLE_CLIENT_ID;
      }

      if (googleBtnRef.current && googleBtnRef.current.dataset.gsiRendered !== 'true') {
        window.google.accounts.id.renderButton(googleBtnRef.current, {
          theme: 'filled_black',
          size: 'large',
          shape: 'pill',
          width: 320,
          text: 'signin_with',
        });
        googleBtnRef.current.dataset.gsiRendered = 'true';
      }

      setGsiReady(true);
      return true;
    };

    if (!initGoogleGSI()) {
      const interval = setInterval(() => {
        if (initGoogleGSI()) clearInterval(interval);
      }, 250);
      return () => clearInterval(interval);
    }
  }, [navigate, onLogin]);

  const handleFallbackClick = () => {
    if (window.google?.accounts?.id && GOOGLE_CLIENT_ID) {
      window.google.accounts.id.prompt();
    } else {
      setError('Google Sign-In is still loading or VITE_GOOGLE_CLIENT_ID is not set.');
    }
  };

  return (
    <div
      style={{
        position: 'relative',
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '20px',
        overflow: 'hidden',
        background: '#030a0c',
      }}
    >
      <video
        autoPlay
        loop
        muted
        playsInline
        preload="auto"
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          objectPosition: 'center',
          zIndex: 0,
          pointerEvents: 'none',
        }}
      >
        <source src="/login-background.mp4" type="video/mp4" />
      </video>

      <div
        className="ai-card login-card"
        style={{
          position: 'relative',
          zIndex: 1,
          width: '100%',
          maxWidth: '410px',
          padding: '40px 32px',
          textAlign: 'center',
          backdropFilter: 'none',
          borderRadius: '20px',
        }}
      >
        <img
          src={careerPathLogo}
          alt="CareerPath AI logo"
          style={{
            width: '54px',
            height: '54px',
            margin: '0 auto 18px',
            borderRadius: '14px',
            objectFit: 'cover',
            boxShadow: '0 0 24px rgba(139, 171, 176, 0.28)',
          }}
        />

        <h1 style={{ fontSize: '26px', fontWeight: '700', color: '#f8fafc', marginBottom: '8px' }}>
          CareerPath AI
        </h1>
        <p style={{ fontSize: '14px', color: '#d1dfe1', marginBottom: '26px', lineHeight: 1.5 }}>
          Sign in with your Google account to launch your AI career workspace
        </p>

        {/* Official Google Identity Button Container */}
        <div
          ref={googleBtnRef}
          style={{
            display: gsiReady ? 'flex' : 'none',
            justifyContent: 'center',
            marginBottom: '12px',
          }}
        />

        {/* Custom Styled Button (Shown while GSI loads or as backup trigger) */}
        {!gsiReady && (
          <button
            className="login-google-button"
            type="button"
            onClick={handleFallbackClick}
            disabled={loading}
            style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '12px',
              padding: '13px 18px',
              color: '#eaf2f2',
              borderRadius: '12px',
              fontSize: '15px',
              fontWeight: '600',
              cursor: 'pointer',
            }}
          >
            <svg width="20" height="20" viewBox="0 0 48 48">
              <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
              <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
              <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
              <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
            </svg>
            <span>{loading ? 'Signing in...' : 'Continue with Google'}</span>
          </button>
        )}

        {import.meta.env.DEV && GOOGLE_CLIENT_ID && (
          <p style={{ marginTop: '12px', color: '#94a3b8', fontSize: '11px' }}>
            Google OAuth must authorize this origin:{' '}
            <code>{window.location.origin}</code>
          </p>
        )}

        {loading && (
          <div style={{ marginTop: '12px', fontSize: '13px', color: '#67e8f9' }}>
            Verifying Google account with server...
          </div>
        )}

        {(authError || error) && (
          <div
            style={{
              marginTop: '14px',
              padding: '10px 12px',
              background: 'rgba(239, 68, 68, 0.16)',
              border: '1px solid rgba(239, 68, 68, 0.4)',
              borderRadius: '10px',
              color: '#fca5a5',
              fontSize: '12px',
            }}
          >
            {authError || error}
          </div>
        )}
      </div>
    </div>
  );
}