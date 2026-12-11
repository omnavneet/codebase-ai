import React, { useState } from 'react';
import AppHeader from '../components/AppHeader';
import { useAuth } from '../context/AuthContext';
import apiClient from '../services/apiClient';
import { getApiErrorMessage } from '../utils/apiError';
import './Settings.css';

const SettingsPage: React.FC = () => {
  const { user } = useAuth();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordsVisible, setPasswordsVisible] = useState(false);
  
  const [passwordSuccess, setPasswordSuccess] = useState('');
  const [passwordError, setPasswordError] = useState('');
  // Field-level validation lives apart from the form-level error so each
  // message can be attached to the input that produced it.
  const [passwordFieldErrors, setPasswordFieldErrors] = useState<{
    currentPassword?: string;
    newPassword?: string;
    confirmPassword?: string;
  }>({});
  // Blocks double submission and drives the button's loading state.
  const [savingPassword, setSavingPassword] = useState(false);
  
  const handleUpdatePassword = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (savingPassword) return;

    setPasswordSuccess('');
    setPasswordError('');

    const nextErrors = {
      currentPassword: currentPassword ? undefined : 'Enter your current password.',
      newPassword: newPassword.length >= 8 && newPassword.length <= 72
        ? undefined
        : 'Enter a password between 8 and 72 characters.',
      confirmPassword:
        newPassword === confirmPassword
          ? undefined
          : 'Passwords do not match.',
    };
    setPasswordFieldErrors(nextErrors);
    const firstError = Object.entries(nextErrors).find(([, message]) => message)?.[0];
    if (firstError) {
      e.currentTarget.querySelector<HTMLInputElement>(`#${firstError}`)?.focus();
      return;
    }

    setSavingPassword(true);
    setPasswordsVisible(false);
    try {
      await apiClient.put('/user/password', { currentPassword, newPassword });
      setPasswordSuccess('Password updated successfully');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      setPasswordError(getApiErrorMessage(err, 'Failed to update password'));
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <div className="settings-page">
      <AppHeader settings />

      <main className="app-content settings-main" id="main-content" tabIndex={-1}>
        <div className="settings-intro view-enter">
          <h1 className="app-title">Account settings</h1>
          <p>View your sign-in email and update your password.</p>
        </div>

        <div className="settings-grid">
          <section className="settings-section" aria-labelledby="account-heading">
            <div className="section-header">
              <svg className="section-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z" />
              </svg>
              <h2 className="section-title" id="account-heading">Profile</h2>
            </div>

            <div className="settings-row">
              <div>
                <div className="settings-label">Email</div>
                <div className="settings-value">{user?.email}</div>
              </div>
            </div>
          </section>

          <section className="settings-section" aria-labelledby="password-heading">
            <div className="section-header">
              <svg className="section-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                <rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8 10V7a4 4 0 1 1 8 0v3m-4 4v3" />
              </svg>
              <div>
                <h2 className="section-title" id="password-heading">Change password</h2>
                <p className="settings-description">Confirm your current password before choosing a new one.</p>
              </div>
            </div>
            <form className="settings-form" onSubmit={handleUpdatePassword} noValidate>
              <label className="settings-visibility">
                <input type="checkbox" checked={passwordsVisible} disabled={savingPassword}
                  onChange={event => setPasswordsVisible(event.target.checked)} />
                Show passwords
              </label>

              <div className="form-field">
                <input
                  id="currentPassword"
                  name="current-password"
                  type={passwordsVisible ? 'text' : 'password'}
                  spellCheck={false}
                  required
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={e => {
                    setCurrentPassword(e.target.value);
                    if (passwordFieldErrors.currentPassword) {
                      setPasswordFieldErrors(prev => ({ ...prev, currentPassword: undefined }));
                    }
                  }}
                  aria-invalid={passwordFieldErrors.currentPassword ? true : undefined}
                  aria-describedby={passwordFieldErrors.currentPassword ? 'currentPassword-error' : undefined}
                />
                <label htmlFor="currentPassword">Current Password</label>
              </div>
              {passwordFieldErrors.currentPassword && (
                <p className="ui-field-error" id="currentPassword-error" role="alert">
                  {passwordFieldErrors.currentPassword}
                </p>
              )}

              <div className="form-field">
                <input
                  id="newPassword"
                  name="new-password"
                  type={passwordsVisible ? 'text' : 'password'}
                  spellCheck={false}
                  required
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={e => {
                    setNewPassword(e.target.value);
                    if (passwordFieldErrors.newPassword || passwordFieldErrors.confirmPassword) {
                      setPasswordFieldErrors(prev => ({
                        ...prev,
                        newPassword: undefined,
                        confirmPassword: undefined,
                      }));
                    }
                  }}
                  aria-invalid={passwordFieldErrors.newPassword ? true : undefined}
                  aria-describedby={passwordFieldErrors.newPassword ? 'newPassword-error' : 'new-password-hint'}
                />
                <label htmlFor="newPassword">New Password</label>
              </div>
              {passwordFieldErrors.newPassword ? (
                <p className="ui-field-error" id="newPassword-error" role="alert">
                  {passwordFieldErrors.newPassword}
                </p>
              ) : <p className="settings-password-hint" id="new-password-hint">Use 8–72 characters.</p>}

              <div className="form-field">
                <input
                  id="confirmPassword"
                  name="confirm-password"
                  type={passwordsVisible ? 'text' : 'password'}
                  spellCheck={false}
                  required
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={e => {
                    setConfirmPassword(e.target.value);
                    if (passwordFieldErrors.confirmPassword) {
                      setPasswordFieldErrors(prev => ({ ...prev, confirmPassword: undefined }));
                    }
                  }}
                  aria-invalid={passwordFieldErrors.confirmPassword ? true : undefined}
                  aria-describedby={passwordFieldErrors.confirmPassword ? 'confirmPassword-error' : undefined}
                />
                <label htmlFor="confirmPassword">Confirm New Password</label>
              </div>
              {passwordFieldErrors.confirmPassword && (
                <p className="ui-field-error" id="confirmPassword-error" role="alert">
                  {passwordFieldErrors.confirmPassword}
                </p>
              )}

              {passwordSuccess && <div className="success-message" role="status">{passwordSuccess}</div>}
              {passwordError && <div className="error-msg" role="alert">{passwordError}</div>}

              <button
                type="submit"
                className="ui-btn ui-btn-primary"
                disabled={savingPassword}
                aria-busy={savingPassword}
                title={savingPassword ? 'Updating…' : 'Update your password'}
              >
                {savingPassword ? (
                  <>
                    <span className="spinner spinner-xs" aria-hidden="true" />
                    Updating…
                  </>
                ) : (
                  'Update password'
                )}
              </button>
            </form>
          </section>
        </div>
      </main>
    </div>
  );
};

export default SettingsPage;
