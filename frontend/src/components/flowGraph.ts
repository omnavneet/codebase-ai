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
