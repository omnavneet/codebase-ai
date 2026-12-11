import { Link, NavLink } from 'react-router-dom';
import AccountMenu from './AccountMenu';

export default function AppHeader({ settings = false }: { settings?: boolean }) {
  return (
    <header className="app-header">
      <div className="app-header-inner">
        <Link to="/dashboard" className="brand-lockup">
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="m8 6-6 6 6 6m8-12 6 6-6 6m-3-15-2 18" />
            </svg>
          </span>
          Codebase AI
        </Link>
        <nav className="app-header-nav" aria-label="Main navigation">
          <NavLink to="/dashboard">Projects</NavLink>
          <NavLink to="/guide">Guide</NavLink>
        </nav>
        <AccountMenu destination={settings ? 'dashboard' : 'settings'} />
      </div>
    </header>
  );
}
