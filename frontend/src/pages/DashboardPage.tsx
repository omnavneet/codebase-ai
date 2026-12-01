import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import apiClient from '../services/apiClient';
import { getApiErrorMessage } from '../utils/apiError';
import NewProjectModal from '../components/NewProjectModal';
import IndexingProgressModal from '../components/IndexingProgressModal';
import { StateView } from '../components/PanelKit';
import { formatRelativeTime, projectTimestamp } from '../utils/relativeTime';
import './Dashboard.css';

interface Project {
  id: string;
  name: string;
  status: 'pending' | 'processing' | 'ready' | 'error';
  fileCount?: number;
  errorMessage?: string | null;
  latestJobId?: string | null;
  latestJobStatus?: 'queued' | 'processing' | 'ready' | 'error' | 'cancelled' | null;
  indexingProgressPercent?: number | null;
  publishedCommitSha?: string | null;
  createdAt: string;
  updatedAt?: string;
}

interface InFlightProgress {
  projectId: string;
  projectName: string;
  jobId: string;
}

const isIndexingProject = (project: Project) =>
  project.latestJobStatus === 'queued' || project.latestJobStatus === 'processing' ||
  (project.latestJobStatus == null && Boolean(project.latestJobId) && project.status === 'processing');

/**
 * Order the list by what needs attention, not by recency alone: projects that
 * are indexing or failed come first, because they are the ones waiting on
 * something. Everything else follows, most recently touched first.
 */
const sortProjects = (list: Project[]): Project[] => {
  const needsAttention = (project: Project) =>
    isIndexingProject(project) ||
    project.status === 'pending' ||
    project.status === 'processing' ||
    project.status === 'error';

  const touchedAt = (project: Project) =>
    new Date(projectTimestamp(project.updatedAt, project.createdAt)).getTime() || 0;

  return [...list].sort((a, b) => {
    const attention = Number(needsAttention(b)) - Number(needsAttention(a));
    if (attention !== 0) return attention;
    return touchedAt(b) - touchedAt(a);
  });
};

