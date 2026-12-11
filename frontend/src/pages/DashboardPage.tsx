import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import AppHeader from '../components/AppHeader';
import SourceExample from '../components/SourceExample';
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

const needsAttention = (project: Project) =>
  !isIndexingProject(project) && (
    project.status !== 'ready' || project.latestJobStatus === 'error' ||
    project.latestJobStatus === 'cancelled'
  );

const projectFilters = {
  all: { label: 'All projects', matches: () => true },
  ready: { label: 'Ready to explore', matches: (project: Project) => project.status === 'ready' },
  indexing: { label: 'Indexing now', matches: isIndexingProject },
  attention: { label: 'Needs attention', matches: needsAttention },
};

/**
 * Order the list by what needs attention, not by recency alone: projects that
 * are indexing or failed come first, because they are the ones waiting on
 * something. Everything else follows, most recently touched first.
 */
const sortProjects = (list: Project[]): Project[] => {
  const touchedAt = (project: Project) =>
    new Date(projectTimestamp(project.updatedAt, project.createdAt)).getTime() || 0;

  return [...list].sort((a, b) => {
    const attention = Number(isIndexingProject(b) || needsAttention(b)) -
      Number(isIndexingProject(a) || needsAttention(a));
    if (attention !== 0) return attention;
    return touchedAt(b) - touchedAt(a);
  });
};

const DashboardPage: React.FC = () => {
  const { toast } = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const query = searchParams.get('q') ?? '';
  const filterParam = searchParams.get('status');
  const filter = filterParam === 'ready' || filterParam === 'indexing' || filterParam === 'attention'
    ? filterParam
    : 'all';
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [uploadProject, setUploadProject] = useState<Project | undefined>();
  const closeImport = useCallback(() => {
    setShowModal(false);
    setUploadProject(undefined);
  }, []);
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
      // Close any row delete confirmation when clicking elsewhere
      const target = event.target as Element;
      if (!target.closest('.project-row-confirm, .project-row-menu')) {
        setDeleteProjectId(null);
      }
    };
    
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // Escape backs out of the most transient layer first.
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

  const normalizedQuery = query.trim().toLowerCase();
  const visibleProjects = projects.filter(project =>
    projectFilters[filter].matches(project) && project.name.toLowerCase().includes(normalizedQuery));
  const readyCount = projects.filter(projectFilters.ready.matches).length;
  const indexingCount = projects.filter(isIndexingProject).length;

  return (
    <div className="dashboard-page">
      <AppHeader />

      <main className="app-content dashboard-main" id="main-content" tabIndex={-1}>
        <section className="app-hero dashboard-hero" aria-labelledby="dashboard-title">
          <div className="app-hero-copy view-enter">
            <h1 id="dashboard-title" className="app-title">Get to know<br className="dashboard-title-break" /> your codebase.</h1>
            <p>Import a repository, ask how it works, and follow each answer back to the source.</p>
            <div className="app-hero-actions">
              <button className="ui-btn ui-btn-primary" onClick={() => setShowModal(true)}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                  <path d="M12 5v14M5 12h14" />
                </svg>
                New project
              </button>
              <Link className="ui-btn hero-secondary" to="/guide">View guide <span aria-hidden="true">↗</span></Link>
            </div>
          </div>
          <SourceExample />
        </section>

        {!loading && !loadError && projects.length > 0 && (
          <dl className="project-metrics" aria-label="Project totals">
            <div><dt>Total projects</dt><dd>{projects.length}</dd></div>
            <div><dt>Ready to explore</dt><dd>{readyCount}</dd></div>
            <div><dt>Indexing now</dt><dd>{indexingCount}</dd></div>
          </dl>
        )}

        <section className="dashboard-library" aria-labelledby="projects-title">
          <div className="dashboard-title-row">
            <div>
              <h2 id="projects-title" className="dashboard-title">Your projects</h2>
              <p className="dashboard-subtitle" aria-live="polite">
                {projects.length > 0 ? `Showing ${visibleProjects.length} of ${projects.length} projects` : 'Open a project to explore its indexed source.'}
              </p>
            </div>
            {!loading && !loadError && projects.length > 0 && (
              <div className="project-filters">
                <label className="project-search">
                  <span className="sr-only">Search projects</span>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                    <circle cx="11" cy="11" r="7" /><path d="m16 16 5 5" />
                  </svg>
                  <input className="ui-input" type="search" placeholder="Search projects" value={query}
                    onChange={event => {
                      const value = event.target.value;
                      setSearchParams(params => {
                        if (value) params.set('q', value);
                        else params.delete('q');
                        return params;
                      }, { replace: true });
                    }}
                  />
                </label>
                <label>
                  <span className="sr-only">Project status</span>
                  <select className="ui-input ui-select" value={filter}
                    onChange={event => {
                      const value = event.target.value;
                      setSearchParams(params => {
                        if (value === 'all') params.delete('status');
                        else params.set('status', value);
                        return params;
                      }, { replace: true });
                    }}
                  >
                    {Object.entries(projectFilters).map(([value, item]) => (
                      <option key={value} value={value}>{item.label}</option>
                    ))}
                  </select>
                </label>
              </div>
            )}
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
        ) : visibleProjects.length === 0 ? (
          <StateView variant="empty" message="No projects match these filters."
            action={{ label: 'Clear filters', onClick: () => setSearchParams({}, { replace: true }) }}
          />
        ) : (
          <div className="project-list">
            {visibleProjects.map((project, index) => {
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
                style={{ '--row-index': Math.min(index, 4) } as React.CSSProperties}
                onClick={() => openProject(project)}
              >
                {isIndexing && (
                  <div
                    className={`project-row-fill${hasPercent ? '' : ' project-row-fill-indeterminate'}`}
                    style={hasPercent ? { '--indexing-progress': Math.min(100, percent) / 100 } as React.CSSProperties : undefined}
                    aria-hidden="true"
                  />
                )}
                <div className="project-row-icon">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
                  </svg>
                </div>

                <div className="project-row-info">
                  {project.status === 'ready' ? (
                    <Link
                      className="project-row-name"
                      to={`/projects/${project.id}`}
                      onClick={event => event.stopPropagation()}
                    >
                      {project.name}
                    </Link>
                  ) : (
                  <button
                    type="button"
                    className="project-row-name"
                    onClick={event => {
                      event.stopPropagation();
                      openProject(project);
                    }}
                    title={
                      isIndexing
                        ? 'Project is still indexing — click to see progress'
                        : 'Choose a codebase to index'
                    }
                  >
                    {project.name}
                  </button>
                  )}
                  <div className="project-row-meta">
                    {project.publishedCommitSha && (
                      <details className="project-commit" onClick={event => event.stopPropagation()}>
                        <summary>Published <code>{project.publishedCommitSha.slice(0, 7)}</code></summary>
                        <code>{project.publishedCommitSha}</code>
                      </details>
                    )}
                    <span
                      className={`status-pill status-${isIndexing ? 'processing' : project.status}`}
                      title={project.errorMessage || undefined}
                    >
                      {indexingLabel}
                    </span>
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
        </section>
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
