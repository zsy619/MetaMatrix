import { apiRequest } from './http'

export type ReadingState = {
  anchor: string
  seenVersion: number
  readLater: boolean
  docId: string
}

export type DocPolicy = {
  classification: string
  frozen: boolean
  legalHold?: boolean
  retentionDays: number
  reviewStage: string
  minorEdit: boolean
  tags: string
  publishAt?: string | null
  ownerId?: string | null
}

export type AssignedComment = { commentId: string; docId: string; content: string; dueAt?: string }

export function rememberSearch(projectId: string, query: string) {
  return apiRequest(`/projects/${projectId}/knowledge/search/history`, {
    method: 'POST',
    body: { query },
  })
}

export function forgetSearch(projectId: string, query: string) {
  const q = new URLSearchParams({ query })
  return apiRequest(`/projects/${projectId}/knowledge/search/history?${q.toString()}`, {
    method: 'DELETE',
  })
}

export type CommentedDoc = { docId: string; title: string }

export function listCommented(projectId: string) {
  return apiRequest<CommentedDoc[]>(`/projects/${projectId}/knowledge/commented`, { cache: 'no-store' })
}

export function suggestSearch(projectId: string, query: string) {
  return apiRequest<{ suggestion: string }>(
    `/projects/${projectId}/knowledge/search/suggest?q=${encodeURIComponent(query)}`,
    { cache: 'no-store' },
  )
}

export type DocPerson = { userId: string; name: string; editing: boolean }

export function listDocPresence(projectId: string, docId: string) {
  return apiRequest<DocPerson[]>(`/projects/${projectId}/knowledge/docs/${docId}/presence`, { cache: 'no-store' })
}

export type CatalogView = { id: string; name: string; query: string; shared?: boolean; subscribed?: boolean }

export function listCatalogViews(projectId: string) {
  return apiRequest<CatalogView[]>(`/projects/${projectId}/knowledge/catalog-views`, { cache: 'no-store' })
}

export function saveCatalogView(projectId: string, name: string, query: string, shared = false, subscribed = false) {
  return apiRequest(`/projects/${projectId}/knowledge/catalog-views`, {
    method: 'PUT',
    body: { name, query, layout: 'list', shared, subscribed },
  })
}

export function listSearchHistory(projectId: string) {
  return apiRequest<string[]>(`/projects/${projectId}/knowledge/search/history`, { cache: 'no-store' })
}

export function listUnread(projectId: string) {
  return apiRequest<{ docId: string; title: string; seen: number; current: number }[]>(
    `/projects/${projectId}/knowledge/unread`,
    { cache: 'no-store' },
  )
}

export function addHighlight(projectId: string, docId: string, quote: string, start: number, end: number) {
  return apiRequest(`/projects/${projectId}/knowledge/highlights`, {
    method: 'POST',
    body: { docId, quote, start, end },
  })
}

export function getNeighbors(projectId: string, nodeId: string) {
  return apiRequest<{ prevId: string; nextId: string; siblings?: { id: string; title: string; nodeType: string }[] }>(
    `/projects/${projectId}/knowledge/nodes/${nodeId}/neighbors`,
    { cache: 'no-store' },
  )
}

export function listAssignedComments(projectId: string) {
  return apiRequest<AssignedComment[]>(`/projects/${projectId}/knowledge/comments/assigned`, {
    cache: 'no-store',
  })
}

export function listReadLater(projectId: string) {
  return apiRequest<ReadingState[]>(`/projects/${projectId}/knowledge/reading/later`, { cache: 'no-store' })
}

export function getReadingState(projectId: string, docId: string) {
  return apiRequest<ReadingState>(`/projects/${projectId}/knowledge/reading/${docId}`, { cache: 'no-store' })
}

export function putReadingState(
  projectId: string,
  docId: string,
  body: { anchor: string; seenVersion: number; readLater: boolean },
) {
  return apiRequest<ReadingState>(`/projects/${projectId}/knowledge/reading/${docId}`, {
    method: 'PUT',
    body,
  })
}

export function getDocPolicy(projectId: string, docId: string) {
  return apiRequest<DocPolicy>(`/projects/${projectId}/knowledge/docs/${docId}/policy`, { cache: 'no-store' })
}

export function putCommentTask(
  projectId: string,
  commentId: string,
  body: { assigneeId?: string; dueAt?: string; reason: string; resolving: boolean },
) {
  return apiRequest(`/projects/${projectId}/knowledge/comments/${commentId}/task`, {
    method: 'PUT',
    body,
  })
}

export function putDocPolicy(projectId: string, docId: string, body: Partial<DocPolicy>) {
  return apiRequest<DocPolicy>(`/projects/${projectId}/knowledge/docs/${docId}/policy`, {
    method: 'PUT',
    body,
  })
}

/**
 * 评审动作：submit / approve / publish / retract / back。
 *
 * 阶段流转由服务端 `AdvanceReview` 裁决：非法流转返回 ErrReviewBlocked，
 * publish 还要求责任人与标签都已填。
 */
export function actReview(projectId: string, docId: string, action: string) {
  return apiRequest<DocPolicy>(`/projects/${projectId}/knowledge/docs/${docId}/review`, {
    method: 'POST',
    body: { action },
  })
}
