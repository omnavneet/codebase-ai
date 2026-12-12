import test from 'node:test'
import assert from 'node:assert/strict'
import { codeSuggestions, lineEdit } from '../src/components/githubEdit.ts'

test('replaces only reviewed lines and preserves original line endings', () => {
  const edit = lineEdit('one\r\ntwo\r\nthree\nfour', 2, 3)
  assert.equal(edit.original, 'two\nthree')
  assert.equal(edit.replace('new\nlines'), 'one\r\nnew\r\nlines\nfour')
  assert.equal(edit.replace(''), 'one\r\nfour')
  assert.equal(lineEdit('one\ntwo', 2, 2).replace('last'), 'one\nlast')
  assert.equal(lineEdit('one\n', 1, 1).replace('new'), 'new\n')
})

test('offers complete fenced suggestions without prose or partial streams', () => {
  assert.deepEqual(codeSuggestions('A\n```js\n  foo()\n```\nB\n```\nbar\n```\n```js\npartial'), ['  foo()', 'bar'])
})
