import { useEffect, useRef, useState } from 'react';
import apiClient from '../services/apiClient';
import { getApiErrorMessage } from '../utils/apiError';

interface Declaration {
  id: string;
  name: string;
  parentSymbol: string | null;
  startLine: number;
  endLine: number;
}

interface CallSite {
  fileId: string;
  path: string;
  line: number;
  column: number;
  preview: string;
  reason: 'dynamic' | 'ambiguous' | null;
}

interface Analysis {
  status: 'complete' | 'incomplete' | 'unsupported';
  callers: CallSite[];
  unresolved: CallSite[];
  skippedFiles: number;
  truncated: boolean;
}

type OpenSite = (site: CallSite) => void;

function CallSites({ sites, onOpen }: { sites: CallSite[]; onOpen: OpenSite }) {
  const byFile = new Map<string, CallSite[]>();
  for (const site of sites) {
    const group = byFile.get(site.fileId);
    if (group) group.push(site);
    else byFile.set(site.fileId, [site]);
  }

  return (
    <ul className="file-caller-groups">
      {Array.from(byFile, ([fileId, group]) => (
        <li key={fileId}>
          <strong>{group[0].path}</strong>
          <ul>
            {group.map(site => (
              <li key={`${site.line}:${site.column}:${site.reason}`}>
                <button type="button" className="ui-btn ui-btn-neutral ui-btn-sm file-caller-site"
                  onClick={() => onOpen(site)}>
                  <span>Line {site.line}{site.reason && ` (${site.reason})`}</span>
                  <code>{site.preview}</code>
                </button>
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}

function CallerResults({ url, onOpen }: { url: string; onOpen: OpenSite }) {
  const request = useRef<AbortController | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [analysis, setAnalysis] = useState<Analysis>();
  useEffect(() => () => request.current?.abort(), []);

  const findCallers = async () => {
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError('');
    try {
      const { data } = await apiClient.get<Analysis>(url, { signal: controller.signal });
      if (!controller.signal.aborted) setAnalysis(data);
    } catch (error) {
      if (!controller.signal.aborted) setError(getApiErrorMessage(error, 'Could not analyze callers.'));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  };

  return (
    <>
      {!analysis && <button type="button" className="ui-btn ui-btn-neutral ui-btn-sm"
        disabled={loading} onClick={findCallers}>Find callers</button>}
      {loading && <p role="status">Analyzing callers…</p>}
      {error && <p role="alert">{error}</p>}
      {analysis?.status === 'unsupported' && (
        <p role="status">Caller analysis supports undecorated top-level Python functions.</p>
      )}
      {analysis && analysis.status !== 'unsupported' && (
        <>
          <p role="status">
            {analysis.callers.length === 0
              ? 'No direct callers resolved.'
              : `${analysis.callers.length} resolved call ${analysis.callers.length === 1 ? 'site' : 'sites'}.`}
            {analysis.status === 'incomplete' && ' Analysis is incomplete.'}
            {analysis.skippedFiles > 0 && ` ${analysis.skippedFiles} ${analysis.skippedFiles === 1 ? 'file' : 'files'} skipped.`}
            {analysis.truncated && ' A scan or result limit was reached.'}
          </p>
          <CallSites sites={analysis.callers} onOpen={onOpen} />
          {analysis.unresolved.length > 0 && (
            <details>
              <summary>Unresolved sites ({analysis.unresolved.length})</summary>
              <CallSites sites={analysis.unresolved} onOpen={onOpen} />
            </details>
          )}
        </>
      )}
    </>
  );
}

function Declarations({ url, line, onOpen }: { url: string; line?: number; onOpen: OpenSite }) {
  const [declarations, setDeclarations] = useState<Declaration[]>();
  const [selection, setSelection] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    const request = new AbortController();
    apiClient.get<Declaration[]>(url, { signal: request.signal }).then(({ data }) => {
      if (!request.signal.aborted) setDeclarations(data);
    }).catch(error => {
      if (!request.signal.aborted) setError(getApiErrorMessage(error, 'Could not load indexed declarations.'));
    });
    return () => request.abort();
  }, [url]);

  if (error) return <p role="alert">{error}</p>;
  if (!declarations) return <p role="status">Loading declarations…</p>;
  if (declarations.length === 0) return <p role="status">No indexed declarations in this file.</p>;

  const selected = declarations.find(declaration => declaration.id === selection)
    ?? declarations.findLast(declaration => line != null && declaration.startLine <= line && line <= declaration.endLine)
    ?? declarations[0];
  return (
    <>
      <label className="file-caller-select">Declaration
        <select value={selected.id} onChange={event => setSelection(event.target.value)}>
          {declarations.map(declaration => (
            <option key={declaration.id} value={declaration.id}>
              {declaration.parentSymbol ? `${declaration.parentSymbol}.` : ''}{declaration.name} (line {declaration.startLine})
            </option>
          ))}
        </select>
      </label>
      <CallerResults key={selected.id} url={`${url}/${selected.id}/callers`} onOpen={onOpen} />
    </>
  );
}

export default function FileCallers({ projectId, fileId, line, onOpen }: {
  projectId: string;
  fileId: string;
  line?: number;
  onOpen: OpenSite;
}) {
  const [expanded, setExpanded] = useState(false);
  return (
    <details className="file-callers" onToggle={event => setExpanded(event.currentTarget.open)}>
      <summary>Direct callers</summary>
      {expanded && (
        <div className="file-callers-body">
          <Declarations url={`/projects/${projectId}/files/${fileId}/symbols`} line={line} onOpen={onOpen} />
        </div>
      )}
    </details>
  );
}
