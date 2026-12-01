import { useEffect, useState } from 'react'
import apiClient from '../../services/apiClient'
import type { Citation, Message } from './types'

export const citationVersionLabels = {
  CHANGED: 'Changed',
  REMOVED: 'Removed from index',
  UNCHANGED: 'Unchanged',
  VERSION_UNAVAILABLE: 'Version unavailable',
  CHECKING: 'Checking source…',
  LOOKUP_FAILED: 'Could not check source status',
} as const

interface FileComparison {
  requestedFileId: string
  status: 'CHANGED' | 'REMOVED' | 'UNCHANGED' | 'VERSION_UNAVAILABLE'
  path: string | null
  originalFileId: string | null
  currentFileId: string | null
}

export type CitationVersion = FileComparison | { status: 'CHECKING' | 'LOOKUP_FAILED' | 'VERSION_UNAVAILABLE' }

const fileIdOf = ({ file_id }: Citation) =>
  file_id && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(file_id)
    ? file_id.toLowerCase()
    : undefined

const BATCH_SIZE = 200

export function useCitationVersions(projectId: string | undefined, messages: Message[]) {
  const ids = new Set<string>()
  for (const message of messages) {
    for (const citation of message.citations ?? []) {
      const fileId = fileIdOf(citation)
      if (fileId) ids.add(fileId)
    }
  }
  const fileIds = [...ids].sort().join(',')
  const [result, setResult] = useState<{ projectId: string; fileIds: string; versions: Map<string, CitationVersion> }>()

  useEffect(() => {
    if (!projectId || !fileIds) return
    const ids = fileIds.split(',')
    let request: AbortController | undefined
    const load = async () => {
      request?.abort()
      const controller = new AbortController()
      request = controller
      const requests = []
      for (let index = 0; index < ids.length; index += BATCH_SIZE) {
        const batch = ids.slice(index, index + BATCH_SIZE)
        requests.push(apiClient.post<{ files: FileComparison[] }>(`/projects/${projectId}/files/comparisons`,
          { fileIds: batch }, { signal: controller.signal },
        ).then(({ data }) => data.files.map(file => [file.requestedFileId, file] as const))
          .catch(() => batch.map(id => [id, { status: 'LOOKUP_FAILED' } as const] as const)))
      }
      const batches = await Promise.all(requests)
      if (!controller.signal.aborted) setResult({ projectId, fileIds, versions: new Map<string, CitationVersion>(batches.flat()) })
    }

    void load()
    window.addEventListener('focus', load)
    return () => {
      window.removeEventListener('focus', load)
      request?.abort()
    }
  }, [projectId, fileIds])

  return (citation: Citation): CitationVersion => {
    const id = fileIdOf(citation)
    if (!id) return { status: 'VERSION_UNAVAILABLE' }
    if (result && result.projectId === projectId && result.fileIds === fileIds) {
      return result.versions.get(id) ?? { status: 'LOOKUP_FAILED' }
    }
    return { status: 'CHECKING' }
  }
}
