import { ApiError, apiRequest, apiRequestBlob, apiRequestResult, getToken } from './http'
import type { CanvasDocumentJSON } from '../types/canvas'
import type { NodeGraphDocumentJSON } from '../types/nodeGraph'

/** 画布文档内容：模板画布或节点画布。两者都是 JSONB，只是形状不同。 */
export type AnyCanvasDocumentJSON = CanvasDocumentJSON | NodeGraphDocumentJSON

export type DocumentSummary = {
  id: string
  title: string
  /** 画布标题图标（emoji），空串或缺省表示用默认图标。 */
  icon?: string
  notes: string
  templateId: string | null
  canvasType: string
  /** 所属项目。null / 缺省表示不属于任何项目（历史画布）。 */
  projectId?: string | null
  /** 项目页的手工顺序位（越小越靠前）。 */
  sortOrder?: number
  /** 是否固定在项目页顶部。 */
  pinned?: boolean
  schemaVersion: number
  /** 内容版本号，每次保存/存版/恢复递增；保存时作为乐观锁提交。 */
  saveVersion: number
  headRevisionId: string | null
  createdAt: string
  updatedAt: string
}

/**
 * 内容分类：把同一张 kb_documents 表里的内容切成互不重叠的集合。
 *
 * - canvas    普通画布（除知识库富文本外的一切）
 * - node-graph 项目节点画布
 * - doc       知识库富文本
 */
export type DocumentCategory = 'canvas' | 'node-graph' | 'doc'

export type DocumentFull = DocumentSummary & {
  ownerUserId: string
  currentData: CanvasDocumentJSON
}

export type RevisionSummary = {
  id: string
  documentId: string
  parentId: string | null
  revisionType: string
  baseSnapshotId: string | null
  authorUserId: string | null
  label: string | null
  contentHash: string | null
  createdAt: string
}

export type SearchHit = {
  id: string
  title: string
  notes: string
  templateId: string | null
  canvasType: string
  createdAt: string
  updatedAt: string
  snippet: string
  rank?: number
  panelId?: string
  panelTitle?: string
}

export type TextDiffOp = { op: 'equal' | 'insert' | 'delete' | string; text: string }

export type DiffResult = {
  from: Record<string, unknown>
  to: Record<string, unknown>
  contentHashChanged: boolean
  textDiff: TextDiffOp[]
  unified?: string
  jsonPatch: Array<Record<string, unknown>>
}

export type AIContext = {
  documentId: string
  title: string
  notes: string
  templateId: string | null
  canvasType: string
  createdAt: string
  updatedAt: string
  summary: string
  panels: Array<{ panelId: string; title: string; text: string }>
  plainText: string
  attachmentsMeta: Array<{
    panelId: string
    name: string
    mime?: string
    urlOrKind: string
  }>
}

export type DocumentPage = {
  items: DocumentSummary[]
  total: number
  limit: number
  offset: number
  hasMore: boolean
}

/** keyset 新契约；旧 listDocuments/listDocumentsPage 的数组与 offset 响应不变。 */
export type DocumentCursorPage = {
  items: DocumentSummary[]
  total: number
  limit: number
  nextCursor?: string
  hasMore: boolean
}

export type RevisionPage = {
  items: RevisionSummary[]
  limit: number
  offset: number
  nextCursor?: string
  hasMore: boolean
}

function documentQuery(params?: {
  templateId?: string
  canvasType?: string
  /** 只列出某个项目下的画布。 */
  projectId?: string
  /** 排除知识库富文本（canvasType='doc'）：项目详情页只认画布。 */
  excludeDoc?: boolean
  /** 内容分类：canvas（普通画布）/ node-graph（项目节点画布）/ doc（知识库富文本）。 */
  category?: DocumentCategory
  limit?: number
  offset?: number
  archived?: boolean
  cursor?: string
  keyset?: boolean
  /** 按项目页口径排序：固定优先 → 手工顺序位 → 最近更新。 */
  projectItemsOrder?: boolean
}) {
  const q = new URLSearchParams()
  if (params?.templateId) q.set('templateId', params.templateId)
  if (params?.canvasType) q.set('canvasType', params.canvasType)
  if (params?.projectId) q.set('projectId', params.projectId)
  if (params?.excludeDoc) q.set('excludeDoc', '1')
  if (params?.category) q.set('category', params.category)
  if (params?.limit != null) q.set('limit', String(params.limit))
  if (params?.offset != null) q.set('offset', String(params.offset))
  if (params?.archived) q.set('archived', '1')
  if (params?.cursor) q.set('cursor', params.cursor)
  if (params?.keyset) q.set('keyset', '1')
  if (params?.projectItemsOrder) q.set('projectItemsOrder', '1')
  const qs = q.toString()
  return `/documents${qs ? `?${qs}` : ''}`
}

