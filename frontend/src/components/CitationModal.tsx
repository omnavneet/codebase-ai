import React, { useEffect, useState } from 'react';
import Dialog from './Dialog';
import { FilePreviewCode } from './FilePreview';
import { CopyButton } from './PanelKit';
import type { CitationClickHandler } from './citationUtils';
import type { Citation } from '../pages/chat/types';
import { citationVersionLabels, type CitationVersion } from '../pages/chat/useCitationVersions';
import apiClient from '../services/apiClient';
import './Modal.css';

interface CitationModalProps {
  projectId: string;
  citation: Citation;
  version: CitationVersion;
  onClose: () => void;
  onOpenFile: CitationClickHandler;
}

function ComparisonPane({ projectId, fileId, title, highlightLine, highlightEnd }: {
  projectId: string;
  fileId: string | null;
  title: string;
  highlightLine?: number;
  highlightEnd?: number;
}) {
  const [read, setRead] = useState<{ content: string } | { error: true }>();
  useEffect(() => {
    if (!fileId) return;
    const request = new AbortController();
    apiClient.get<{ content: string }>(`/projects/${projectId}/files/${fileId}/content`, { signal: request.signal })
      .then(({ data }) => {
        if (!request.signal.aborted) setRead({ content: data.content });
      }, () => {
        if (!request.signal.aborted) setRead({ error: true });
      });
    return () => request.abort();
  }, [projectId, fileId]);

  return (
    <section className="citation-comparison-pane" aria-label={title}>
      <h3>{title}</h3>
      {!fileId ? (
        <p className="citation-missing">This path was removed from the compared index.</p>
      ) : !read ? (
        <p className="citation-missing" role="status">Loading file…</p>
      ) : 'error' in read ? (
        <p className="citation-missing" role="alert">Could not load this version.</p>
      ) : (
        <FilePreviewCode content={read.content} highlightLine={highlightLine} highlightEnd={highlightEnd} />
      )}
    </section>
  );
}

const CitationModal: React.FC<CitationModalProps> = ({
  projectId,
  citation,
  version,
  onClose,
  onOpenFile,
}) => {
  const [comparison, setComparison] = useState<{ originalId: string; currentId: string | null; version: CitationVersion }>();
  const shownVersion = comparison?.version ?? version;

  const path = ('path' in shownVersion ? shownVersion.path : null) ?? citation.file_path ?? '';
  const fileId = citation.file_id;
  const segments = path.split('/');
  const name = segments[segments.length - 1] || 'Code snippet';
  const folder = segments.length > 1 ? segments.slice(0, -1).join('/') : '';

  return (
    <Dialog labelledBy="citation-title" onClose={onClose} size="wide">
      <div className="modal-header file-preview-header">
        <div className="file-preview-heading">
          {folder && <span className="file-preview-folder">{folder}/</span>}
          <h2 className="file-preview-title" id="citation-title">
            {name}
          </h2>
          <p className="file-preview-meta">
            Cited lines {citation.start_line}–{citation.end_line}
          </p>
          <p className="file-preview-meta" role="status">{citationVersionLabels[shownVersion.status]}</p>
        </div>

        <div className="file-preview-tools citation-preview-tools">
          {!comparison && citation.content && <CopyButton text={citation.content} label="Copy snippet" />}
          {!comparison && path && fileId && (
            <button
              type="button"
              className="ui-btn ui-btn-ghost ui-btn-sm"
              onClick={() => onOpenFile(path, citation.start_line, citation.end_line, fileId)}
            >
              Open full file
            </button>
          )}
          {(comparison || ('originalFileId' in version && version.originalFileId && (version.currentFileId || version.status === 'REMOVED'))) && (
            <button
              type="button"
              className="ui-btn ui-btn-neutral ui-btn-sm"
              onClick={() => {
                if (comparison) setComparison(undefined);
                else if ('originalFileId' in version && version.originalFileId) {
                  setComparison({ originalId: version.originalFileId, currentId: version.currentFileId, version });
                }
              }}
            >
              {comparison ? 'Back to snippet' : 'Compare versions'}
            </button>
          )}
          <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm" onClick={onClose}>Close</button>
        </div>
      </div>

      {comparison ? (
        <div className="citation-comparison">
          <ComparisonPane projectId={projectId} fileId={comparison.originalId} title="Cited version"
            highlightLine={citation.start_line} highlightEnd={citation.end_line} />
          <ComparisonPane projectId={projectId} fileId={comparison.currentId} title="Compared version" />
        </div>
      ) : citation.content ? (
        <pre className="file-preview-code">{citation.content}</pre>
      ) : (
        <p className="citation-missing">
          This snippet is no longer available in the indexed source.
        </p>
      )}
    </Dialog>
  );
};

export default CitationModal;
