import React from "react"
import type { TabId } from "./types"

interface ChatEmptyStateProps {
  projectName: string
  onPrompt: (prompt: string) => void
  onNavigate: (tab: TabId) => void
  onStartUploadTour?: () => void
  uploadTourLoading: boolean
  uploadTourError: string
}

// Capability-based starter actions that work for any codebase.
const quickPrompts = [
  {
    title: "Understand the architecture",
    desc: "How the main components fit together",
    prompt:
      "Explain the overall architecture of this codebase and how the main components interact.",
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <polygon points="12 2 2 7 12 12 22 7 12 2"></polygon>
        <polyline points="2 17 12 22 22 17"></polyline>
        <polyline points="2 12 12 17 22 12"></polyline>
      </svg>
    ),
  },
  {
    title: "Trace a request flow",
    desc: "From entry point to response",
    prompt:
      "Trace how a typical request flows through this application, from the entry point to the response.",
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="6" cy="6" r="3"></circle>
        <circle cx="18" cy="18" r="3"></circle>
        <path d="M6 9v3a6 6 0 0 0 6 6h3"></path>
      </svg>
    ),
  },
  {
    title: "Find where things live",
    desc: "Locate the key logic and files",
    prompt:
      "Where is the main business logic of this project implemented? Walk me through the key files.",
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="16 18 22 12 16 6"></polyline>
        <polyline points="8 6 2 12 8 18"></polyline>
      </svg>
    ),
  },
  {
    title: "Core APIs & services",
    desc: "Key endpoints and business services",
    prompt:
      "List the primary API endpoints and explain what services they interact with.",
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polygon>
      </svg>
    ),
  },
]

const ChatEmptyState: React.FC<ChatEmptyStateProps> = ({
  projectName,
  onPrompt,
  onNavigate,
  onStartUploadTour,
  uploadTourLoading,
  uploadTourError,
}) => {
  return (
    <div className="empty-chat-container">
      <div className="empty-chat-hero">
        <span className="chat-hero-mark" aria-hidden="true">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2zM8 9h8m-8 4h5" />
          </svg>
        </span>
        <h1>Ask your codebase</h1>
        <p className="empty-hero-subtitle">
          Explore {projectName || "this project"} with answers that cite the source.
          Use Deep investigate for questions that span several files.
        </p>
      </div>

      {/* Purposeful Quick Prompts */}
      <div className="empty-prompts-grid">
        {quickPrompts.map((item) => (
          <button
            key={item.title}
            className="prompt-card"
            onClick={() => onPrompt(item.prompt)}
          >
            <span className="prompt-card-icon" aria-hidden="true">{item.icon}</span>
            <span className="prompt-card-copy">
              <span className="prompt-card-title">{item.title}</span>
              <span className="prompt-card-desc">{item.desc}</span>
            </span>
            <span className="prompt-card-arrow" aria-hidden="true">↗</span>
          </button>
        ))}
      </div>

      <div className="empty-features-strip">
        <span className="features-label">Go to</span>
        <button type="button" className="feature-chip" onClick={() => onNavigate("flows")}>
          Explore flows
        </button>
        {onStartUploadTour && (
          <button type="button" className="feature-chip upload-tour-launch" aria-disabled={uploadTourLoading} onClick={onStartUploadTour}>
            {uploadTourLoading ? "Loading tour…" : "Tour the upload workflow"}
          </button>
        )}
        <button type="button" className="feature-chip" onClick={() => onNavigate("files")}>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
          </svg>
          Files
        </button>
        <button type="button" className="feature-chip" onClick={() => onNavigate("search")}>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="8"></circle>
            <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
          </svg>
          Semantic search
        </button>
        <button type="button" className="feature-chip" onClick={() => onNavigate("analyze")}>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="10"></circle>
            <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"></path>
            <line x1="12" y1="17" x2="12.01" y2="17"></line>
          </svg>
          Analyze code
        </button>
      </div>
      {uploadTourError && <p className="upload-tour-error" role="status">{uploadTourError}</p>}
    </div>
  )
}

export default ChatEmptyState