export function listDocuments(params?: {
  templateId?: string
  canvasType?: string
  projectId?: string
  excludeDoc?: boolean
  category?: DocumentCategory
  limit?: number
  offset?: number
  archived?: boolean
  /** 项目页画布列表用这个口径排序（固定优先）。 */
  projectItemsOrder?: boolean
}) {
  return apiRequest<DocumentSummary[]>(documentQuery(params), { cache: 'no-store' })
}

/** 文档 keyset 首页可不传 cursor，后续页传上一响应的 nextCursor。 */
export function listDocumentsCursor(params?: {
  templateId?: string
  canvasType?: string
  excludeDoc?: boolean
  category?: DocumentCategory
  limit?: number
  cursor?: string
  archived?: boolean
}) {
  return apiRequest<DocumentCursorPage>(documentQuery({ ...params, keyset: true }), {
    cache: 'no-store',
  })
}

export function batchDocuments(action: 'archive' | 'restore', ids: string[]) {
  return apiRequest<{ affected: number }>('/documents/batch', {
    method: 'POST',
    body: { action, ids },
    retry: 0,
  })
}

export async function listDocumentsPage(params?: {
  templateId?: string
  canvasType?: string
  projectId?: string
  category?: DocumentCategory
  limit?: number
  offset?: number
  archived?: boolean
}): Promise<DocumentPage> {
  const limit = params?.limit ?? 20
  const offset = params?.offset ?? 0
  const res = await apiRequestResult<DocumentSummary[]>(
    documentQuery({ ...params, limit, offset }),
    { cache: 'no-store' },
  )
  const items = Array.isArray(res.data) ? res.data : []
  const totalHeader = Number(res.headers.get('X-Total-Count'))
  const total = Number.isFinite(totalHeader) ? totalHeader : items.length
  const hasMoreHeader = res.headers.get('X-Has-More')
  const hasMore = hasMoreHeader == null ? offset + items.length < total : hasMoreHeader === 'true'
  return { items, total, limit, offset, hasMore }
}

export function exportDocument(id: string, format: 'json' | 'markdown') {
  return apiRequest<{ filename: string; format: string; content: CanvasDocumentJSON | string }>(
    `/documents/${id}/export?format=${format}`,
  )
}

export function getDocument(id: string) {
  return apiRequest<DocumentFull>(`/documents/${id}`, { cache: 'no-store' })
}

export type DocumentBlock = {
  id: string
  blockType: string
  permission?: string
  contentText?: string
}

export function listDocumentBlocks(documentId: string) {
  return apiRequest<DocumentBlock[]>(`/documents/${documentId}/blocks`, { cache: 'no-store' })
}

export function getDocumentBlock(documentId: string, blockId: string) {
  return apiRequest<DocumentBlock>(`/documents/${documentId}/blocks/${blockId}`, { cache: 'no-store' })
}

export function updateBlockPermission(documentId: string, blockId: string, permission: string) {
  return apiRequest<DocumentBlock>(`/documents/${documentId}/blocks/${blockId}/permission`, {
    method: 'PATCH',
    body: { permission },
  })
}

export type BackupDocument = {
  title: string
  notes?: string
  templateId?: string | null
  canvasType: string
  schemaVersion?: number
  updatedAt?: string
  currentData: CanvasDocumentJSON
}

export type BackupBundle = {
  version: number
  exportedAt: string
  count: number
  truncated: boolean
  documents: BackupDocument[]
}

/** 直接返回服务端 JSON 字节对应的 Blob，调用方无需再序列化整份备份。 */
export async function downloadBackup(): Promise<Blob> {
  const res = await apiRequestBlob('/documents/backup', { cache: 'no-store' })
  return res.data
}

/**
 * importBatchId 标识一次用户导入意图。HTTP 自动重试必须复用同一个 id 和已序列化 body，
 * 服务端据此返回首次导入结果，而不是在网络结果未知时重复创建整套画布。
 */
