import React, { useCallback, useEffect, useRef, useState } from "react"
import { Link, useNavigate, useParams } from "react-router-dom"
import apiClient from "../services/apiClient"
import CitationModal from "../components/CitationModal"
import FilePreview from "../components/FilePreview"
import type { FileNode } from "../components/FileTree"
import SearchPanel from "../components/SearchPanel"
import WorkspaceMode from "../components/WorkspaceMode"
import type { CitationClickHandler } from "../components/citationUtils"
import { getApiErrorMessage } from "../utils/apiError"
import { useChat } from "./chat/useChat"
import { useCitationVersions } from "./chat/useCitationVersions"
import ChatSidebar from "./chat/ChatSidebar"
import ChatHeader from "./chat/ChatHeader"
import ChatEmptyState from "./chat/ChatEmptyState"
import UploadTourControls from "./chat/UploadTourControls"
import ChatComposer from "./chat/ChatComposer"
import MessageList from "./chat/MessageList"
import AnswerStyleEditor from "./chat/AnswerStyleEditor"
import FlowsMode from "./chat/FlowsMode"
import FilesMode from "./chat/FilesMode"
import AnalyzeMode from "./chat/AnalyzeMode"
import { WORKSPACE_MODES } from "./chat/workspaceModes"
import { useKeyboardShortcuts } from "./chat/useKeyboardShortcuts"
import type { Citation, TabId } from "./chat/types"
import "./Chat.css"

/**
 * Modes that keep the conversation list docked. The chat list belongs to the
 * Chat tab only: the other tabs are focused tasks that want the full width, so
 * the sidebar folds and the workspace takes over completely.
 */
const SIDEBAR_MODES: TabId[] = ["chat"]

/**
 * The URL segment that addresses each tab. An unknown segment falls back to
 * Chat, so a stale or hand-edited link still opens something sensible.
 */
const TAB_SEGMENTS: Record<TabId, string> = {
  chat: "chat",
  files: "files",
  search: "search",
  analyze: "analyze",
  flows: "flows",
}

const TAB_IDS = Object.keys(TAB_SEGMENTS) as TabId[]

interface UploadTourStop {
  fileId: string
  path: string
  startLine: number
  endLine: number
}

const tabFromSegment = (segment: string | undefined): TabId =>
  segment && (TAB_IDS as string[]).includes(segment)
    ? (segment as TabId)
    : "chat"

/**
 * Composition root for the chat workspace. All chat data (sessions, messages,
 * streaming, optimistic updates) lives in the useChat hook; this component
 * owns page-level concerns only: project identity, the file tree and file
 * preview, citation modal state, tab selection and sidebar geometry (collapse
 * + drag-to-resize). Layout is delegated to the Chat* components in ./chat.
 */
