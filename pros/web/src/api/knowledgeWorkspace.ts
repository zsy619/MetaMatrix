import { ApiError, apiRequest } from './http'

export type WorkspaceSnapshot = {
  state: Record<string, unknown>
  version: number
  updatedAt?: string
}

export type WorkspaceSaveResult =
  | { ok: true; version: number }
  | { ok: false; latest: WorkspaceSnapshot }

export type OpenComment = {
  id: string
  docId: string
  docTitle: string
  authorId: string
  author: string
  quote: string
  content: string
  replies: number
  createdAt: string
}

export function getWorkspaceState(projectId: string) {
  return apiRequest<WorkspaceSnapshot>(`/projects/${projectId}/knowledge/workspace-state`, {
    cache: 'no-store',
  })
}

/** 版本落后时服务端回 409 并带最新状态，这里转成 ok:false 交给调用方合并。 */
export async function putWorkspaceState(
  projectId: string,
  state: Record<string, unknown>,
  version: number,
): Promise<WorkspaceSaveResult> {
  try {
    const saved = await apiRequest<WorkspaceSnapshot>(`/projects/${projectId}/knowledge/workspace-state`, {
      method: 'PUT',
      body: { state, version },
    })
    return { ok: true, version: saved.version }
  } catch (err) {
    if (err instanceof ApiError && err.status === 409) {
      const latest = (err.body as { latest?: WorkspaceSnapshot } | undefined)?.latest
      if (latest) return { ok: false, latest }
    }
    throw err
  }
}

export function listOpenComments(projectId: string, limit = 50) {
  return apiRequest<OpenComment[]>(`/projects/${projectId}/knowledge/comments/open?limit=${limit}`, {
    cache: 'no-store',
  })
}
