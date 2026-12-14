import { apiRequest, getToken } from './http'
import type { KnowledgeNode } from './knowledge'

// 知识库 6.0 的接口封装：空间成员与角色、团队模板发布、结构块统计、
// 写作补全、录音与字幕转文档、会议纪要、向量召回、协同编辑增量。

/** 空间成员。 */
export type SpaceMember = {
  userId: string
  name: string
  email: string
  avatar: string
  role: 'admin' | 'editor' | 'viewer'
  joinedAt: string
  isOwner: boolean
}

export function listSpaceMembers(projectId: string) {
  return apiRequest<SpaceMember[]>(`/projects/${projectId}/knowledge/members`, {
    cache: 'no-store',
  })
}

export function setSpaceMemberRole(projectId: string, userId: string, role: string) {
  return apiRequest<unknown>(`/projects/${projectId}/knowledge/members`, {
    method: 'POST',
    body: { userId, role },
  })
}

export function removeSpaceMember(projectId: string, userId: string) {
  return apiRequest<{ ok: boolean }>(`/projects/${projectId}/knowledge/members/${userId}`, {
    method: 'DELETE',
  })
}

/** 发布或下架团队共享模板。 */
export function publishTemplate(projectId: string, templateId: string, published: boolean) {
  return apiRequest<unknown>(`/projects/${projectId}/knowledge/templates/${templateId}/publish`, {
    method: 'POST',
    body: { published },
  })
}

/** 文档里的结构块统计（表格 / 白板 / 流程图 / 图表）。 */
export type DocStructure = {
  tables: number
  whiteboards: number
  flowcharts: number
  embeds: number
  refs: number
}

export function getDocStructure(documentId: string) {
  return apiRequest<DocStructure>(`/documents/${documentId}/structure`, { cache: 'no-store' })
}

/** 写作补全建议。 */
export type WritingSuggestion = {
  text: string
  /** ai 表示模型生成，local 表示从知识库里找的参考句。 */
  mode: 'ai' | 'local'
  source: string
  /** true 表示这段文字是模型生成的：插入正文时必须打上 aiGenerated 标记。 */
  aiGenerated?: boolean
  /** 文字里命中的敏感信息类别（手机号 / 身份证 / 银行卡…），非空时前端要提醒。 */
  sensitiveKinds?: string[]
  /**
   * AI 改写前的正文快照版本 id（清单 015）。
   * 插入后可用它整体撤回这次 AI 改写；为空表示这次没落快照。
   */
  snapshotVersionId?: string
}

/**
 * 流式写作建议（清单 016）：SSE 增量下发，边收边回调。
 *
 * 走原生 fetch 而不是 apiRequest：需要读 ReadableStream，不能等整包 JSON。
 * 事件：`delta`（增量文本）/ `done`（带 snapshotVersionId）/ `error`。
 * 返回 `snapshotVersionId`（为空表示这次没落快照）。
 */
export async function suggestWritingStream(
  documentId: string,
  paragraph: string,
  handlers: { onDelta: (text: string) => void; signal?: AbortSignal },
): Promise<string> {
  const token = getToken()
  const res = await fetch(`/api/documents/${documentId}/suggest/stream`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ paragraph }),
    signal: handlers.signal,
  })
  if (!res.ok || !res.body) {
    throw new Error(`stream failed: ${res.status}`)
  }
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let snapshotVersionId = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    // SSE 以空行分隔事件；保留最后一个不完整块等下一批数据。
    let idx = buffer.indexOf('\n\n')
    while (idx >= 0) {
      const rawEvent = buffer.slice(0, idx)
      buffer = buffer.slice(idx + 2)
      const event = /^event:\s*(.+)$/m.exec(rawEvent)?.[1]?.trim() || 'message'
      const data = rawEvent
        .split('\n')
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trim())
        .join('')
      if (data) {
        let payload: { text?: string; snapshotVersionId?: string; message?: string } | null = null
        try {
          payload = JSON.parse(data)
        } catch {
          // 单个坏分片忽略，别毁掉整次生成。
        }
        if (payload) {
          if (event === 'delta' && payload.text) handlers.onDelta(payload.text)
          else if (event === 'done') snapshotVersionId = payload.snapshotVersionId || ''
          else if (event === 'error') throw new Error(payload.message || '生成失败')
        }
      }
      idx = buffer.indexOf('\n\n')
    }
  }
  return snapshotVersionId
}

export function suggestWriting(documentId: string, paragraph: string) {
  return apiRequest<WritingSuggestion>(`/documents/${documentId}/suggest`, {
    method: 'POST',
    body: { paragraph },
  })
}