const ChatPage: React.FC = () => {
  const { projectId, tab: tabSegment } = useParams<{
    projectId: string
    tab?: string
  }>()
  const navigate = useNavigate()

  const chat = useChat(projectId)
  const getCitationVersion = useCitationVersions(projectId, chat.messages)

  const [projectInfo, setProjectInfo] = useState<{
    id: string
    githubRepository?: string
    publishedCommitSha?: string
    name?: string
    status?: string
    error?: string
  } | null>(null)
  const [projectAttempt, setProjectAttempt] = useState(0)
  const currentProject = projectInfo?.id === projectId ? projectInfo : null
  const projectName = currentProject?.name ?? ""
  const projectStatus = currentProject?.status ?? ""
  // The URL is the source of truth for the active tab, so a reload and the
  // browser back button both land on the same view.
  const activeTab = tabFromSegment(tabSegment)
  const [fileTree, setFileTree] = useState<FileNode[]>([])
  // Starts true: the file list is requested as the page loads, so showing
  // "no files" before the request lands would be a lie.
  const [filesLoading, setFilesLoading] = useState(true)
  const [filesError, setFilesError] = useState("")
  const [selectedFile, setSelectedFile] = useState<{
    fileId: string
    path: string
    content: string
  } | null>(null)
  // True while a file's content is in flight. The viewer opens immediately with
  // the path it already knows plus a skeleton, so the click is never silent.
  const [fileLoading, setFileLoading] = useState(false)
  const [fileError, setFileError] = useState("")
  const fileRequest = useRef<AbortController | null>(null)
  const tourRequest = useRef<AbortController | null>(null)
  const [uploadTour, setUploadTour] = useState<{ stops: UploadTourStop[]; index: number } | null>(null)
  const [uploadTourLoading, setUploadTourLoading] = useState(false)
  const [uploadTourError, setUploadTourError] = useState("")
  const [fileHighlight, setFileHighlight] = useState<{
    line: number
    end: number
  } | null>(null)
  const [styleEditorOpen, setStyleEditorOpen] = useState(false)
  // The keyboard-shortcuts popover in the header. It is a layer of its own,
  // so Esc has to be able to close it.
  const [shortcutsOpen, setShortcutsOpen] = useState(false)

  const [selectedCitation, setSelectedCitation] = useState<Citation | null>(
    null,
  )
  const citationOpener = useRef<HTMLElement | null>(null)
  const closeCitation = useCallback(() => {
    citationOpener.current = null
    setSelectedCitation(null)
  }, [])
  const [deepInvestigate, setDeepInvestigate] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    // Start collapsed on small screens where the sidebar overlays content
    typeof window !== "undefined" &&
      window.matchMedia("(max-width: 900px)").matches,
  )
  // Drag-to-resize sidebar
  const [sidebarWidth, setSidebarWidth] = useState(260)
  const resizeHandleRef = useRef<HTMLDivElement>(null)
  // The scrollable conversation region. Owned here so MessageList can read the
  // user's scroll position when deciding whether to follow the answer.
  const chatBodyRef = useRef<HTMLDivElement>(null)
  const sourceReturn = useRef<{ opener: HTMLElement | null; body: HTMLDivElement | null; scrollTop: number } | null>(null)
  // The composer's textarea, so the "/" shortcut can put the caret in it.
  const chatInputRef = useRef<HTMLTextAreaElement>(null)

  // Below this width the sidebar overlays the workspace rather than sitting
  // beside it, so it has to behave as a dismissable drawer.
  const [isCompact, setIsCompact] = useState(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia("(max-width: 900px)").matches,
  )

  useEffect(() => {
    const query = window.matchMedia("(max-width: 900px)")
    const handleChange = () => setIsCompact(query.matches)
    query.addEventListener("change", handleChange)
    return () => query.removeEventListener("change", handleChange)
  }, [])

  useEffect(() => () => {
    fileRequest.current?.abort()
    tourRequest.current?.abort()
  }, [projectId])

  const closeDrawerIfCompact = () => {
    if (isCompact) setSidebarCollapsed(true)
  }

  const toggleShortcuts = useCallback(() => {
    setShortcutsOpen((open) => !open)
  }, [])

  /**
   * Switching tabs is a navigation: the tab lives in the URL, so the browser
   * back button and a reload both land on the same mode. The sidebar follows
   * the workspace instead of fighting it — it stays for the modes that use
   * it, folds for the ones that want the width, and on compact layouts
   * choosing a mode also dismisses the drawer it was opened from.
   */
  const goToTab = useCallback(
    (tab: TabId) => {
      if (!projectId) return
      const segment = TAB_SEGMENTS[tab]
      if (tabSegment === segment) return
      navigate(`/projects/${projectId}/${segment}`)
    },
    [navigate, projectId, tabSegment],
  )

  /**
   * An unknown tab segment falls back to Chat. The URL is rewritten to the
   * canonical segment so the address bar always names the tab on screen.
   */
  useEffect(() => {
    if (!projectId) return
    if (tabSegment === TAB_SEGMENTS.chat) return
    if (tabSegment && (TAB_IDS as string[]).includes(tabSegment)) return
    navigate(`/projects/${projectId}/${TAB_SEGMENTS.chat}`, { replace: true })
  }, [projectId, tabSegment, navigate])

  /**
   * The sidebar belongs to the Chat tab. When the tab changes (by click, by
   * shortcut or by the browser back button) the sidebar has to follow, so
   * this effect owns that adjustment rather than the click handler — a
   * history navigation never goes through one.
   */
  const previousTabRef = useRef(activeTab)
  useEffect(() => {
    if (previousTabRef.current === activeTab) return
    previousTabRef.current = activeTab
    setSidebarCollapsed(isCompact || !SIDEBAR_MODES.includes(activeTab))
  }, [activeTab, isCompact])

  // Ctrl/Cmd+K opens search from anywhere. It is the gesture people already
  // know from Linear, Notion and VS Code, and search is the one mode worth
  // interrupting anything else to reach.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault()
        goToTab("search")
      }
    }
    document.addEventListener("keydown", handleKeyDown)
    return () => document.removeEventListener("keydown", handleKeyDown)
  }, [goToTab])

  const fetchFileTree = async () => {
    setFilesLoading(true)
    setFilesError("")
    try {
      const response = await apiClient.get(`/projects/${projectId}/files`)
      setFileTree(response.data)
    } catch (error) {
      console.error("Failed to fetch file tree:", error)
      setFileTree([])
      setFilesError(
        getApiErrorMessage(
          error,
          "Something went wrong while loading this project’s files.",
        ),
      )
    } finally {
      setFilesLoading(false)
    }
  }

  useEffect(() => {
    if (!projectId) return
    const request = new AbortController()
    apiClient.get<{ name: string; status: string; githubRepository?: string; publishedCommitSha?: string }>(`/projects/${projectId}`, { signal: request.signal })
      .then(({ data }) => {
        if (!request.signal.aborted) setProjectInfo({ ...data, id: projectId })
      })
      .catch(error => {
        if (!request.signal.aborted) {
          setProjectInfo({ id: projectId, error: getApiErrorMessage(error, "Could not load this project.") })
        }
      })
    return () => request.abort()
  }, [projectId, projectAttempt])

  // A project that is still queued or indexing has nothing to show yet, so
  // its workspace URL sends the user back to the dashboard, where the
  // progress is visible. The status arrives after the first render, so the
  // redirect happens once it is known.
  useEffect(() => {
    if (!projectId) return
    if (projectStatus !== "pending" && projectStatus !== "processing") return
    navigate("/dashboard", { replace: true })
  }, [projectId, projectStatus, navigate])

  useEffect(() => {
    if (projectId && fileTree.length === 0) {
      // Async fetch — setState only runs after the request resolves.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      fetchFileTree()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId])

  // Sidebar drag-to-resize, attached once on mount. The handle lives inside
  // the <aside> it resizes (rendered by ChatSidebar).
  useEffect(() => {
    const handle = resizeHandleRef.current
    if (!handle) return

    const MIN_WIDTH = 180
    const MAX_WIDTH = 520
    let isResizing = false

    const onMouseDown = (event: MouseEvent) => {
      event.preventDefault()
      isResizing = true
      handle.classList.add("dragging")
      document.body.style.cursor = "col-resize"
      document.body.style.userSelect = "none"
    }

    const onMouseMove = (event: MouseEvent) => {
      if (!isResizing) return
      const sidebarLeft =
        handle.parentElement?.getBoundingClientRect().left ?? 0
      const nextWidth = Math.min(
        MAX_WIDTH,
        Math.max(MIN_WIDTH, event.clientX - sidebarLeft),
      )
      setSidebarWidth(nextWidth)
    }

    const onMouseUp = () => {
      if (!isResizing) return
      isResizing = false
      handle.classList.remove("dragging")
      document.body.style.cursor = ""
      document.body.style.userSelect = ""
    }

    handle.addEventListener("mousedown", onMouseDown)
    document.addEventListener("mousemove", onMouseMove)
    document.addEventListener("mouseup", onMouseUp)
    return () => {
      handle.removeEventListener("mousedown", onMouseDown)
      document.removeEventListener("mousemove", onMouseMove)
      document.removeEventListener("mouseup", onMouseUp)
    }
  }, [])
  /**
   * Opens the viewer immediately with the path that is already known and fills
   * the content in when it arrives, so a click is never silent while the
   * request is in flight.
   */
  const openFile = async (
    file: { fileId?: string; path?: string },
    highlight?: { line: number; end: number },
    opener = document.activeElement instanceof HTMLElement ? document.activeElement : null,
  ) => {
    if (!file.fileId || !projectId) return
    const body = chatBodyRef.current
    sourceReturn.current ??= { opener, body, scrollTop: body?.scrollTop ?? 0 }
    fileRequest.current?.abort()
    const request = new AbortController()
    fileRequest.current = request
    setFileHighlight(highlight ?? null)
    setSelectedFile({
      fileId: file.fileId,
      path: file.path ?? "",
      content: "",
    })
    setFileError("")
    setFileLoading(true)
    try {
      const response = await apiClient.get(
        `/projects/${projectId}/files/${file.fileId}/content`,
        { signal: request.signal },
      )
      if (request.signal.aborted) return
      setSelectedFile({
        fileId: file.fileId,
        path: response.data.path ?? file.path ?? "",
        content: response.data.content,
      })
    } catch (error) {
      if (request.signal.aborted) return
      console.error("Failed to fetch file content:", error)
      setFileError(getApiErrorMessage(error, "This file could not be opened."))
    } finally {
      if (!request.signal.aborted) setFileLoading(false)
    }
  }

  const closeFile = useCallback(() => {
    const origin = sourceReturn.current
    sourceReturn.current = null
    fileRequest.current?.abort()
    setUploadTour(null)
    setFileHighlight(null)
    setSelectedFile(null)
    setFileLoading(false)
    setFileError("")
    if (origin) requestAnimationFrame(() => {
      if (sourceReturn.current) return
      origin.opener?.focus({ preventScroll: true })
      if (isCompact && origin.body) origin.body.scrollTop = origin.scrollTop
    })
  }, [isCompact])

  const retryFile = () => {
    if (!selectedFile) return
    void openFile(selectedFile, fileHighlight ?? undefined)
  }

  const openTourStop = (stops: UploadTourStop[], index: number) => {
    const stop = stops[index]
    if (!stop) return
    setUploadTour({ stops, index })
    void openFile(stop, { line: stop.startLine, end: stop.endLine })
  }

  const startUploadTour = async () => {
    if (!projectId || uploadTourLoading) return
    tourRequest.current?.abort()
    const request = new AbortController()
    tourRequest.current = request
    setUploadTourLoading(true)
    setUploadTourError("")
    try {
      const { data } = await apiClient.get<{ stops: UploadTourStop[] }>(
        `/projects/${projectId}/upload-tour`, { signal: request.signal },
      )
      if (!request.signal.aborted) openTourStop(data.stops, 0)
    } catch (error) {
      if (!request.signal.aborted) {
        setUploadTourError(getApiErrorMessage(error, "Could not load the upload workflow tour."))
      }
    } finally {
      if (!request.signal.aborted) setUploadTourLoading(false)
    }
  }

  const draftTourQuestion = (question: string) => {
    closeFile()
    goToTab("chat")
    chat.setInput(chat.input.trim() ? `${chat.input.trimEnd()}\n\n${question}` : question)
    requestAnimationFrame(() => chatInputRef.current?.focus())
  }

  /**
   * Switching modes. The tab is part of the URL, so this is a navigation —
   * the browser back button and a reload both land on the same mode. The
   * sidebar follows the workspace instead of fighting it: it stays for the
   * modes that use it, folds for the ones that want the width, and on
   * compact layouts choosing a mode also dismisses the drawer it was opened
   * from.
   */
  const handleSelectTab = useCallback(
    (tab: TabId) => {
      goToTab(tab)
    },
    [goToTab],
  )

  const openCitation: CitationClickHandler = (path, startLine, endLine, fileId) => {
    const opener = citationOpener.current
    citationOpener.current = null
    setSelectedCitation(null)
    void openFile({ fileId, path }, { line: startLine, end: endLine }, opener ?? undefined)
  }

  const attachLines = (startLine: number, endLine: number) => {
    if (!selectedFile || fileLoading || fileError) return
    chat.setAttachment({ path: selectedFile.path, selection: { fileId: selectedFile.fileId, startLine, endLine } })
    setDeepInvestigate(false)
    if (isCompact) closeFile()
    goToTab("chat")
  }

  const handleSelectSession = (sessionId: string) => {
    chat.selectSession(sessionId)
    handleSelectTab("chat")
    // On phones the drawer would otherwise stay open over the conversation the
    // user just chose.
    closeDrawerIfCompact()
  }

  const handleCreateSession = () => {
    chat.createNewSession()
    handleSelectTab("chat")
    if (sidebarCollapsed) setSidebarCollapsed(false)
  }

  const closeTopLayer = useCallback((): boolean => {
    if (selectedCitation || (selectedFile && isCompact)) return false
    if (styleEditorOpen) {
      setStyleEditorOpen(false)
      return true
    }
    if (shortcutsOpen) {
      setShortcutsOpen(false)
      return true
    }
    if (selectedFile) {
      closeFile()
      return true
    }
    if (isCompact && !sidebarCollapsed) {
      setSidebarCollapsed(true)
      document.getElementById("chat-history-toggle")?.focus()
      return true
    }
    return false
  }, [
    selectedFile,
    closeFile,
    selectedCitation,
    styleEditorOpen,
    shortcutsOpen,
    isCompact,
    sidebarCollapsed,
  ])

  useKeyboardShortcuts({
    activeTab,
    onTabChange: handleSelectTab,
    chatInputRef,
    onCloseTopLayer: closeTopLayer,
  })

  // Guard AFTER all hooks so hook ordering stays stable across renders.
  if (!projectId || currentProject?.error) {
    return (
      <div className="chat-container chat-unavailable">
        <main className="chat-main" id="main-content" tabIndex={-1}>
          <div className="empty-chat-container">
            <h1>Project unavailable</h1>
            <p role="alert">{currentProject?.error || "This project link is incomplete."}</p>
            <div className="chat-recovery-actions">
              {projectId && (
                <button
                  type="button"
                  className="ui-btn ui-btn-primary"
                  onClick={() => {
                    setProjectInfo(null)
                    setProjectAttempt(attempt => attempt + 1)
                  }}
                >
                  Retry
                </button>
              )}
              <Link className="ui-btn ui-btn-neutral" to="/dashboard">Back to projects</Link>
            </div>
          </div>
        </main>
      </div>
    )
  }
  // Only chat and files have anything to show in the side column; every other
  // mode uses the whole workspace.
  const showSidebar = SIDEBAR_MODES.includes(activeTab)

  return (
    <div className={`chat-container${selectedFile && !isCompact ? " chat-with-source" : ""}`}>
      {/* The toolbar spans the whole shell — never the main column alone —
          so its horizontal position is identical whether or not the current
          mode renders a sidebar. Only the grid columns below react to it. */}
      <ChatHeader
        projectId={projectId}
        projectName={projectName}
        projectStatus={projectStatus}
        activeTab={activeTab}
        sidebarCollapsed={sidebarCollapsed}
        onToggleSidebar={() => setSidebarCollapsed(!sidebarCollapsed)}
        showSidebarToggle={showSidebar}
        shortcutsOpen={shortcutsOpen}
        onToggleShortcuts={toggleShortcuts}
      />

      {/* Drawer scrim: only exists while the sidebar overlays the workspace. */}
      {isCompact && showSidebar && !sidebarCollapsed && (
        <button
          type="button"
          className="sidebar-backdrop"
          aria-label="Close navigation"
          tabIndex={-1}
          onClick={() => setSidebarCollapsed(true)}
        />
      )}

      {showSidebar && (
        <ChatSidebar
          sessions={chat.sessions}
          activeSession={chat.activeSession}
          conversationsLoading={chat.conversationsLoading}
          conversationsError={chat.conversationsError}
          onRetryConversations={chat.retryConversations}
          onSelectSession={handleSelectSession}
          onCreateSession={handleCreateSession}
          onDeleteSession={chat.deleteSession}
          renamingSessionId={chat.renamingSessionId}
          renameTitle={chat.renameTitle}
          onRenameTitleChange={chat.setRenameTitle}
          onStartRenaming={chat.startRenaming}
          onSaveRenaming={chat.saveSessionTitle}
          onCancelRenaming={() => chat.setRenamingSessionId(null)}
          collapsed={sidebarCollapsed}
          width={sidebarWidth}
          resizeHandleRef={resizeHandleRef}
        />
      )}

      {/* Main Workspace — one shell, many modes */}
      <main className={`chat-main ${showSidebar ? "" : "sidebar-free"}`} id="main-content" tabIndex={-1} inert={isCompact && showSidebar && !sidebarCollapsed}>
        {activeTab === "chat" ? (
          <>
            {/* Conversation Stream or Purposeful Empty State */}
            <div className="chat-body" ref={chatBodyRef}>
              {chat.historyLoading ? (
                <p role="status">Loading conversation…</p>
              ) : chat.historyError ? (
                <div role="alert">
                  <p>{chat.historyError}</p>
                  <button type="button" className="ui-btn ui-btn-neutral" onClick={chat.retryHistory}>Retry</button>
                </div>
              ) : chat.messages.length === 0 ? (
                <ChatEmptyState
                  projectName={projectName}
                  onPrompt={chat.sendQuery}
                  onNavigate={handleSelectTab}
                  onStartUploadTour={projectStatus === "ready" ? startUploadTour : undefined}
                  uploadTourLoading={uploadTourLoading}
                  uploadTourError={uploadTourError}
                />
              ) : (
                <MessageList
                  messages={chat.messages}
                  loading={chat.loading}
                  error={chat.error}
                  onCitationClick={(citation, opener) => {
                    citationOpener.current = opener
                    setSelectedCitation(citation)
                  }}
                  onOpenCitation={openCitation}
                  getCitationVersion={getCitationVersion}
                  scrollContainerRef={chatBodyRef}
                  onRetry={chat.retry}
                  onRegenerate={() => void chat.regenerate({ deep: deepInvestigate })}
                />
              )}
            </div>

            {/* Modern AI Chat Composer */}
            {!chat.historyLoading && !chat.historyError && <ChatComposer
              ref={chatInputRef}
              value={chat.input}
              onChange={chat.setInput}
              onSend={() => chat.sendQuery(chat.input, { deep: deepInvestigate })}
              onStop={chat.stop}
              loading={chat.loading}
              deepInvestigate={deepInvestigate}
              onToggleDeep={() => setDeepInvestigate((prev) => !prev)}
              contextPercent={chat.contextPercent}
              onOpenStyle={() => setStyleEditorOpen(true)}
              attachment={chat.attachment}
              onRemoveAttachment={() => chat.setAttachment(null)}
            />}
          </>
        ) : (
          <div className="workspace-body">
            {/* Keyed by mode so each switch replays the subtle enter
                transition instead of changing content in place. */}
            <WorkspaceMode
              key={activeTab}
              title={WORKSPACE_MODES[activeTab].title}
              description={WORKSPACE_MODES[activeTab].description}
              icon={WORKSPACE_MODES[activeTab].icon}
            >
              {activeTab === "files" && (
                <FilesMode
                  tree={fileTree}
                  loading={filesLoading}
                  error={filesError}
                  onRetry={fetchFileTree}
                  onFileClick={openFile}
                />
              )}
              {activeTab === "search" && (
                <SearchPanel projectId={projectId} onFileClick={openFile} />
              )}
              {activeTab === "flows" && (
                <FlowsMode key={projectId} projectId={projectId} onSource={openFile} />
              )}
              {activeTab === "analyze" && (
                <AnalyzeMode
                  projectId={projectId}
                  onCitationClick={openCitation}
                />
              )}
            </WorkspaceMode>
          </div>
        )}
      </main>

      {projectId && (
        <AnswerStyleEditor
          projectId={projectId}
          isOpen={styleEditorOpen}
          onClose={() => setStyleEditorOpen(false)}
        />
      )}

      {projectId && selectedCitation && (
        <CitationModal
          key={projectId}
          projectId={projectId}
          citation={selectedCitation}
          version={getCitationVersion(selectedCitation)}
          onClose={closeCitation}
          onOpenFile={openCitation}
        />
      )}

      <FilePreview
        file={selectedFile}
        destination={selectedFile && currentProject?.githubRepository && currentProject.publishedCommitSha ? {
          projectId: currentProject.id,
          fileId: selectedFile.fileId,
          repository: currentProject.githubRepository,
          commit: currentProject.publishedCommitSha,
          answer: [...chat.messages].reverse().find(m => m.role === "assistant" && !m.stopped)?.content ?? "",
        } : undefined}
        projectId={projectId}
        inline={!isCompact}
        loading={fileLoading}
        error={fileError}
        highlightLine={fileHighlight?.line}
        highlightEnd={fileHighlight?.end}
        sourceContext={uploadTour && (
          <UploadTourControls
            index={uploadTour.index}
            onSelect={(index) => openTourStop(uploadTour.stops, index)}
            onAsk={draftTourQuestion}
          />
        )}
        onRetry={retryFile}
        onClose={closeFile}
        onAttach={attachLines}
        onOpenCaller={site => {
          setUploadTour(null)
          void openFile(site, { line: site.line, end: site.line })
        }}
      />
    </div>
  )
}

export default ChatPage
