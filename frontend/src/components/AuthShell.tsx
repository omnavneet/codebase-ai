import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import SourceExample from './SourceExample';
import '../pages/Auth.css';

export default function AuthShell({ children, recovery = false }: { children: ReactNode; recovery?: boolean }) {
  return (
    <div className={recovery ? 'auth-page auth-recovery' : 'auth-page'}>
      <main className="auth-panel" id="main-content" tabIndex={-1}>
        <div className="auth-card view-enter">
          <Link to="/" className="auth-branding" translate="no">
            <svg className="auth-logo-icon" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m8 6-6 6 6 6m8-12 6 6-6 6m-3-15-2 18" />
            </svg>
            <span className="auth-logo-text">Codebase AI</span>
          </Link>
          {children}
        </div>
      </main>
      {!recovery && (
        <aside className="auth-preview app-hero" aria-label="Codebase AI preview">
          <div className="auth-preview-inner">
            <h2 className="app-title">Follow answers to the source.</h2>
            <p>Explore unfamiliar code and see the exact lines behind an explanation.</p>
            <SourceExample />
          </div>
        </aside>
      )}
    </div>
  );
}
