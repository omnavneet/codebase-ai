import { useState } from 'react'
import apiClient from '../services/apiClient'
import { getApiErrorMessage } from '../utils/apiError'
import { codeSuggestions, lineEdit } from './githubEdit'

export interface Destination {
  projectId: string
  fileId: string
  repository: string
  commit: string
  answer: string
}

export default function GitHubReview({ target, source, start, end, close }: {
  target: Destination
  source: string
  start: number
  end: number
  close: () => void
}) {
  const { repository, commit, projectId, fileId } = target
  const edit = lineEdit(source, start, end)
  const [value, setValue] = useState(edit.original)
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<{ branch: string; number: number }>()
  const suggestions = codeSuggestions(target.answer)
  const content = edit.replace(value)
  const repoUrl = 'https://github.com/' + repository

  return <form className="github-review" onSubmit={async event => {
    event.preventDefault()
    if (busy || result || !window.isSecureContext || !event.currentTarget.reportValidity()) return
    const input = event.currentTarget.elements.namedItem('githubToken') as HTMLInputElement
    const token = input.value.trim()
    input.value = ''
    setBusy(true)
    setError('')
    try {
      const response = await apiClient.post(`/projects/${projectId}/github/drafts`,
        { fileId, repository, commit, content, title: title.trim(), approved: true },
        { headers: { 'X-GitHub-Token': token } })
      setResult(response.data)
    } catch (reason) {
      setError(getApiErrorMessage(reason, 'Check GitHub for a branch or draft before retrying.'))
    } finally {
      setBusy(false)
    }
  }}>
    <h3>Review lines {start}–{end}</h3>
    <a href={repoUrl + '/commit/' + commit} target="_blank" rel="noreferrer">{repository} · {commit.slice(0, 7)}</a>
    {result ? <div role="status">
      <p>Committed to {result.branch}</p>
      <a href={repoUrl + '/pull/' + result.number} target="_blank" rel="noreferrer">Open draft PR #{result.number}</a>
    </div> : <>
      <strong>Before</strong>
      <pre>{edit.original || ' '}</pre>
      {suggestions.length > 0 && <label>Use code from the latest answer
        <select className="ui-input" disabled={busy} value="" onChange={e => setValue(suggestions[Number(e.target.value)])}>
          <option value="" disabled>Choose a suggestion</option>
          {suggestions.map((block, i) => <option key={i} value={i}>{i + 1}. {block.trim().slice(0, 58)}</option>)}
        </select>
      </label>}
      <label>Replacement {value === '' && '(delete selection)'}
        <textarea rows={6} spellCheck={false} disabled={busy} value={value} onChange={e => setValue(e.target.value)} />
      </label>
      <label>Commit and PR title
        <input className="ui-input" required maxLength={120} disabled={busy} value={title} onChange={e => setTitle(e.target.value)} />
      </label>
      <p>This publishes the edit on a new branch of this public repository and opens a draft against its default branch.</p>
      {window.isSecureContext ? <>
        <label>Fine-grained GitHub token
          <input className="ui-input" type="password" name="githubToken" autoComplete="off" required disabled={busy} />
        </label>
        <p>Grant Contents and Pull requests read and write access for this repository only. We use the token for this request and don’t save it. Revoke it on GitHub afterward.</p>
      </> : <p role="alert">Use HTTPS to publish.</p>}
      {content.length > 100000 && <p role="alert">The edited file exceeds the 100,000 character limit.</p>}
      <label style={{ display: 'flex', alignItems: 'center' }}>
        <input type="checkbox" required disabled={busy} key={JSON.stringify([title, value])} />
        I reviewed this edit for public release.
      </label>
      {error && <p role="alert">{error}</p>}
      <button className="ui-btn ui-btn-primary" disabled={busy || !window.isSecureContext || !title.trim() || !content.trim() || content.length > 100000 || value === edit.original}>
        {busy ? 'Publishing…' : 'Approve commit and draft PR'}
      </button>
    </>}
    <button type="button" disabled={busy} className="ui-btn ui-btn-neutral" onClick={close}>Back to file</button>
  </form>
}
