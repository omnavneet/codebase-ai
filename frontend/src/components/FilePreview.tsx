import React, { useEffect, useMemo, useRef, useState } from 'react';
import GitHubReview, { type Destination } from './GitHubReview';
import Dialog from './Dialog';
import FileCallers from './FileCallers';
import { CopyButton } from './PanelKit';
import './Modal.css';

interface FilePreviewProps {
  file: { fileId: string; path: string; content: string } | null;
  projectId?: string;
  destination?: Destination;
  /**
   * True while the content request is in flight. The panel opens immediately
   * with the path it already knows and a skeleton, so clicking a file always
   * produces a visible reaction.
   */
  loading?: boolean;
  /** Set when the content request failed; keeps the panel from going blank. */
  error?: string;
  onRetry?: () => void;
  onClose: () => void;
  highlightLine?: number;
  highlightEnd?: number;
  sourceContext?: React.ReactNode;
  inline?: boolean;
  onAttach: (startLine: number, endLine: number) => void;
  onOpenCaller: (site: { fileId: string; path: string; line: number }) => void;
}

const formatBytes = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const closeIcon = (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <line x1="18" y1="6" x2="6" y2="18" />
    <line x1="6" y1="6" x2="18" y2="18" />
  </svg>
);

const splitSourceLines = (content: string) => {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  if (lines.at(-1) === '') lines.pop();
  return lines;
};

export function FilePreviewCode({ content, highlightLine, highlightEnd, onAttach, destination }: {
  destination?: Destination;
  content: string;
  highlightLine?: number;
  highlightEnd?: number;
  onAttach?: FilePreviewProps['onAttach'];
}) {
  const [review, setReview] = useState(false);
  const contentLines = useMemo(() => splitSourceLines(content), [content]);
  const codeRef = useRef<HTMLPreElement>(null);
  const requestedEnd = highlightEnd ?? highlightLine ?? 0;
  const invalidRange = highlightLine != null &&
    (!Number.isSafeInteger(highlightLine) || !Number.isSafeInteger(requestedEnd) ||
      highlightLine < 1 || requestedEnd < highlightLine || requestedEnd > contentLines.length);
  const [start, setStart] = useState(String(invalidRange ? 1 : highlightLine ?? 1));
  const [end, setEnd] = useState(String(invalidRange ? 1 : requestedEnd || 1));
  const validSelection = Number.isInteger(Number(start)) && Number.isInteger(Number(end)) &&
    Number(start) >= 1 && Number(end) >= Number(start) && Number(end) <= contentLines.length;
  const focusStart = onAttach && validSelection ? Number(start) : invalidRange ? 0 : highlightLine ?? 0;
  const focusEnd = onAttach && validSelection ? Number(end) : requestedEnd;

  useEffect(() => {
    if (!focusStart) return;
    const target = codeRef.current?.querySelector<HTMLElement>(`[data-line="${focusStart}"]`);
    target?.scrollIntoView({ block: 'center' });
  }, [focusStart, content]);

  if (review && destination) {
    return <GitHubReview target={destination} source={content} start={Number(start)} end={Number(end)}
      close={() => setReview(false)} />;
  }

  return (
    <>
      {invalidRange && <p role="status">The cited line range is unavailable in this file.</p>}
      {onAttach && contentLines.length > 0 && (
        <form className="file-preview-selection" onSubmit={event => {
          event.preventDefault();
          if (validSelection) onAttach(Number(start), Number(end));
        }}>
          <label>Start line
            <input type="number" min={1} max={contentLines.length} required value={start}
              onChange={event => setStart(event.target.value)} />
          </label>
          <label>End line
            <input type="number" min={1} max={contentLines.length} required value={end}
              onChange={event => setEnd(event.target.value)} />
          </label>
          <button type="submit" className="ui-btn ui-btn-neutral ui-btn-sm" disabled={!validSelection}>
            Attach to chat
          </button>
          {destination && <button type="button" className="ui-btn ui-btn-primary ui-btn-sm"
            disabled={!validSelection} onClick={() => setReview(true)}>Review GitHub edit</button>}
        </form>
      )}
      <pre className={`file-preview-code${onAttach ? ' file-preview-numbered' : ''}`} ref={codeRef} tabIndex={0}>
        {onAttach || focusStart > 0 ? contentLines.map((line, index) => (
          <React.Fragment key={index}>
            <span
              data-line={index + 1}
              className={focusStart > 0 && index + 1 >= focusStart && index + 1 <= focusEnd
                ? 'file-preview-line file-preview-line-focus' : 'file-preview-line'}
            >
              {line}
            </span>
            {index < contentLines.length - 1 ? '\n' : ''}
          </React.Fragment>
        )) : content}
      </pre>
    </>
  );
}

