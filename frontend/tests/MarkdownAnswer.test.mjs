import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

const vite = await createServer({
  configFile: false,
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, hmr: false },
})
after(() => vite.close())
const { default: MarkdownAnswer } = await vite.ssrLoadModule('/src/components/MarkdownAnswer.tsx')

test('answers preserve links without automatically fetching images', () => {
  const html = renderToStaticMarkup(createElement(MarkdownAnswer, {
    content: '![Diagram](https://example.com/diagram.png) [Documentation](https://example.com/docs)',
    onCitationClick() {},
  }))
  assert.doesNotMatch(html, /diagram\.png/)
  assert.match(html, /href="https:\/\/example\.com\/docs"/)
})

for (const verifiedCitations of [true, false]) {
  test(`prose ranges use the indexed evidence (verifiedCitations=${verifiedCitations})`, () => {
    const path = 'billing/receipts.py'
    const html = renderToStaticMarkup(createElement(MarkdownAnswer, {
      content: `See \`${path}\` lines 3–4, **${path}** lines 3‑4 and ${path}:4‑8.\n\n\`\`\`text\n${path} lines 3–4\n\`\`\``,
      evidence: [{ file_path: path, file_id: 'pinned', start_line: 3, end_line: 4 }],
      verifiedCitations,
      onCitationClick() {},
    }))
    assert.match(html, /class="inline-citation"[^>]*>billing\/receipts\.py:3-4<\/button>/)
    assert.match(html, /<strong><button[^>]+>billing\/receipts\.py:3-4<\/button><\/strong>/)
    assert.match(html, /class="unverified-citation">billing\/receipts\.py:4-8<\/span>/)
    assert.match(html, /<pre><code[^>]*>billing\/receipts\.py lines 3–4/)
  })
}
