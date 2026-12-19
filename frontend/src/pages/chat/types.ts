export interface Session {
  id: string
  title: string
  updatedAt: string
}

export interface Citation {
  file_path?: string
  file_id?: string
  start_line: number
  end_line: number
  content?: string
  reference_paths?: string[]
}

export interface Investigation {
  answer: string
  trace: string[]
  toolCalls: number
  filesRead: string[]
  searchesPerformed: string[]
  truncated?: boolean
}

export interface ChatAttachment {
  fileId: string
  startLine: number
  endLine: number
}

export interface DraftAttachment {
  path: string
  selection: ChatAttachment
}

export interface Message {
  id: string
  role: "user" | "assistant"
  content: string
  citations?: Citation[]
  attachment?: ChatAttachment | null
  createdAt: string
  /** Populated when the message came from a Deep investigate run. */
  investigation?: Investigation
  runMetadata?: string
  deep?: boolean
  /** True when the user stopped the stream mid-answer (partial kept). */
  stopped?: boolean
}

export type TabId = "chat" | "files" | "search" | "analyze" | "flows"

export type AnalyzeSubMode = "explain" | "debug"

