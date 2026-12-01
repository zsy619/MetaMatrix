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
  retentionDays: number
  reviewStage: string
  minorEdit: boolean
  tags: string
  publishAt?: string | null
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

export function putDocPolicy(projectId: string, docId: string, body: Partial<DocPolicy>) {
  return apiRequest<DocPolicy>(`/projects/${projectId}/knowledge/docs/${docId}/policy`, {
    method: 'PUT',
    body,
  })
}
