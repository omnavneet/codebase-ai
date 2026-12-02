import React, { useEffect, useRef } from 'react';
import './Modal.css';

interface DialogProps {
  /** id of the element inside `children` that titles the dialog. */
  labelledBy: string;
  onClose: () => void;
  children: React.ReactNode;
  size?: 'default' | 'wide';
}

const FOCUSABLE =
  'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex="0"]';

/**
 * The accessible shell every dialog in the app should use.
 *
 * Both existing modals rendered a clickable overlay with no dialog semantics:
 * no Escape to dismiss, no focus management, background content still
 * scrollable and still tabbable. This centralises all of it so the modals only
 * have to describe their content.
 */
const Dialog: React.FC<DialogProps> = ({
  labelledBy,
  onClose,
  children,
  size = 'default',
}) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;
    if (!panel) return;
    const focusableControls = () => Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE))
      .filter(element => element.tabIndex >= 0 && element.getClientRects().length > 0);

    // Lock the page behind the dialog so scrolling can't strand the panel.
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    (focusableControls()[0] ?? panel).focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') return;

      const focusable = focusableControls();
      if (focusable.length === 0) {
        event.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;

      // Keep the tab order inside the panel while it is open.
      if (event.shiftKey && (active === first || !focusable.includes(active as HTMLElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !focusable.includes(active as HTMLElement))) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
      // Return the caret to whatever opened the dialog (safely handle removed nodes).
      opener?.focus?.();
    };
  }, []);

  return (
    <div
      className="modal-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        className={`modal-content modal-${size}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        aria-describedby={
          typeof children === 'string' && children.includes('<p')
            ? labelledBy
            : undefined
        }
        tabIndex={-1}
      >
        {children}
      </div>
    </div>
  );
};

export default Dialog;