export function restoreBackup(bundle: BackupBundle, importBatchId: string) {
  return apiRequest<{ imported: number; skipped: number }>('/documents/backup', {
    method: 'POST',
    body: { ...bundle, importBatchId },
    retry: 1,
  })
}

export function createDocument(input: {
  title?: string
  notes?: string
  canvasType?: string
  templateId?: string
  /** 画布归属的项目。缺省表示不属于任何项目。 */
  projectId?: string
  data?: AnyCanvasDocumentJSON
}) {
  return apiRequest<DocumentFull>('/documents', {
    method: 'POST',
    body: input,
  })
}

/** 单次保存请求超过这个大小就改走分片，避开网关 8MB 请求体上限。 */
const DOC_SAVE_CHUNK_THRESHOLD = 4 * 1024 * 1024
const DOC_SAVE_PART_SIZE = 4 * 1024 * 1024

type UpdateDocumentInput = {
  title?: string
  notes?: string
  currentData: AnyCanvasDocumentJSON
  expectedHeadRevisionId?: string | null
  /** 读到的 saveVersion；错过就返回 409，避免静默覆盖别人的保存。 */
  expectedSaveVersion?: number
  checkpoint?: boolean
  /** 网络重试幂等键；同一文档内复用时载荷必须完全一致。 */
  operationId?: string
}

export function updateDocument(id: string, input: UpdateDocumentInput) {
  const bytes = new TextEncoder().encode(JSON.stringify(input))
  if (bytes.length > DOC_SAVE_CHUNK_THRESHOLD) {
    return updateDocumentByChunks(id, bytes)
  }
  return apiRequest<DocumentFull>(`/documents/${id}`, {
    method: 'PUT',
    body: input,
  })
}

async function chunkJson<T>(path: string, init: RequestInit): Promise<T> {
  const headers = new Headers(init.headers)
  const token = getToken()
  if (token) headers.set('Authorization', `Bearer ${token}`)
  if (typeof init.body === 'string') headers.set('Content-Type', 'application/json')
  const base = (import.meta.env.VITE_API_BASE as string | undefined) || '/api'
  const res = await fetch(`${base}${path}`, { ...init, headers })
  const text = await res.text()
  let parsed: unknown = null
  if (text) {
    try {
      parsed = JSON.parse(text)
    } catch {
      parsed = null
    }
  }
  if (!res.ok) {
    const obj = parsed && typeof parsed === 'object' ? (parsed as { message?: string; code?: string }) : {}
    throw new ApiError(res.status, obj.message || '保存失败', obj.code, parsed)
  }
  return parsed as T
}

