import type { ReactNode } from 'react';
import '../pages/Auth.css';

export default function AuthShell({ children }: { children: ReactNode }) {
  return (
    <main className="auth-page" id="main-content" tabIndex={-1}>
      <div className="auth-branding" translate="no">
        <svg className="auth-logo-icon" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m16 18 6-6-6-6M8 6l-6 6 6 6" />
        </svg>
        <span className="auth-logo-text">Codebase AI</span>
      </div>
      <div className="auth-card">{children}</div>
    </main>
  );
}
