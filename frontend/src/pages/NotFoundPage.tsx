import { Link } from 'react-router-dom';
import AuthShell from '../components/AuthShell';
import { useAuth } from '../context/AuthContext';

export default function NotFoundPage() {
  const { isAuthenticated } = useAuth();
  return (
    <AuthShell>
      <div className="auth-content view-enter">
        <header className="auth-heading">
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