async function updateDocumentByChunks(id: string, bytes: Uint8Array): Promise<DocumentFull> {
  const prepared = await chunkJson<{ id: string; partSize: number }>(`/documents/${id}/save-chunks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sizeBytes: bytes.length, partSize: DOC_SAVE_PART_SIZE }),
  })
  const partSize = prepared.partSize || DOC_SAVE_PART_SIZE
  const count = Math.ceil(bytes.length / partSize)
  for (let index = 0; index < count; index += 1) {
    const start = index * partSize
    const part = bytes.slice(start, Math.min(bytes.length, start + partSize))
    await chunkJson(`/documents/${id}/save-chunks/${prepared.id}/part?index=${index}`, {
      method: 'POST',
      body: part,
    })
  }
  return chunkJson<DocumentFull>(`/documents/${id}/save-chunks/${prepared.id}/finish`, {
    method: 'POST',
  })
}

/**
 * 块级增量保存（清单 v2 #2）。
 *
 * 只传变更块，服务端在已存原文上做区间替换，再走与整篇保存相同的
 * 乐观锁 / 权限守卫 / 抽取 / 审计管线。
 *
 * 返回体与 updateDocument 一致（完整文档），前端可以无缝替换本地状态。
 */
export function patchDocumentBlocks(
  id: string,
  input: {
    patches: Array<
      | { op: 'replace'; blockId: string; html: string }
      | { op: 'delete'; blockId: string }
      | { op: 'insert'; anchorId: string; html: string }
    >
    /** 与整篇保存同一语义：标题变更随这次请求一起落库。 */
    title?: string
    expectedSaveVersion?: number
    operationId?: string
  },
) {
  return apiRequest<DocumentFull>(`/documents/${id}/blocks`, {
    method: 'PATCH',
    body: input,
  })
}

/** 更新画布标题图标。 */
export function setDocumentIcon(id: string, icon: string) {
  return apiRequest<DocumentSummary>(`/documents/${id}/icon`, {
    method: 'PATCH',
    body: { icon },
  })
}

/** 固定 / 取消固定画布在项目页的位置。 */
export function setDocumentPinned(id: string, pinned: boolean) {
  return apiRequest<{ pinned: boolean }>(`/documents/${id}/pin`, {
    method: 'PATCH',
    body: { pinned },
  })
}

/** 按拖拽后的顺序重排项目下的画布。 */
export function reorderProjectCanvases(projectId: string, ids: string[]) {
  return apiRequest<{ reordered: number }>(`/projects/${projectId}/canvases/reorder`, {
    method: 'PUT',
    body: { ids },
  })
}

export function renameDocument(id: string, title: string, expectedSaveVersion?: number) {
  return apiRequest<DocumentSummary>(`/documents/${id}/title`, {
    method: 'PATCH',
    body: expectedSaveVersion == null ? { title } : { title, expectedSaveVersion },
    retry: 0,
  })
}

/**
 * Clone a document server-side. The server inserts a new kb_documents row
 * with a fresh id and a deep copy of the source payload.
 */
export function cloneDocument(
  id: string,
  input?: { title?: string; notes?: string },
) {
  return apiRequest<DocumentFull>(`/documents/${id}/clone`, {
    method: 'POST',
    body: input ?? {},
    retry: 0,
  })
}

export function deleteDocument(id: string) {
  return apiRequest<void>(`/documents/${id}`, { method: 'DELETE' })
}

export function createRevision(
  id: string,
  input?: { expectedHeadRevisionId?: string | null; expectedSaveVersion?: number; label?: string },
) {
  return apiRequest<{
    document: DocumentFull
    revision: RevisionSummary
    contentHash?: string | null
  }>(`/documents/${id}/revisions`, { method: 'POST', body: input || {} })
}

// 重载保留旧调用的数组类型；只有显式传第二个参数时才使用分页结构。
export function listRevisions(id: string): Promise<RevisionSummary[]>
export function listRevisions(
  id: string,
  params: { limit?: number; cursor?: string; offset?: number },
): Promise<RevisionPage>
export function listRevisions(
  id: string,
  params?: { limit?: number; cursor?: string; offset?: number },
) {
  const q = new URLSearchParams()
  if (params) {
    // 空对象也明确表示新分页请求，因此补默认 limit，避免服务端走旧数组分支。
    q.set('limit', String(params.limit ?? 50))
    if (params.cursor) q.set('cursor', params.cursor)
    if (params.offset != null) q.set('offset', String(params.offset))
  }
  const qs = q.toString()
  return apiRequest<RevisionSummary[] | RevisionPage>(
    `/documents/${id}/revisions${qs ? `?${qs}` : ''}`,
  )
}

export function materializeRevision(id: string, rid: string) {
  return apiRequest<{
    documentId: string
    revisionId: string
    revisionType: string
    label: string | null
    createdAt: string
    contentHash?: string | null
    data: CanvasDocumentJSON
  }>(`/documents/${id}/revisions/${rid}/materialize`)
}

export function restoreDocument(
  id: string,
  input: {
    revisionId: string
    expectedHeadRevisionId?: string | null
    expectedSaveVersion?: number
    label?: string
  },
) {
  return apiRequest<DocumentFull>(`/documents/${id}/restore`, {
    method: 'POST',
    body: input,
  })
}

export type StatsRange = '7d' | '30d' | '90d' | 'year'
export type StatsGranularity = 'day' | 'week' | 'month'

export type StatsCompare = { current: number; previous: number }

export type StatsBucket = {
  start: string
  created: number
  edited: number
  revisions: number
}

export type TemplateStat = {
  templateId: string
  canvasType: string
  total: number
  created: number
  edited: number
  series: number[]
}

export type HeatCell = { date: string; count: number }

export type ActivityStats = {
  activeDays: number
  previousActiveDays: number
  streak: number
  longest: number
}

export type RecentEdit = {
  id: string
  title: string
  templateId: string | null
  canvasType: string
  createdAt: string
  updatedAt: string
}

export type DocumentStats = {
  range: StatsRange | string
  granularity: StatsGranularity | string
  timezone: string
  from: string
  to: string
  previousFrom: string
  previousTo: string
  documents: StatsCompare
  weekCreated: StatsCompare
  monthCreated: StatsCompare
  weekEdited: StatsCompare
  monthEdited: StatsCompare
  revisions: StatsCompare
  activeTemplates: StatsCompare
  rangeCreated: StatsCompare
  rangeEdited: StatsCompare
  totals: { revisions: number; templates: number }
  activity: ActivityStats
  series: StatsBucket[]
  templates: TemplateStat[]
  heatmap: HeatCell[]
  recent: RecentEdit[]
}

export function getDocumentStats(
  params?: {
    range?: StatsRange
    granularity?: StatsGranularity
  },
  opts?: { fresh?: boolean; signal?: AbortSignal },
) {
  const q = new URLSearchParams()
  if (params?.range) q.set('range', params.range)
  if (params?.granularity) q.set('granularity', params.granularity)
  const qs = q.toString()
  return apiRequest<DocumentStats>(`/documents/stats${qs ? `?${qs}` : ''}`, {
    signal: opts?.signal,
    cache: opts?.fresh ? 'reload' : 'default',
  })
}

export function searchDocuments(
  params: {
    q?: string
    templateId?: string
    limit?: number
    projectId?: string
    /** 只搜画布，排除知识库富文本。 */
    excludeDoc?: boolean
  },
  opts?: { signal?: AbortSignal },
) {
  const q = new URLSearchParams()
  if (params.q) q.set('q', params.q)
  if (params.templateId) q.set('templateId', params.templateId)
  if (params.limit != null) q.set('limit', String(params.limit))
  if (params.projectId) q.set('projectId', params.projectId)
  if (params.excludeDoc) q.set('excludeDoc', '1')
  const qs = q.toString()
  return apiRequest<SearchHit[]>(`/documents/search${qs ? `?${qs}` : ''}`, {
    signal: opts?.signal,
    cache: 'no-store',
  })
}

export function diffRevisions(
  id: string,
  ridA: string,
  against?: string | null,
) {
  const q = new URLSearchParams()
  if (against) q.set('against', against)
  const qs = q.toString()
  return apiRequest<DiffResult>(
    `/documents/${id}/revisions/${ridA}/diff${qs ? `?${qs}` : ''}`,
  )
}

export function getAIContext(id: string) {
  return apiRequest<AIContext>(`/documents/${id}/ai-context`)
}

/**
 * 抓取来源文档的正文快照，供跨文档同步块刷新使用。
 * 指定面板时取该面板，否则取第一个有正文的面板。
 */
export async function fetchDocumentTextSnapshot(
  id: string,
  panelId?: string,
): Promise<{ text: string; panelId?: string }> {
  const ctx = await getAIContext(id)
  const panels = Array.isArray(ctx?.panels) ? ctx.panels : []
  const wanted = (panelId || '').trim()
  const picked = wanted
    ? panels.find((p) => p && p.panelId === wanted && p.text && p.text.trim())
    : panels.find((p) => p && p.text && p.text.trim())
  if (!picked) return { text: '' }
  return { text: picked.text.slice(0, 4000), panelId: picked.panelId }
}

export function getAICorpus(params?: {
  templateId?: string
  q?: string
  limit?: number
}) {
  const q = new URLSearchParams()
  if (params?.templateId) q.set('templateId', params.templateId)
  if (params?.q) q.set('q', params.q)
  if (params?.limit != null) q.set('limit', String(params.limit))
  const qs = q.toString()
  return apiRequest<AIContext[]>(`/documents/ai-corpus${qs ? `?${qs}` : ''}`)
}

/** 协同通道票据：短时效、一次性，避免把 JWT 放进 WebSocket 的 query。 */
export type CollabTicket = {
  ticket: string
  /** 有效秒数。 */
  expiresIn: number
}

/** 换一张协同握手票据（Bearer 鉴权，服务端校验文档访问权）。 */
export async function requestCollabTicket(documentId: string): Promise<CollabTicket> {
  return apiRequest<CollabTicket>(`/documents/${encodeURIComponent(documentId)}/collab-ticket`, {
    method: 'POST',
  })
}