const DashboardPage: React.FC = () => {
  const { user, logout } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [uploadProject, setUploadProject] = useState<Project | undefined>();
  const closeImport = useCallback(() => {
    setShowModal(false);
    setUploadProject(undefined);
  }, []);
  const [menuOpen, setMenuOpen] = useState(false);
  const [deleteProjectId, setDeleteProjectId] = useState<string | null>(null);

  // A failed load must never be reported as "no projects yet".
  const [loadError, setLoadError] = useState<string | null>(null);
  // Id of the project whose delete is in flight — blocks double deletion.
  const [deletingProjectId, setDeletingProjectId] = useState<string | null>(null);
  // Project whose progress popup is open; closing keeps the job running.
  const [progressJob, setProgressJob] = useState<InFlightProgress | null>(null);

  // True once a list has been received; keeps a failed background poll from
  // replacing good data with an error panel.
  const hasProjectsRef = useRef(false);
  const listRequest = useRef(0);

  
  const menuRef = useRef<HTMLDivElement>(null);

  // Stable identity so polling effects can depend on it safely.
  /**
   * `silent` is used by the polling loop. Polling must not flip the list back
   * to skeletons: while a project is still indexing the dashboard would then
   * flicker every few seconds.
   */
  const fetchProjects = useCallback(async (options?: { silent?: boolean }) => {
    const request = ++listRequest.current;
    if (!options?.silent) setLoading(true);
    try {
      const res = await apiClient.get('/projects');
      if (request !== listRequest.current) return;
      setProjects(sortProjects(res.data));
      hasProjectsRef.current = true;
      setLoadError(null);
    } catch (err) {
      // Only report a load failure when there is nothing on screen to keep.
      if (request === listRequest.current && !hasProjectsRef.current) {
        setLoadError(
          getApiErrorMessage(err, 'Something went wrong while loading your projects.'),
        );
      }
    } finally {
      if (!options?.silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Async fetch — setState only runs after the request resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchProjects();

    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
      // Close any row delete confirmation when clicking elsewhere
      const target = event.target as Element;
      if (!target.closest('.project-row-confirm, .project-row-menu')) {
        setDeleteProjectId(null);
      }
    };
    
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // Escape backs out of the most transient layer first.
      setMenuOpen(false);
      setDeleteProjectId(null);
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Poll the projects list every 3 s ONLY while at least one project is
  // still indexing (card percent/job fields ride along in the same response,
  // so no extra requests). The effect depends on the boolean, not the array —
  // otherwise every fetch re-arms the interval.
  const hasPendingProjects = projects.some(isIndexingProject);

  useEffect(() => {
    if (!hasPendingProjects) return;

    const intervalId = window.setInterval(
      () => fetchProjects({ silent: true }),
      3000,
    );
    return () => window.clearInterval(intervalId);
  }, [hasPendingProjects, fetchProjects]);

  /**
   * Optimistic delete: the row leaves immediately, and is restored in place
   * with an explanation (plus a retry) if the server refuses.
   */
  const deleteProject = async (project: Project) => {
    if (deletingProjectId) return;

    const index = projects.findIndex(item => item.id === project.id);
    setDeletingProjectId(project.id);
    setDeleteProjectId(null);
    setProjects(current => current.filter(item => item.id !== project.id));

    try {
      await apiClient.delete(`/projects/${project.id}`);
      toast({
        tone: 'success',
        title: 'Project deleted',
        description: `${project.name} and its indexed files were removed.`,
      });
    } catch (error) {
      setProjects(current => {
        if (current.some(item => item.id === project.id)) return current;
        const restored = [...current];
        restored.splice(Math.min(index, restored.length), 0, project);
        return restored;
      });
      toast({
        tone: 'error',
        title: 'Could not delete the project',
        description: getApiErrorMessage(
          error,
          'Nothing was changed. Please try again.',
        ),
        action: { label: 'Retry', onSelect: () => void deleteProject(project) },
      });
    } finally {
      setDeletingProjectId(null);
    }
  };

  const getStatusText = (status: string) => {
    switch (status) {
      case 'ready': return 'Ready';
      case 'processing': return 'Processing';
      case 'error': return 'Error';
      case 'pending': return 'Pending';
      default: return 'Unknown';
    }
  };

  // Only ready projects open chat. A queued/processing card opens the
  // progress popup instead; an error card stays put (it has its own actions).
  const openProject = (project: Project) => {
    if (project.status === 'ready') {
      navigate(`/projects/${project.id}`);
      return;
    }
    if (isIndexingProject(project) && project.latestJobId) {
      setProgressJob({ projectId: project.id, projectName: project.name, jobId: project.latestJobId });
    } else {
      setUploadProject(project);
      setShowModal(true);
    }
  };

  return (
    <div className="dashboard-page">
      <header className="dashboard-header">
        <div className="dashboard-logo">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="16 18 22 12 16 6"></polyline>
            <polyline points="8 6 2 12 8 18"></polyline>
          </svg>
          Codebase AI
        </div>
        
        <div className="user-menu" ref={menuRef}>
          <button
            type="button"
            className="user-avatar"
            onClick={() => setMenuOpen(open => !open)}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label={`Account menu for ${user?.email ?? 'your account'}`}
          >
            {user?.email?.charAt(0).toUpperCase() || 'U'}
          </button>
          
          {menuOpen && (
            <div className="user-dropdown" role="menu">
              <div className="user-dropdown-email" title={user?.email}>
                {user?.email}
              </div>
              <button
                type="button"
                className="user-dropdown-item"
                role="menuitem"
                onClick={() => navigate('/settings')}
              >
                Settings
              </button>
              <button
                type="button"
                className="user-dropdown-item"
                role="menuitem"
                onClick={logout}
              >
                Sign out
              </button>
            </div>
          )}
        </div>
      </header>

      <main className="dashboard-main">
        <div className="dashboard-title-row">
          <div>
            <h1 className="dashboard-title">Projects</h1>
            <p className="dashboard-subtitle">Manage and explore your codebases</p>
          </div>
          <button className="ui-btn ui-btn-primary" onClick={() => setShowModal(true)}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <line x1="12" y1="5" x2="12" y2="19"></line>
              <line x1="5" y1="12" x2="19" y2="12"></line>
            </svg>
            New Project
          </button>
        </div>

        {loading ? (
          <StateView variant="loading" message="Loading projects…" />
        ) : loadError ? (
          <StateView
            variant="error"
            message={loadError}
            onRetry={() => void fetchProjects()}
          />
        ) : projects.length === 0 ? (
          <StateView
            variant="empty"
            message="Create your first project from a ZIP or a public GitHub repository."
            action={{
              label: 'Create Project',
              onClick: () => setShowModal(true),
            }}
          />
        ) : (
          <div className="project-list">
            {projects.map((project, index) => {
              const isIndexing = isIndexingProject(project);
              const percent = project.indexingProgressPercent ?? 0;
              // A zero percent means "no heartbeat yet" — shimmer instead of a
              // misleading empty or full solid bar.
              const hasPercent = isIndexing && percent > 0;
              const indexingLabel = !isIndexing
                ? getStatusText(project.status)
                : hasPercent
                  ? `Indexing ${Math.round(percent)}%`
                  : 'Queued';
              const isCancelled = project.latestJobStatus === 'cancelled';
              const uploadFailed = !isIndexing && (project.status === 'error' ||
                project.latestJobStatus === 'error' || isCancelled);
              return (
              <div
                key={project.id}
                className="project-row"
                style={{ '--row-index': index } as React.CSSProperties}
                onClick={() => openProject(project)}
              >
                {isIndexing && (
                  <div
                    className={`project-row-fill${hasPercent ? '' : ' project-row-fill-indeterminate'}`}
                    style={hasPercent ? { width: `${Math.min(100, percent)}%` } : undefined}
                    aria-hidden="true"
                  />
                )}
                <div className="project-row-icon">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
                  </svg>
                </div>

                <div className="project-row-info">
                  {/* The row is clickable for convenience; this button is the
                      accessible, keyboard-reachable control. */}
                  <button
                    type="button"
                    className="project-row-name"
                    onClick={event => {
                      event.stopPropagation();
                      openProject(project);
                    }}
                    title={
                      project.status === 'ready'
                        ? 'Open the project'
                        : isIndexing
                        ? 'Project is still indexing — click to see progress'
                        : 'Choose a codebase to index'
                    }
                  >
                    {project.name}
                  </button>
                  <div className="project-row-meta">
                    {project.publishedCommitSha && (
                      <details className="project-commit" onClick={event => event.stopPropagation()}>
                        <summary>Published <code>{project.publishedCommitSha.slice(0, 7)}</code></summary>
                        <code>{project.publishedCommitSha}</code>
                      </details>
                    )}
                    {(project.status !== 'ready' || isIndexing) && (
                      <span
                        className={`status-pill status-${isIndexing ? 'processing' : project.status}`}
                        title={project.errorMessage || undefined}
                      >
                        {indexingLabel}
                      </span>
                    )}
                    {isIndexing && project.status === 'ready' && project.latestJobId && (
                      <button
                        type="button"
                        className="ui-btn ui-btn-neutral ui-btn-sm"
                        onClick={event => {
                          event.stopPropagation();
                          if (project.latestJobId) setProgressJob({
                            projectId: project.id, projectName: project.name, jobId: project.latestJobId,
                          });
                        }}
                      >
                        View progress
                      </button>
                    )}
                    {uploadFailed && (
                      <span className={`project-row-error${isCancelled ? ' project-row-error-neutral' : ''}`}
                        title={project.errorMessage || undefined}>
                        {project.errorMessage || (isCancelled ? 'Indexing cancelled' : 'Indexing failed')}
                      </span>
                    )}
                    {!uploadFailed && (project.status !== 'pending' || isIndexing) && (
                      <>
                        <span>{project.fileCount || 0} files</span>
                        <span>
                          Updated{' '}
                          {formatRelativeTime(
                            projectTimestamp(project.updatedAt, project.createdAt),
                          )}
                        </span>
                      </>
                    )}
                    {!isIndexing && (
                      <button type="button" className="ui-btn ui-btn-neutral ui-btn-sm"
                        onClick={event => {
                          event.stopPropagation();
                          setUploadProject(project);
                          setShowModal(true);
                        }}>
                        {uploadFailed ? 'Retry import' : project.status === 'ready' ? 'Re-index' : 'Import codebase'}
                      </button>
                    )}
                  </div>
                </div>

                {deleteProjectId === project.id ? (
                  <div
                    className="project-row-confirm"
                    role="group"
                    aria-label={`Confirm deleting ${project.name}`}
                    onClick={event => event.stopPropagation()}
                  >
                    <span>Delete permanently?</span>
                    <button
                      type="button"
                      className="ui-btn ui-btn-danger ui-btn-sm"
                      disabled={deletingProjectId === project.id}
                      aria-busy={deletingProjectId === project.id}
                      onClick={() => deleteProject(project)}
                    >
                      {deletingProjectId === project.id ? (
                        <>
                          <span className="spinner spinner-xs" aria-hidden="true" />
                          Deleting…
                        </>
                      ) : (
                        'Delete'
                      )}
                    </button>
                    <button
                      type="button"
                      className="ui-btn ui-btn-neutral ui-btn-sm"
                      onClick={() => setDeleteProjectId(null)}
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="project-row-menu"
                    aria-label={`Delete ${project.name}`}
                    title="Delete project"
                    disabled={deletingProjectId === project.id}
                    onClick={event => {
                      event.stopPropagation();
                      setDeleteProjectId(project.id);
                    }}
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="3 6 5 6 21 6"></polyline>
                      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                    </svg>
                  </button>
                )}
              </div>
              );
            })}
          </div>
        )}
      </main>

      {showModal && (
        <NewProjectModal
          project={uploadProject}
          onClose={closeImport}
          onCreated={() => fetchProjects({ silent: true })}
          onUploaded={() => fetchProjects({ silent: true })}
        />
      )}

      {progressJob && (
        <IndexingProgressModal
          projectId={progressJob.projectId}
          projectName={progressJob.projectName}
          jobId={progressJob.jobId}
          onClose={() => setProgressJob(null)}
        />
      )}
    </div>
  );
};

export default DashboardPage;
