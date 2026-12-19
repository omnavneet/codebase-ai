import React, { useEffect, useRef } from "react"
import { Link } from "react-router-dom"
import { WORKSPACE_MODES } from "./workspaceModes"
import type { TabId } from "./types"

interface ChatHeaderProps {
  projectId: string
  projectName: string
  projectStatus: string
  activeTab: TabId
  sidebarCollapsed: boolean
  onToggleSidebar: () => void
  /** False in modes that have no sidebar to show or hide. */
  showSidebarToggle: boolean
  /** Whether the keyboard-shortcuts popover is open. */
  shortcutsOpen: boolean
  onToggleShortcuts: () => void
}

/** Human labels for the indexing states the API reports. */
const PROJECT_STATUS_LABELS: Record<string, string> = {
  pending: "Queued",
  processing: "Indexing",
  error: "Indexing failed",
}

/** The shortcuts the workspace answers to, in the order they are listed. */
const SHORTCUTS: { keys: string; label: string }[] = [
  { keys: "1 – 5", label: "Switch to Chat / Files / Search / Analyze / Flows" },
  { keys: "/", label: "Focus the chat input" },
  { keys: "Esc", label: "Close the open modal, popover or drawer" },
]

const ChatHeader: React.FC<ChatHeaderProps> = ({
  projectId,
  projectName,
  projectStatus,
  activeTab,
  sidebarCollapsed,
  onToggleSidebar,
  showSidebarToggle,
  shortcutsOpen,
  onToggleShortcuts,
}) => {
  const shortcutsRef = useRef<HTMLDivElement>(null)

  // A click anywhere else dismisses the popover. The keydown case is handled
  // by the workspace shortcut hook, which closes the topmost layer on Esc.
  useEffect(() => {
    if (!shortcutsOpen) return
    const handlePointerDown = (event: MouseEvent) => {
      if (!shortcutsRef.current?.contains(event.target as Node)) {
        onToggleShortcuts()
      }
    }
    document.addEventListener("mousedown", handlePointerDown)
    return () => document.removeEventListener("mousedown", handlePointerDown)
  }, [shortcutsOpen, onToggleShortcuts])

  return (
    <header className="chat-header">
      <div className="header-left">
        <Link
          to="/dashboard"
          className="btn-header-back"
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <line x1="19" y1="12" x2="5" y2="12"></line>
            <polyline points="12 19 5 12 12 5"></polyline>
          </svg>
          <span>Projects</span>
        </Link>

        <span className="header-divider" aria-hidden="true">/</span>

        <div className="project-breadcrumb">
          <span className="project-icon" aria-hidden="true">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"></path>
              <polyline points="3.27 6.96 12 12.01 20.73 6.96"></polyline>
              <line x1="12" y1="22.08" x2="12" y2="12"></line>
            </svg>
          </span>
          <h1 className="project-title-text" title={projectName}>
            {projectName || "Loading project…"}
          </h1>
          {/* Only non-ready states are worth surfacing: a permanent "ready"
              badge is pure noise once indexing has finished. Previously the
              class produced `status-processing` while the CSS expected
              `.processing`, so the pill was always rendered neutral. */}
          {projectStatus && projectStatus !== "ready" && (
            <span
              className={`project-status-pill ${projectStatus}`}
              title={
                projectStatus === "error"
                  ? "Indexing failed for this project"
                  : "Indexing in progress"
              }
            >
              <span className="ui-dot ui-dot-pulse" aria-hidden="true" />
              {PROJECT_STATUS_LABELS[projectStatus] ?? projectStatus}
            </span>
          )}
        </div>
      </div>

      {/* Unified Navigation Segments */}
      <nav className="header-nav" aria-label="Project workspace">
        <Link
          to={`/projects/${projectId}/chat`}
          className={`nav-pill ${activeTab === "chat" ? "active" : ""}`}
          aria-current={activeTab === "chat" ? "page" : undefined}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
          </svg>
          <span>Chat</span>
        </Link>

        <Link
          to={`/projects/${projectId}/files`}
          className={`nav-pill ${activeTab === "files" ? "active" : ""}`}
          aria-current={activeTab === "files" ? "page" : undefined}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
          </svg>
          <span>Files</span>
        </Link>

        <Link
          to={`/projects/${projectId}/search`}
          className={`nav-pill ${activeTab === "search" ? "active" : ""}`}
          aria-current={activeTab === "search" ? "page" : undefined}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="8"></circle>
            <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
          </svg>
          <span>Search</span>
        </Link>

        <Link
          to={`/projects/${projectId}/analyze`}
          className={`nav-pill ${activeTab === "analyze" ? "active" : ""}`}
          aria-current={activeTab === "analyze" ? "page" : undefined}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="10"></circle>
            <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"></path>
            <line x1="12" y1="17" x2="12.01" y2="17"></line>
          </svg>
          <span>Analyze</span>
        </Link>
        <Link
          to={`/projects/${projectId}/flows`}
          className={`nav-pill ${activeTab === "flows" ? "active" : ""}`}
          aria-current={activeTab === "flows" ? "page" : undefined}
        >
          {WORKSPACE_MODES.flows.icon}
          <span>Flows</span>
        </Link>
      </nav>

      <div className="header-right">
        {/* Only modes that actually own a sidebar get a control for it. */}
        {showSidebarToggle && (
          <button
            id="chat-history-toggle"
            type="button"
            className="btn-icon-header"
            onClick={onToggleSidebar}
            aria-expanded={!sidebarCollapsed}
            aria-controls="chat-history"
            title={sidebarCollapsed ? "Show chat list" : "Hide chat list"}
            aria-label={sidebarCollapsed ? "Show chat list" : "Hide chat list"}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect>
              <line x1="9" y1="3" x2="9" y2="21"></line>
            </svg>
          </button>
        )}

        <div className="header-shortcuts" ref={shortcutsRef}>
          <button
            type="button"
            className="btn-icon-header"
            onClick={onToggleShortcuts}
            aria-expanded={shortcutsOpen}
            aria-haspopup="dialog"
            title="Keyboard shortcuts"
            aria-label="Keyboard shortcuts"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="10"></circle>
              <path d="M9.09 9a3 3 0 1 1 5.83 1c0 1.5-.76 2.5-1.5 3-.5.3-1 .5-1.5.5h-.1"></path>
              <line x1="12" y1="17" x2="12.01" y2="17"></line>
            </svg>
          </button>

          {shortcutsOpen && (
            <div
              className="header-shortcuts-popover"
              role="dialog"
              aria-label="Keyboard shortcuts"
            >
              <p className="header-shortcuts-title">Keyboard shortcuts</p>
              <ul className="header-shortcuts-list">
                {SHORTCUTS.map((shortcut) => (
                  <li key={shortcut.keys} className="header-shortcuts-row">
                    <kbd className="ui-kbd">{shortcut.keys}</kbd>
                    <span className="header-shortcuts-label">
                      {shortcut.label}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </header>
  )
}

export default ChatHeader