const FilePreview: React.FC<FilePreviewProps> = ({
  file,
  projectId,
  destination,
  loading = false,
  error = "",
  onRetry,
  onClose,
  highlightLine,
  highlightEnd,
  sourceContext,
  inline = false,
  onAttach,
  onOpenCaller,
}) => {
  const paneRef = useRef<HTMLElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const hasFile = file !== null;
  useEffect(() => {
    if (inline && hasFile) paneRef.current?.focus({ preventScroll: true });
  }, [hasFile, inline]);

  const stats = useMemo(() => {
    if (!file) return null;
    const bytes = new TextEncoder().encode(file.content).length;
    return {
      lines: splitSourceLines(file.content).length,
      size: formatBytes(bytes),
    };
  }, [file]);

  if (!file) return null;

  const segments = file.path.split('/');
  const name = segments[segments.length - 1] ?? file.path;
  const folder = segments.length > 1 ? segments.slice(0, -1).join('/') : '';

  const contents = (
    <>
      <div className="modal-header file-preview-header">
        <div className="file-preview-heading">
          {folder && <span className="file-preview-folder">{folder}/</span>}
          <h2 className="file-preview-title" id="file-preview-title" tabIndex={-1} ref={titleRef}>
            {name}
          </h2>
          <p className="file-preview-meta">
            {error
              ? 'Could not load this file'
              : loading || !stats
                ? 'Loading…'
                : `${stats.lines.toLocaleString()} lines · ${stats.size}`}
          </p>
        </div>

        <div className="file-preview-tools">
          {!loading && file.content && <CopyButton text={file.content} label="Copy file" />}
          <button
            type="button"
            className="ui-icon-btn"
            onClick={onClose}
            aria-label="Close file"
            title="Close (Esc)"
          >
            {closeIcon}
          </button>
        </div>
      </div>

      {sourceContext}

      {projectId && !loading && !error && (
        <FileCallers key={`${projectId}/${file.fileId}`} projectId={projectId} fileId={file.fileId}
          line={highlightLine} onOpen={site => {
            titleRef.current?.focus({ preventScroll: true });
            onOpenCaller(site);
          }} />
      )}

      {loading ? (
        <div className="file-preview-skeleton" aria-hidden="true">
          {Array.from({ length: 12 }, (_, index) => (
            <span key={index} style={{ width: `${28 + ((index * 37) % 62)}%` }} />
          ))}
        </div>
      ) : error ? (
        <div className="file-preview-error" role="alert">
          <p>{error}</p>
          {onRetry && (
            <button type="button" className="ui-btn ui-btn-neutral ui-btn-sm" onClick={onRetry}>
              Try again
            </button>
          )}
        </div>
      ) : (
        <FilePreviewCode key={file.fileId} content={file.content} highlightLine={highlightLine}
          highlightEnd={highlightEnd} onAttach={onAttach} destination={destination} />
      )}
    </>
  );

  return inline ? (
    <aside className="chat-source-pane" aria-labelledby="file-preview-title" tabIndex={-1} ref={paneRef}>
      {contents}
    </aside>
  ) : (
    <Dialog labelledBy="file-preview-title" onClose={onClose} size="wide">
      {contents}
    </Dialog>
  );
};

export default FilePreview;
