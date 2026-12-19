import { useEffect, useState } from 'react'
import FlowDiagram from '../../components/FlowDiagram'
import type { FlowGraph, FlowNode } from '../../components/flowGraph'
import apiClient from '../../services/apiClient'
import { getApiErrorMessage } from '../../utils/apiError'

interface Props {
  projectId: string
  onSource: (node: FlowNode, range: { line: number; end: number }) => void
}

export default function FlowsMode({ projectId, onSource }: Props) {
  const [graph, setGraph] = useState<FlowGraph>()
  const [error, setError] = useState('')
  const [attempt, retry] = useState(0)

  useEffect(() => {
    const request = new AbortController()
    apiClient.get<FlowGraph>(`/projects/${projectId}/flows`, { signal: request.signal })
      .then(({ data }) => {
        if (!request.signal.aborted) setGraph(data)
      })
      .catch(reason => {
        if (!request.signal.aborted) setError(getApiErrorMessage(reason, 'Could not load project flows.'))
      })
    return () => request.abort()
  }, [projectId, attempt])

  if (error) return (
    <div className="flow-notice">
      <p role="alert">{error}</p>
      <button className="ui-btn ui-btn-neutral" onClick={() => { setError(''); retry(attempt + 1) }}>Retry</button>
    </div>
  )
  if (!graph) return <p className="flow-notice" role="status">Tracing calls in the published source…</p>
  return (
    <>
      <FlowDiagram graph={graph} onSource={onSource} />
      <p className="flow-note">Links are inferred from names and HTTP paths. Dynamic calls and ambiguous matches may be missing. Returns show a declared type or a sample return expression. Open a file to verify the code.</p>
    </>
  )
}
