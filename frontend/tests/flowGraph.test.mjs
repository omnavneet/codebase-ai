import test from 'node:test'
import assert from 'node:assert/strict'
import { flowGroups, traceFlow } from '../src/components/flowGraph.ts'

const nodes = [
  { id: 0, calls: [{ target: 1 }, { target: 2 }] },
  { id: 1, route: 'GET /items', calls: [{ target: 3 }] },
  { id: 2, calls: [{ target: 0 }] },
  { id: 3, calls: [] },
  { id: 4, route: 'POST /items', calls: [] },
]

test('lists requests first and keeps terminal routes available', () => {
  assert.deepEqual(flowGroups(nodes).map(g => g.entries.map(n => n.id)), [[0], [1, 4], [2]])
  assert.deepEqual(flowGroups([]), [])
})

test('follows the selected branch without connecting siblings', () => {
  const path = traceFlow(nodes, 0, [])
  assert.deepEqual(path.steps.map(s => s.node.id), [0, 1, 3])
  assert.equal(path.loop, undefined)
  const branch = traceFlow(nodes, 0, [1])
  assert.deepEqual(branch.steps.map(s => s.node.id), [0, 2])
  assert.equal(branch.loop, 1)
})

test('handles a self call and an empty graph', () => {
  assert.equal(traceFlow([{ id: 0, calls: [{ target: 0 }] }], 0, []).loop, 1)
  assert.deepEqual(traceFlow([], undefined, []).steps, [])
})
