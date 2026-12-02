import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export default function AccountMenu({ destination }: { destination: 'settings' | 'dashboard' }) {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (!container.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [open]);

  return (
    <div
      className="account-menu"
      ref={container}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={event => {
        if (event.key === 'Escape' && open) {
          event.stopPropagation();
          setOpen(false);
          trigger.current?.focus();
        }
      }}
    >
      <button
        ref={trigger}
        type="button"
        className="account-avatar"
        aria-label="Account options"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen(value => !value)}
      >
        {user?.email.charAt(0).toUpperCase() || 'U'}
      </button>
      {open && (
        <div className="account-panel" id={panelId}>
          <p className="account-panel-email">{user?.email}</p>
          <Link className="account-panel-item" to={`/${destination}`}>
            {destination === 'settings' ? 'Settings' : 'Projects'}
          </Link>
          <button className="account-panel-item" type="button" onClick={logout}>Sign out</button>
        </div>
      )}
    </div>
  );
}