/**
 * 把某个历史版本整篇写回正文（清单 015：整体撤回 AI 改写）。
 *
 * 路由挂在项目知识库域下，所以要带 projectId；服务端会照常校验编辑权限与冻结状态。
 */
export function restoreDocVersion(projectId: string, docId: string, versionId: string) {
  return apiRequest<unknown>(
    `/projects/${projectId}/knowledge/docs/${docId}/versions/${versionId}/restore`,
    { method: 'POST' },
  )
}

/** 向量召回结果。 */
export type SemanticHit = {
  documentId: string
  title: string
  snippet: string
  score: number
}

export function semanticSearch(projectId: string, query: string, limit = 10, includeArchived = false) {
  const qs = new URLSearchParams({ q: query, limit: String(limit) })
  if (includeArchived) qs.set('includeArchived', '1')
  return apiRequest<SemanticHit[]>(`/projects/${projectId}/knowledge/semantic?${qs.toString()}`, {
    cache: 'no-store',
  })
}

/** 重建一篇文档的向量索引。 */
export function indexDocument(projectId: string, documentId: string) {
  return apiRequest<{ chunks: number }>(`/projects/${projectId}/knowledge/index`, {
    method: 'POST',
    body: { documentId },
  })
}

/** 会议纪要输入。 */
export type MeetingInput = {
  title?: string
  time?: string
  attendees?: string[]
  agenda?: string
  notes?: string
  transcript?: string
  source?: string
}

/** 会议纪要结果。 */
export type MeetingMinutes = {
  title: string
  time: string
  attendees: string[]
  topics: string[]
  decisions: string[]
  actions: { text: string; owner: string; due: string }[]
  summary: string
  mode: 'ai' | 'local'
  /** true 表示纪要由模型整理，落成文档时要打标记。 */
  aiGenerated?: boolean
  /** 纪要正文里命中的敏感信息类别。 */
  sensitiveKinds?: string[]
}

export function buildMeetingMinutes(
  projectId: string,
  input: MeetingInput & { createDoc?: boolean; parentId?: string | null },
) {
  return apiRequest<{ minutes: MeetingMinutes; node?: KnowledgeNode }>(
    `/projects/${projectId}/knowledge/meeting/minutes`,
    { method: 'POST', body: input },
  )
}

/** 录音转文字：multipart 直传。 */
export async function transcribeAudio(projectId: string, file: File): Promise<string> {
  const body = new FormData()
  body.append('file', file)
  const token = getToken()
  const res = await fetch(`/api/projects/${projectId}/knowledge/audio/transcribe`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body,
  })
  if (!res.ok) {
    const text = await res.text()
    throw new Error(text || '录音转写失败')
  }
  const data = (await res.json()) as { text?: string }
  return data.text ?? ''
}

/** 用字幕 / 转写文本创建文档。 */
export function createDocFromTranscript(
  projectId: string,
  input: { title?: string; transcript: string; parentId?: string | null },
) {
  return apiRequest<KnowledgeNode>(`/projects/${projectId}/knowledge/transcript`, {
    method: 'POST',
    body: input,
  })
}

/** 旧 HTML 级协同旁路的历史增量（只读回放）。新的协同走 /documents/:id/collab。 */
export type CRDTUpdate = {
  seq: number
  kind: 'update' | 'snapshot'
  /** base64 编码的 Yjs update。 */
  payload: string
}

export function fetchCrdtUpdates(documentId: string, after = 0) {
  return apiRequest<{ updates: CRDTUpdate[] }>(
    `/documents/${documentId}/crdt?after=${after}`,
    { cache: 'no-store' },
  )
}

/** 旧 HTML 级协同旁路已只读，禁止再 POST /documents/:id/crdt。 */
export const CRDT_BYPASS_READ_ONLY = 'html crdt bypass is read-only'

export function appendCrdtUpdate(_documentId: string, _kind: 'update' | 'snapshot', _payload: string): Promise<{ seq: number }> {
  return Promise.reject(new Error(CRDT_BYPASS_READ_ONLY))
}

/** 用户+文档级审计记录（A3 骨架，只读）。 */
export type DocAuditEvent = {
  id: string
  documentId: string
  userId: string
  action: string
  blockId: string
  detail: string
  createdAt: string
}

export function listDocAudit(documentId: string, limit = 50) {
  const q = limit ? `?limit=${encodeURIComponent(String(limit))}` : ''
  return apiRequest<DocAuditEvent[]>(`/documents/${documentId}/audit${q}`, { cache: 'no-store' })
}

