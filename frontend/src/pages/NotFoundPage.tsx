import { Link } from 'react-router-dom';
import AuthShell from '../components/AuthShell';
import { useAuth } from '../context/AuthContext';

export default function NotFoundPage() {
  const { isAuthenticated } = useAuth();
  return (
    <AuthShell recovery>
      <div className="auth-content view-enter">
        <header className="auth-heading">
          <span className="auth-state-icon" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM10 11l4 4m0-4-4 4" />
            </svg>
          </span>
          <h1>Page not found</h1>
          <p>Check the address or continue to Codebase AI.</p>
        </header>
        <Link className="auth-submit" to={isAuthenticated ? '/dashboard' : '/auth?mode=login'}>
          {isAuthenticated ? 'Back to projects' : 'Go to sign in'}
        </Link>
      </div>
    </AuthShell>
  );
}
