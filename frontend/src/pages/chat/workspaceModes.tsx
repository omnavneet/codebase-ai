import type { ReactNode } from 'react'
import type { AnalyzeSubMode, TabId } from './types'

export interface WorkspaceModeMeta {
  title: string
  description: string
  icon: ReactNode
}

const icon = (children: ReactNode) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
)

/**
 * Heading and icon for each non-chat mode. Kept out of ChatPage so the copy
 * that explains each mode lives in one place.
 */
export const WORKSPACE_MODES: Record<Exclude<TabId, 'chat'>, WorkspaceModeMeta> = {
  files: {
    title: 'Files',
    description:
      'Browse the source tree, filter by path, or attach a range of lines to chat.',
    icon: icon(
      <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />,
    ),
  },
  search: {
    title: 'Semantic search',
    description:
      'Describe what the code does to find relevant snippets and open them in context.',
    icon: icon(
      <>
        <circle cx="11" cy="11" r="8" />
        <line x1="21" y1="21" x2="16.65" y2="16.65" />
      </>,
    ),
  },
  flows: {
    title: 'Project flows',
    description: 'Follow a path inferred from source. Choose a branch to trace the next call, or open any step in the code.',
    icon: icon(<path d="M4 3h6v6H4zM14 15h6v6h-6zM7 9v6a3 3 0 0 0 3 3h4M14 6h3v5m-3-3 3 3 3-3" />),
  },
  analyze: {
    title: 'Analyze',
    description:
      'Walk through a file or symbol, or investigate a failure with a stack trace.',
    icon: icon(
      <>
        <circle cx="12" cy="12" r="10" />
        <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
        <line x1="12" y1="17" x2="12.01" y2="17" />
      </>,
    ),
  },
}

export interface AnalyzeSubModeMeta {
  title: string
  description: string
}

/** Labels for the two Analyze sub-modes. Backend paths are unchanged. */
export const ANALYZE_SUB_MODES: Record<AnalyzeSubMode, AnalyzeSubModeMeta> = {
  explain: {
    title: 'Explain',
    description: 'Walk through a file or a single symbol.',
  },
  debug: {
    title: 'Debug',
    description: 'Describe the failure and paste a stack trace.',
  },
}

