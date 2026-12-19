import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { MemoryRouter } from 'react-router-dom'

const vite = await createServer({
  configFile: false,
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, hmr: false, ws: false },
})
after(() => vite.close())
const { default: FlowDiagram } = await vite.ssrLoadModule('/src/components/FlowDiagram.tsx')

function diagram(nodes) {
  return renderToStaticMarkup(createElement(FlowDiagram, { graph: { nodes }, onSource() {} }))
}

test('renders a labelled picker, code references, arguments, outputs and return path', () => {
  const html = diagram([
    { id: 0, name: 'load', path: 'page.ts', startLine: 1, inputs: 'id: string', output: 'Promise<Item>',
      calls: [{ target: 1, line: 3, label: 'GET /items' }, { target: 0, line: 5, label: 'load()' }] },
    { id: 1, name: 'items', path: 'service.py', startLine: 5, route: 'GET /items', calls: [] },
  ])
  assert.match(html, /Choose a flow/)
  assert.match(html, /Follow a call from load/)
  assert.match(html, /Open source at service.py:5/)
  assert.match(html, /id: string/)
  assert.match(html, /Promise&lt;Item&gt;/)
  assert.match(html, /Return path.*items.*load/)
})

test('renders an explanation instead of an empty picker', () => {
  const html = diagram([])
  assert.match(html, /No connected calls/)
  assert.doesNotMatch(html, /<select/)
})

test('the landing page starts with an interactive, connected request and working section links', async () => {
  const { default: LandingPage } = await vite.ssrLoadModule('/src/pages/LandingPage.tsx')
  const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(LandingPage)))
  assert.match(html, /Sample flow.*ProjectList.*GET \/projects.*listProjects.*findProjects/)
  assert.match(html, /<details[^>]*open="".*request, response/)
  assert.doesNotMatch(html, /Open source at/)
  for (const [, id] of html.matchAll(/href="#([^"]+)"/g)) {
    assert.ok(html.includes(`id="${id}"`), `Missing section ${id}`)
  }
})

test('a recursive call stops on the repeated step without showing a false return path', () => {
  const html = diagram([{ id: 0, name: 'recur', path: 'loop.py', startLine: 2,
    calls: [{ target: 0, line: 3, label: 'recur()' }] }])
  assert.match(html, /Calls step 1 again/)
  assert.doesNotMatch(html, /Return path/)
})
