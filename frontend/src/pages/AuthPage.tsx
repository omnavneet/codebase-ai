import React, { useState, useEffect, useRef } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import AuthShell from '../components/AuthShell';
import { useAuth } from '../context/AuthContext';
import { getApiErrorMessage } from '../utils/apiError';

/**
 * Shape check only. Anything stricter rejects addresses that are actually
 * deliverable, and the backend is the authority on whether one exists.
 */
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;


const AuthPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { login, register, resendVerification, isAuthenticated } = useAuth();
  
  const isLoginActive = searchParams.get('mode') !== 'register';
  const headingRef = useRef<HTMLHeadingElement>(null);
  
  // Login State
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  
  // Register State
  const [registerEmail, setRegisterEmail] = useState('');
  const [registerPassword, setRegisterPassword] = useState('');
  const [registerConfirm, setRegisterConfirm] = useState('');
  const [registerError, setRegisterError] = useState('');

  // Set once registration succeeds: the account exists but is not usable yet, so the
  // form is replaced by a "check your email" panel with a resend action.
  const [verificationEmail, setVerificationEmail] = useState('');
  const [resendNotice, setResendNotice] = useState<{ email: string; message: string } | null>(null);
  const [resending, setResending] = useState(false);

  /**
   * Which submit is currently in flight. Drives the button's loading state and
   * blocks double submissions. Note this is deliberately NOT `useAuth().loading`
   * — that flag only covers restoring an existing session, so reusing it left
   * the submit button live and silent during a login request.
   */
  const [submitting, setSubmitting] = useState<'login' | 'register' | null>(null);

  // Field-level validation lives apart from the form-level error so each
  // message can be attached to the input that produced it.
  const [loginFieldErrors, setLoginFieldErrors] = useState<{
    email?: string;
    password?: string;
  }>({});
  const [registerFieldErrors, setRegisterFieldErrors] = useState<{
    email?: string;
    password?: string;
    confirm?: string;
  }>({});

  const awaitingVerification = !isLoginActive && Boolean(verificationEmail);
  const title = awaitingVerification ? 'Check your email' : isLoginActive ? 'Sign in' : 'Create your account';
  const previousTitle = useRef(title);

  useEffect(() => {
    if (isAuthenticated) {
      navigate('/dashboard', { replace: true });
    }
  }, [isAuthenticated, navigate]);

  useEffect(() => {
    if (previousTitle.current === title) return;
    previousTitle.current = title;
    headingRef.current?.focus();
  }, [title]);

  const handleLogin = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submitting) return;

    const nextErrors = {
      email: EMAIL_PATTERN.test(loginEmail.trim())
        ? undefined
        : 'Enter a valid email address.',
      password: loginPassword ? undefined : 'Enter your password.',
    };
    setLoginFieldErrors(nextErrors);
    setLoginError('');
    if (nextErrors.email || nextErrors.password) {
      e.currentTarget.querySelector<HTMLInputElement>(nextErrors.email ? '#login-email' : '#login-password')?.focus();
      return;
    }

    setSubmitting('login');
    try {
      await login(loginEmail.trim(), loginPassword);
      // Success keeps the button in its loading state: the redirect above
      // unmounts this page, so clearing it here would only cause a flash.
    } catch (err) {
      setLoginError(
        getApiErrorMessage(err, 'Sign in failed. Check your email and password.'),
      );
      setSubmitting(null);
    }
  };

  const handleRegister = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submitting) return;

    const nextErrors = {
      email: EMAIL_PATTERN.test(registerEmail.trim())
        ? undefined
        : 'Enter a valid email address.',
      password: registerPassword.length >= 8 && registerPassword.length <= 72
        ? undefined
        : 'Enter a password between 8 and 72 characters.',
      confirm:
        registerPassword === registerConfirm
          ? undefined
          : 'Passwords do not match.',
    };
    setRegisterFieldErrors(nextErrors);
    setRegisterError('');
    const firstError = Object.entries(nextErrors).find(([, message]) => message)?.[0];
    if (firstError) {
      e.currentTarget.querySelector<HTMLInputElement>(`#register-${firstError}`)?.focus();
      return;
    }

    setSubmitting('register');
    try {
      const result = await register(registerEmail.trim(), registerPassword);
      // No session yet: the account becomes usable once the emailed link is opened.
      setVerificationEmail(result.email);
      setLoginEmail(result.email);
      setRegisterPassword('');
      setRegisterConfirm('');
      setResendNotice(null);
    } catch (err) {
      setRegisterError(
        getApiErrorMessage(err, 'Could not create your account.'),
      );
    } finally {
      setSubmitting(null);
    }
  };

  const handleResendVerification = async (email: string) => {
    setResending(true);
    setResendNotice(null);
    try {
      setResendNotice({ email, message: await resendVerification(email) });
    } catch (err) {
      setResendNotice({ email, message: getApiErrorMessage(err, 'Could not send the verification email.') });
    } finally {
      setResending(false);
    }
  };

  // A 403 on login means the credentials were right but the address is unverified.
  const loginNeedsVerification = loginError.toLowerCase().includes('verification');

  return (
    <AuthShell>
      <div className="auth-content view-enter" key={title}>
        <header className="auth-heading">
          <h1 ref={headingRef} tabIndex={-1} aria-describedby="auth-description">{title}</h1>
          <p id="auth-description">
            {awaitingVerification ? (
              <>Open the verification link sent to <strong>{verificationEmail}</strong> within 24 hours to activate your account.</>
            ) : isLoginActive ? 'Continue to your projects.' : 'Explore a codebase and ask questions about its source.'}
          </p>
        </header>
        {isLoginActive ? (
          <form className="auth-form" onSubmit={handleLogin} noValidate>
            <div className="auth-field-group">
              <div className="form-field">
                <input
                  id="login-email"
                  name="email"
                  type="email"
                  required
                  autoComplete="email"
                  spellCheck={false}
                  value={loginEmail}
                  onChange={e => {
                    setLoginEmail(e.target.value);
                    setLoginError('');
                    if (loginFieldErrors.email) {
                      setLoginFieldErrors(prev => ({ ...prev, email: undefined }));
                    }
                  }}
                  aria-invalid={loginFieldErrors.email ? true : undefined}
                  aria-describedby={loginFieldErrors.email ? 'login-email-error' : undefined}
                />
                <label htmlFor="login-email">Email</label>
              </div>
              {loginFieldErrors.email && (
                <p className="ui-field-error" id="login-email-error" role="alert">
                  {loginFieldErrors.email}
                </p>
              )}
            </div>
            <div className="auth-field-group">
              <div className="form-field">
                <input
                  id="login-password"
                  name="password"
                  type="password"
                  required
                  autoComplete="current-password"
                  value={loginPassword}
                  onChange={e => {
                    setLoginPassword(e.target.value);
                    if (loginFieldErrors.password) {
                      setLoginFieldErrors(prev => ({ ...prev, password: undefined }));
                    }
                  }}
                  aria-invalid={loginFieldErrors.password ? true : undefined}
                  aria-describedby={loginFieldErrors.password ? 'login-password-error' : undefined}
                />
                <label htmlFor="login-password">Password</label>
              </div>
              {loginFieldErrors.password && (
                <p className="ui-field-error" id="login-password-error" role="alert">
                  {loginFieldErrors.password}
                </p>
              )}
            </div>

            {loginError && (
              <div className="auth-error" role="alert">
                {loginError}
              </div>
            )}

            {loginNeedsVerification && (
              <button
                type="button"
                className="auth-resend-link"
                disabled={resending}
                onClick={() => handleResendVerification(loginEmail.trim())}
              >
                {resending ? (
                  <>
                    <span className="spinner spinner-xs" aria-hidden="true" />
                    Sending…
                  </>
                ) : (
                  'Resend verification email'
                )}
              </button>
            )}

            {resendNotice?.email === loginEmail.trim() && <div className="auth-notice" role="status">{resendNotice.message}</div>}

            <button
              type="submit"
              className="auth-submit"
              disabled={submitting !== null}
              aria-busy={submitting === 'login'}
            >
              {submitting === 'login' ? (
                <>
                  <span className="spinner spinner-sm" aria-hidden="true" />
                  <span>Signing in…</span>
                </>
              ) : (
                'Sign in'
              )}
            </button>

            <div className="auth-footer">
              Don't have an account?{' '}
              <Link className="auth-footer-link" to="?mode=register">Create an account</Link>
            </div>
          </form>

        ) : verificationEmail ? (
            <div className="auth-form">
              <p className="auth-hint">If the email hasn’t arrived, check your spam folder or request a new link.</p>
              {resendNotice?.email === verificationEmail && <div className="auth-notice" role="status">{resendNotice.message}</div>}
              <button
                type="button"
                className="auth-submit"
                disabled={resending}
                aria-busy={resending}
                onClick={() => handleResendVerification(verificationEmail)}
              >
                {resending ? (
                  <>
                    <span className="spinner spinner-sm" aria-hidden="true" />
                    <span>Sending…</span>
                  </>
                ) : (
                  'Resend verification email'
                )}
              </button>

              <div className="auth-footer">
                <div>Already verified? <Link className="auth-footer-link" to="?mode=login">Sign in</Link></div>
                <button
                  type="button"
                  className="auth-footer-link"
                  onClick={() => {
                    setVerificationEmail('');
                    setRegisterEmail('');
                    setResendNotice(null);
                  }}
                >
                  Use a different email
                </button>
              </div>
            </div>
          ) : (
          <form className="auth-form" onSubmit={handleRegister} noValidate>
            <div className="auth-field-group">
              <div className="form-field">
                <input
                  id="register-email"
                  name="email"
                  type="email"
                  required
                  autoComplete="email"
                  spellCheck={false}
                  value={registerEmail}
                  onChange={e => {
                    setRegisterEmail(e.target.value);
                    if (registerFieldErrors.email) {
                      setRegisterFieldErrors(prev => ({ ...prev, email: undefined }));
                    }
                  }}
                  aria-invalid={registerFieldErrors.email ? true : undefined}
                  aria-describedby={registerFieldErrors.email ? 'register-email-error' : undefined}
                />
                <label htmlFor="register-email">Email</label>
              </div>
              {registerFieldErrors.email && (
                <p className="ui-field-error" id="register-email-error" role="alert">
                  {registerFieldErrors.email}
                </p>
              )}
            </div>
            <div className="auth-field-group">
              <div className="form-field">
                <input
                  id="register-password"
                  name="password"
                  type="password"
                  required
                  autoComplete="new-password"
                  value={registerPassword}
                  onChange={e => {
                    setRegisterPassword(e.target.value);
                    if (registerFieldErrors.password || registerFieldErrors.confirm) {
                      setRegisterFieldErrors(prev => ({
                        ...prev,
                        password: undefined,
                        confirm: undefined,
                      }));
                    }
                  }}
                  aria-invalid={registerFieldErrors.password ? true : undefined}
                  aria-describedby={registerFieldErrors.password ? 'register-password-error' : 'register-password-hint'}
                />
                <label htmlFor="register-password">Password</label>
              </div>
              {registerFieldErrors.password ? (
                <p className="ui-field-error" id="register-password-error" role="alert">
                  {registerFieldErrors.password}
                </p>
              ) : <p className="auth-hint" id="register-password-hint">Use 8–72 characters.</p>}
            </div>
            <div className="auth-field-group">
              <div className="form-field">
                <input
                  id="register-confirm"
                  name="confirm-password"
                  type="password"
                  required
                  autoComplete="new-password"
                  value={registerConfirm}
                  onChange={e => {
                    setRegisterConfirm(e.target.value);
                    if (registerFieldErrors.confirm) {
                      setRegisterFieldErrors(prev => ({ ...prev, confirm: undefined }));
                    }
                  }}
                  aria-invalid={registerFieldErrors.confirm ? true : undefined}
                  aria-describedby={registerFieldErrors.confirm ? 'register-confirm-error' : undefined}
                />
                <label htmlFor="register-confirm">Confirm password</label>
              </div>
              {registerFieldErrors.confirm && (
                <p className="ui-field-error" id="register-confirm-error" role="alert">
                  {registerFieldErrors.confirm}
                </p>
              )}
            </div>

            {registerError && (
              <div className="auth-error" role="alert">
                {registerError}
              </div>
            )}

            <button
              type="submit"
              className="auth-submit"
              disabled={submitting !== null}
              aria-busy={submitting === 'register'}
            >
              {submitting === 'register' ? (
                <>
                  <span className="spinner spinner-sm" aria-hidden="true" />
                  <span>Creating account…</span>
                </>
              ) : (
                'Create account'
              )}
            </button>

            <div className="auth-footer">
              Already have an account?{' '}
              <Link className="auth-footer-link" to="?mode=login">Sign in</Link>
            </div>
          </form>
        )}
      </div>
    </AuthShell>
  );
};

export default AuthPage;
