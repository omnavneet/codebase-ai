import React, { useCallback, useState, useRef } from 'react';
import apiClient from '../services/apiClient';
import { getApiErrorMessage } from '../utils/apiError';
import Dialog from './Dialog';
import { ProgressBar } from './PanelKit';
import './Modal.css';

interface NewProjectModalProps {
  onClose: () => void;
  project?: { id: string; name: string };
  onCreated?: () => void;
  /** Called after the upload is accepted (202) so the dashboard can refresh. */
  onUploaded?: () => void;
}

const MAX_ZIP_BYTES = 50 * 1024 * 1024;

const uploadIcon = (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <polyline points="17 8 12 3 7 8" />
    <line x1="12" y1="3" x2="12" y2="15" />
  </svg>
);

const NewProjectModal: React.FC<NewProjectModalProps> = ({ onClose, onUploaded, onCreated, project }) => {
  const [name, setName] = useState(project?.name ?? '');
  const [projectId, setProjectId] = useState(project?.id);
  const [file, setFile] = useState<File | null>(null);
  const [source, setSource] = useState<'zip' | 'github'>('zip');
  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const closeWhenIdle = useCallback(() => { if (!loading) onClose(); }, [loading, onClose]);

  /** Validation lives in one place so picking and dropping behave identically. */
  const acceptFile = (selectedFile: File | undefined | null) => {
    if (!selectedFile) return;
    if (!selectedFile.name.toLowerCase().endsWith('.zip')) {
      setError('Only ZIP archives can be indexed.');
      return;
    }
    if (selectedFile.size > MAX_ZIP_BYTES) {
      setError('That archive is larger than 50 MB.');
      return;
    }
    setFile(selectedFile);
    setError('');
  };

  const handleFileSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    acceptFile(event.target.files?.[0]);
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (loading) return;

    if (!name.trim()) {
      setError('Project name is required');
      return;
    }

    if (source === 'zip' && !file) {
      setError('Please select a ZIP file');
      return;
    }
    if (source === 'github' && !/^https:\/\/github\.com\/[\w-]+\/[\w.-]+\/?$/i.test(url.trim())) {
      setError('Enter a repository URL such as https://github.com/owner/repository.');
      return;
    }

    setLoading(true);
    setError('');

    let pid = projectId;
    try {
      if (!pid) {
        const createResponse = await apiClient.post<{ id: string }>('/projects', { name: name.trim() });
        pid = createResponse.data.id;
        setProjectId(pid);
        onCreated?.();
      }

      if (source === 'github') {
        await apiClient.post(`/projects/${pid}/import/github`, { url: url.trim() });
      } else if (file) {
        const formData = new FormData();
        formData.append('file', file);
        await apiClient.post(`/projects/${pid}/upload`, formData, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
      }

      onUploaded?.();
      onClose();
    } catch (err) {
      setError(getApiErrorMessage(err, pid ? 'Could not import the codebase' : 'Failed to create project'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog labelledBy="new-project-title" onClose={closeWhenIdle}>
      <div className="modal-header">
        <h2 className="modal-title" id="new-project-title">
          {projectId ? 'Import codebase' : 'New project'}
        </h2>
      </div>

      <form className="modal-form" onSubmit={handleSubmit}>
        <div className="form-group">
          <label className="form-label" htmlFor="projectName">
            Project name
          </label>
          <input
            id="projectName"
            type="text"
            className="form-input"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              if (error) setError('');
            }}
            placeholder="payments-service"
            required
            autoFocus
            disabled={loading || Boolean(projectId)}
          />
        </div>

        <fieldset className="import-source" disabled={loading}>
          <legend className="form-label">Codebase source</legend>
          {(['zip', 'github'] as const).map(option => (
            <label key={option}>
              <input type="radio" name="source" value={option} checked={source === option}
                onChange={() => { setSource(option); setError(''); }} />
              {option === 'zip' ? 'ZIP archive' : 'Public GitHub repo'}
            </label>
          ))}
        </fieldset>

        {source === 'github' ? (
          <div className="form-group">
            <label className="form-label" htmlFor="repo-url">Repository URL</label>
            <input id="repo-url" className="form-input" type="url" value={url}
              placeholder="https://github.com/owner/repository" required maxLength={512}
              aria-describedby="repo-hint" disabled={loading} autoCapitalize="none" spellCheck={false}
              onChange={event => { setUrl(event.target.value); setError(''); }} />
            <small className="upload-hint" id="repo-hint">Imports the latest commit on the default branch.</small>
          </div>
        ) : (
          <div className="form-group">
            <input
              ref={fileInputRef}
              type="file"
              accept=".zip"
              onChange={handleFileSelect}
              className="sr-only"
              aria-label="ZIP archive file"
              tabIndex={-1}
            />
            <button
              type="button"
              className={`upload-area ${dragActive ? 'dragging' : ''}`}
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(event) => {
                event.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDragActive(false);
                acceptFile(event.dataTransfer.files?.[0]);
              }}
              disabled={loading}
            >
              <span className="upload-icon" aria-hidden="true">
                {uploadIcon}
              </span>
              <span className="upload-text">{file ? file.name : 'Choose a ZIP, or drop one here'}</span>
              <span className="upload-hint">
                {file
                  ? `${(file.size / 1024 / 1024).toFixed(1)} MB · ready to upload`
                  : 'ZIP only · up to 50 MB'}
              </span>
            </button>
          </div>
        )}

        {error && (
          <p className="ui-field-error" role="alert">
            {error}
          </p>
        )}

        {loading && (
          <ProgressBar stage={source === 'github' ? 'importing' : 'uploading'} loading showCancel={false} />
        )}

        <div className="modal-actions">
          <button
            type="button"
            className="ui-btn ui-btn-neutral"
            onClick={onClose}
            disabled={loading}
          >
            Cancel
          </button>
          <button
            type="submit"
            className="ui-btn ui-btn-primary"
            disabled={loading}
            aria-busy={loading}
          >
            {loading ? 'Importing…' : projectId ? 'Start indexing' : 'Create project'}
          </button>
        </div>
      </form>
    </Dialog>
  );
};

export default NewProjectModal;
