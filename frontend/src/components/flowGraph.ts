export interface FlowEdge {
  target: number
  line: number
  label: string
}

export interface FlowNode {
  id: number
  name: string
  layer: string
  fileId: string
  path: string
  startLine: number
  endLine: number
  inputs: string | null
  output: string | null
  route: string | null
  calls: FlowEdge[]
}

export interface FlowGraph {
  nodes: FlowNode[]
  partial: boolean
}

// Edges use array offsets. Reject a stale or malformed response before rendering
// so a missing step cannot open the wrong source file or crash the workspace.
export function isFlowGraph(value: unknown): value is FlowGraph {
  if (!value || typeof value !== 'object' || !('nodes' in value) || !Array.isArray(value.nodes)) return false
  if (!('partial' in value) || typeof value.partial !== 'boolean') return false
  const nodes = value.nodes
  return nodes.every((node, index) =>
    node?.id === index && typeof node.name === 'string' && typeof node.path === 'string' &&
    typeof node.fileId === 'string' && typeof node.layer === 'string' &&
    [node.inputs, node.output, node.route].every(field => field === null || typeof field === 'string') &&
    Number.isInteger(node.startLine) && node.startLine > 0 &&
    Number.isInteger(node.endLine) && node.endLine >= node.startLine &&
    Array.isArray(node.calls) && node.calls.every((edge: FlowEdge) =>
      Number.isInteger(edge?.target) && edge.target >= 0 && edge.target < nodes.length &&
      typeof edge.label === 'string' && Number.isInteger(edge.line)))
}

export function flowGroups(nodes: FlowNode[]) {
  const requests: FlowNode[] = []
  const handlers: FlowNode[] = []
  const functions: FlowNode[] = []
  for (const node of nodes) {
    if (node.route) handlers.push(node)
    else if (node.calls.some(edge => nodes[edge.target].route)) requests.push(node)
    else if (node.calls.length) functions.push(node)
  }
  return [
    { label: 'Client requests', entries: requests },
    { label: 'API routes', entries: handlers },
    { label: 'Function calls', entries: functions },
  ].filter(group => group.entries.length)
}

// Follow one branch at a time. Sibling calls are alternatives to inspect,
// never presented as if one called the next.
export function traceFlow(nodes: FlowNode[], start: number, branches: number[]) {
  const seen = new Map<number, number>()
  const steps: { node: FlowNode; edge?: FlowEdge }[] = []
  let node = nodes[start]
  while (node && !seen.has(node.id)) {
    seen.set(node.id, steps.length + 1)
    const edge = node.calls[branches[steps.length] ?? 0]
    steps.push({ node, edge })
    if (!edge) return { steps }
    node = nodes[edge.target]
  }
  return { steps, loop: seen.get(node?.id) }
}
