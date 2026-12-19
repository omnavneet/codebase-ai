import { useMemo, useState } from 'react'
import { flowGroups, traceFlow, type FlowGraph, type FlowNode } from './flowGraph'
import './FlowDiagram.css'

interface Props {
  graph: FlowGraph
  onSource?: (node: FlowNode, range: { line: number; end: number }) => void
}

function location(node: FlowNode) {
  return `${node.path}:${node.startLine}`
}

export default function FlowDiagram({ graph, onSource }: Props) {
  const { nodes, partial } = graph
  const groups = useMemo(() => flowGroups(nodes), [nodes])
  const [selected, select] = useState<number>()
  const [branches, setBranches] = useState<number[]>([])
  const start = selected ?? groups[0]?.entries[0].id
  const { steps, loop } = traceFlow(nodes, start, branches)
  const count = groups.reduce((total, group) => total + group.entries.length, 0)

  return (
    <div className={onSource ? "flow-map" : "flow-map flow-sample"}>
      {partial && <p className="flow-notice">Partial map. This project exceeded the scan limit, so some files are missing.</p>}
      {!count ? (
        <div className="flow-notice" role="status">
          <strong>No connected calls or API routes found.</strong>
          <p>Try Files or Search to explore this project. Flows can trace Java, JavaScript, TypeScript, Python and Go declarations.</p>
        </div>
      ) : (
        <>
          <label className="flow-picker">
            <span>{onSource ? 'Choose a flow' : 'Sample flow'} <small>{count} available</small></span>
            <select value={start} onChange={event => {
              select(Number(event.target.value))
              setBranches([])
            }}>
              {groups.map(group => (
                <optgroup key={group.label} label={group.label}>
                  {group.entries.map(node => (
                    <option key={node.id} value={node.id}>
                      {node.route ?? node.name}{onSource ? ` — ${location(node)}` : ''}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          <div className="flow-canvas">
            <ol aria-label="Call path" className="flow-path" key={start}>
              {steps.map(({ node, edge }, index) => (
                <li key={node.id} style={{ animationDelay: `${Math.min(index, 6) * 42}ms` }}>
                  <details className="flow-card" open={!!onSource || !!node.route}>
                    <summary>
                      <span className="flow-index" aria-hidden="true">{index + 1}</span>
                      <strong>{node.name}</strong>
                      <span className="flow-layer" data-layer={node.layer}>{node.layer}</span>
                      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                        <path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.6" fill="none" />
                      </svg>
                    </summary>
                    <div className="flow-details">
                      {node.route && steps[index - 1]?.edge?.label !== node.route && (
                        <code className="flow-route">{node.route}</code>
                      )}
                      <dl>
                        <div><dt>Arguments</dt><dd>{node.inputs === '' ? 'None' : node.inputs ?? 'Unknown'}</dd></div>
                        <div><dt>Returns</dt><dd>{node.output || 'Unknown'}</dd></div>
                      </dl>
                      {onSource ? (
                        <button type="button" className="flow-source" aria-label={`Open source at ${location(node)}`}
                          onClick={() => onSource(node, { line: node.startLine, end: node.endLine })}>
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                            <path d="m8 6-6 6 6 6m8-12 6 6-6 6m-3-15-2 18" />
                          </svg>
                          <span>{location(node)}</span>
                        </button>
                      ) : <span className="flow-source">{location(node)}</span>}
                    </div>
                  </details>
                  {edge && (
                    <div className="flow-link">
                      <svg viewBox="0 0 16 10" width="16" height="10" aria-hidden="true">
                        <path d="M2 2l6 6 6-6" stroke="currentColor" strokeWidth="2" fill="none" />
                      </svg>
                      {node.calls.length === 1 ? <span>{edge.label}{onSource && <small>Line {edge.line}</small>}</span> : (
                        <label>
                          <span>Follow one of {node.calls.length} calls</span>
                          <select aria-label={`Follow a call from ${node.name}`} value={branches[index] ?? 0}
                            onChange={event => {
                              const next = branches.slice(0, index)
                              next[index] = Number(event.target.value)
                              setBranches(next)
                            }}>
                            {node.calls.map((call, i) => (
                              <option key={i} value={i}>{call.label} · L{call.line}</option>
                            ))}
                          </select>
                        </label>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ol>
            {!loop && steps.length > 1 && (
              <div className="flow-return">
                <strong>Return path</strong>
                <ol>
                  {steps.slice().reverse().map(({ node }, index) => (
                    <li key={node.id}>
                      {index > 0 && <span aria-hidden="true">→</span>}
                      <code>{node.name}</code>
                    </li>
                  ))}
                </ol>
              </div>
            )}
            <p className="flow-end" role="status">
              <span className="sr-only">{steps.map(step => step.node.name).join(" calls ")}. </span>
              {loop ? `Calls step ${loop} again` : onSource
                ? `End of traced calls (${steps.length} ${steps.length === 1 ? 'step' : 'steps'})`
                : 'Select a step to inspect its arguments and return value.'}
            </p>
          </div>
        </>
      )}
    </div>
  )
}
