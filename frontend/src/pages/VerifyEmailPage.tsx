import React, { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import AuthShell from '../components/AuthShell';
import { useAuth } from '../context/AuthContext';
import apiClient from '../services/apiClient';
import { getApiErrorMessage } from '../utils/apiError';

type VerificationState = 'verifying' | 'success' | 'error';

/**
 * Landing page for the link in the verification email. The token is consumed through
 * the API and immediately stripped from the address bar, so it cannot leak through a
 * Referer header or the browser history. Living in the SPA (rather than pointing the
 * email straight at the API) also keeps mail scanners that prefetch links from
 * consuming a single-use token before the user clicks it.
 */
const VerifyEmailPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const { resendVerification } = useAuth();

  // Captured once on mount: the effect below removes the token from the URL.
  const tokenInUrl = searchParams.get('token');
  const tokenRef = useRef(tokenInUrl);
  const verificationStartedRef = useRef(false);
  const [state, setState] = useState<VerificationState>(tokenInUrl ? 'verifying' : 'error');
  const [message, setMessage] = useState(tokenInUrl
    ? 'One moment while we confirm your link.'
    : 'This link is missing its verification token. Request a new email below.');
  const [email, setEmail] = useState('');
  const [resendNotice, setResendNotice] = useState('');
  const [resending, setResending] = useState(false);

  useEffect(() => {
    const token = tokenRef.current;

    if (!token) return;

    // React StrictMode re-runs effects in development. Verification is a
    // single-use server operation, so never submit the same token twice.
    if (verificationStartedRef.current) {
      return;
    }
    verificationStartedRef.current = true;

    apiClient
      .get('/auth/verify-email', { params: { token } })
      .then(response => {
        setState('success');
        setMessage(response.data?.message ?? 'Email verified. You can now sign in.');
        setSearchParams({}, { replace: true });
      })
      .catch(error => {
        setState('error');
        setMessage(getApiErrorMessage(error, 'This verification link is invalid or has expired.'));
        setSearchParams({}, { replace: true });
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleResend = async (event: React.FormEvent) => {
    event.preventDefault();
    if (resending) return;
    setResending(true);
    setResendNotice('');
    try {
      setResendNotice(await resendVerification(email.trim()));
    } catch (error) {
      setResendNotice(getApiErrorMessage(error, 'Could not send the verification email.'));
    } finally {
      setResending(false);
    }
  };

  const title = state === 'verifying' ? 'Verifying your email…'
    : state === 'success' ? 'Email verified' : 'Verification failed';
  return (
    <AuthShell recovery>
      <div className="auth-content">
        <header className={`auth-heading auth-verification auth-verification-${state}`} aria-live="polite" aria-atomic="true">
          <span className="auth-state-icon" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              {state === 'success'
                ? <path d="m5 12 4 4L19 6" />
                : <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m4 7 8 6 8-6" /></>}
            </svg>
          </span>
          <h1>
            {state === 'verifying' && <span className="spinner spinner-sm" aria-hidden="true" />}
            {title}
          </h1>
          <p>{message}</p>
        </header>
        {state === 'success' && (
          <Link className="auth-submit view-enter" to="/auth?mode=login">Sign in</Link>
        )}
        {state === 'error' && (
          <form className="auth-form view-enter" onSubmit={handleResend}>
            <div className="form-field">
              <input
                id="resend-email"
                name="email"
                type="email"
                autoComplete="email"
                spellCheck={false}
                required
                value={email}
                onChange={event => setEmail(event.target.value)}
              />
              <label htmlFor="resend-email">Email</label>
            </div>

            {resendNotice && <div className="auth-notice" role="status">{resendNotice}</div>}

            <button
              type="submit"
              className="auth-submit"
              disabled={resending}
              aria-busy={resending}
            >
              {resending ? (
                <>
                  <span className="spinner spinner-sm" aria-hidden="true" />
                  <span>Sending…</span>
                </>
              ) : (
                'Send a new link'
              )}
            </button>
          </form>
        )}

        {state !== 'success' && (
          <div className="auth-footer">
            <Link className="auth-footer-link" to="/auth?mode=login">Back to sign in</Link>
          </div>
        )}
      </div>
    </AuthShell>
  );
};

export default VerifyEmailPage;
