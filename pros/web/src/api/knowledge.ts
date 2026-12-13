import { apiRequest } from './http'
import type { FieldDef } from './knowledge_v5'

export type KnowledgeNodeType =
  | 'folder'
  | 'doc'
  | 'canvas'
  | 'note'
  | 'sheet'
  | 'mindmap'
  | 'attachment'
  | 'shortcut'

export type KnowledgeNode = {
  id: string
  projectId: string
  /** 所属知识库；为空表示还没归类。 */
  spaceId: string | null
  parentId: string | null
  nodeType: KnowledgeNodeType
  documentId: string | null
  targetNodeId?: string | null
  title: string
  sortOrder: number
  icon: string
  /** 别名/短名：飞书知识库允许节点用短名被引用。 */
  alias: string
  /** 摘要：目录卡片与搜索结果读它。 */
  summary: string
  /** 标题的拼音与首字母：中文按拼音检索。 */
  pinyin: string
  /** 可见范围：space（空间内）| private（仅 allowedUsers）。 */
  visibility: 'space' | 'private'
  /** 私有节点的可见用户 ID（逗号分隔）。 */
  allowedUsers: string
  favorite: boolean
  locked: boolean
  /** 非空表示在回收站里。 */
  trashedAt: string | null
  /** 回收站附注：谁删的、原来的父级标题。 */
  trashActor?: string
  trashParent?: string
  /** 非空表示已归档。 */
  archivedAt: string | null
  /** 指向的文档是什么类型的画布（画布节点用）。 */
  documentCanvasType: string
  /** 指向的文档用的是哪个模板（画布节点用它决定打开方式）。 */
  documentTemplateId: string
  createdAt: string
  updatedAt: string
  /** 正文去掉 HTML 标签后的字符数：目录按字数排序用（服务端拼上）。 */
  wordCount?: number
}

/**
 * 知识库（项目下的知识空间）：一个项目可以有多个，
 * 项目页与画布并列展示，目录树按它分组。
 */
export type KnowledgeSpace = {
  id: string
  projectId: string
  name: string
  icon: string
  summary: string
  sortOrder: number
  /** 是否固定在项目页顶部。 */
  pinned?: boolean
  /** 库里的节点数（不含回收站）。 */
  nodeCount: number
  /** 新建文档时优先使用的模板。 */
  defaultTemplateId?: string
  /** 整空间只读公开。 */
  isPublic?: boolean
  publicSiteSlug?: string
  publicDomain?: string
  /** 回收站保留天数；0 表示系统默认 30。 */
  trashRetainDays?: number
  coverUrl?: string
  themeColor?: string
  webhookUrl?: string
  homeLayout?: string
  /** 浏览者是否可评论。 */
  viewerCanComment?: boolean
  versionRetainCount?: number
  createdAt: string
  updatedAt: string
  /** 正文去掉 HTML 标签后的字符数：目录按字数排序用（服务端拼上）。 */
  wordCount?: number
}

/**
 * 取目录树。
 * spaceId 为空时返回项目下全部节点（引用、嵌入、跨库检索需要全量视图）。
 */
export function getKnowledgeTree(projectId: string, spaceId?: string | null) {
  const query = spaceId ? `?spaceId=${encodeURIComponent(spaceId)}` : ''
  return apiRequest<KnowledgeNode[]>(`/projects/${projectId}/knowledge/tree${query}`, {
    cache: 'no-store',
  })
}

/**
 * 条 12：目录树的游标分页响应。
 * 不带 cursor / keyset 参数时接口仍返回旧的裸数组，两种形态并存。
 */
export type KnowledgeTreePage = {
  items: KnowledgeNode[]
  nextCursor?: string
  /** 本页最后一行在变更流里的位置，可直接作为增量变更的基线。 */
  cursor?: string
  hasMore: boolean
  limit: number
  total: number
}

/**
 * 条 12：按游标取一页目录树。
 * limit 默认 200，上限 500。
 */
export function getKnowledgeTreePage(
  projectId: string,
  options?: { spaceId?: string | null; limit?: number; cursor?: string },
) {
  const params = new URLSearchParams()
  params.set('keyset', '1')
  if (options?.spaceId) params.set('spaceId', options.spaceId)
  if (options?.limit) params.set('limit', String(options.limit))
  if (options?.cursor) params.set('cursor', options.cursor)
  return apiRequest<KnowledgeTreePage>(
    `/projects/${projectId}/knowledge/tree?${params.toString()}`,
    { cache: 'no-store' },
  )
}

/**
 * 条 12：目录树的增量变更集（added / updated / removed）。
 * since 是 RFC3339 时间水位；cursor 是上一次返回的水位游标（优先）。
 */
export type KnowledgeTreeChanges = {
  added: KnowledgeNode[]
  updated: KnowledgeNode[]
  removed: KnowledgeNode[]
  cursor: string
  hasMore: boolean
}

export function getKnowledgeTreeChanges(
  projectId: string,
  options?: { spaceId?: string | null; since?: string; cursor?: string; limit?: number },
) {
  const params = new URLSearchParams()
  if (options?.spaceId) params.set('spaceId', options.spaceId)
  if (options?.cursor) params.set('cursor', options.cursor)
  else if (options?.since) params.set('since', options.since)
  if (options?.limit) params.set('limit', String(options.limit))
  return apiRequest<KnowledgeTreeChanges>(
    `/projects/${projectId}/knowledge/tree/changes?${params.toString()}`,
    { cache: 'no-store' },
  )
}

export function listKnowledgeSpaces(projectId: string) {
  return apiRequest<KnowledgeSpace[]>(`/projects/${projectId}/knowledge/spaces`, {
    cache: 'no-store',
  })
}

export function createKnowledgeSpace(
  projectId: string,
  input: { name: string; icon?: string; summary?: string },
) {
  return apiRequest<KnowledgeSpace>(`/projects/${projectId}/knowledge/spaces`, {
    method: 'POST',
    body: input,
  })
}

export function updateKnowledgeSpace(
  projectId: string,
  spaceId: string,
  input: {
    name?: string
    icon?: string
    summary?: string
    pinned?: boolean
    defaultTemplateId?: string
    isPublic?: boolean
    publicSiteSlug?: string
    publicDomain?: string
    trashRetainDays?: number
    coverUrl?: string
    themeColor?: string
    webhookUrl?: string
    homeLayout?: string
    viewerCanComment?: boolean
  versionRetainCount?: number
  },
) {
  return apiRequest<KnowledgeSpace>(`/projects/${projectId}/knowledge/spaces/${spaceId}`, {
    method: 'PATCH',
    body: input,
  })
}

/** 按拖拽后的顺序重排项目下的知识库。 */
export function reorderKnowledgeSpaces(projectId: string, ids: string[]) {
  return apiRequest<{ reordered: number }>(
    `/projects/${projectId}/knowledge/spaces/reorder`,
    {
      method: 'POST',
      body: { ids },
    },
  )
}

export function deleteKnowledgeSpace(projectId: string, spaceId: string) {
  return apiRequest<{ deleted: boolean }>(`/projects/${projectId}/knowledge/spaces/${spaceId}`, {
    method: 'DELETE',
  })
}

export function createKnowledgeNode(
  projectId: string,
  input: {
    parentId?: string | null
    /** 归属的知识库；不传则落到项目的首个知识库。 */
    spaceId?: string | null
    nodeType: KnowledgeNodeType
    title: string
    icon?: string
    documentId?: string
    createDoc?: boolean
    /** 标题的拼音与首字母（pinyin-pro 生成）：中文按拼音检索。 */
    pinyin?: string
  },
) {
  return apiRequest<KnowledgeNode>(`/projects/${projectId}/knowledge/nodes`, {
    method: 'POST',
    body: input,
  })
}

export function updateKnowledgeNode(
  projectId: string,
  nodeId: string,
  input: { title?: string; icon?: string; documentId?: string; pinyin?: string; expectedUpdatedAt?: string },
) {
  return apiRequest<KnowledgeNode>(
    `/projects/${projectId}/knowledge/nodes/${nodeId}`,
    { method: 'PATCH', body: input },
  )
}

export function copyKnowledgeSpace(projectId: string, spaceId: string) {
  return apiRequest<KnowledgeSpace & { copyNotes?: string[] }>(
    `/projects/${projectId}/knowledge/spaces/${spaceId}/copy`,
    { method: 'POST' },
  )
}

export function moveNodeToSpace(
  projectId: string,
  nodeId: string,
  input: { spaceId: string; parentId?: string | null },
) {
  return apiRequest<KnowledgeNode>(`/projects/${projectId}/knowledge/nodes/${nodeId}/space`, {
    method: 'POST',
    body: input,
  })
}

export function moveKnowledgeNode(
  projectId: string,
  nodeId: string,
  input: { parentId?: string | null; sortOrder?: number },
) {
  return apiRequest<KnowledgeNode>(
    `/projects/${projectId}/knowledge/nodes/${nodeId}/move`,
    { method: 'POST', body: input },
  )
}

export function reorderKnowledgeNodes(projectId: string, ids: string[]) {
  return apiRequest<{ reordered: number }>(
    `/projects/${projectId}/knowledge/reorder`,
    { method: 'POST', body: { ids } },
  )
}

export function deleteKnowledgeNode(projectId: string, nodeId: string, promote = false) {
  const suffix = promote ? '?promote=1' : ''
  return apiRequest<{ deleted: boolean }>(
    `/projects/${projectId}/knowledge/nodes/${nodeId}${suffix}`,
    { method: 'DELETE' },
  )
}

/** 反向引用：哪些文档 @ 或嵌入了 targetDocId。 */
export type PageReference = {
  id: string
  sourceDocId: string
  targetDocId: string
  refType: 'mention' | 'embed'
  targetLabel: string
  createdAt: string
}

export function listBackrefs(documentId: string) {
  return apiRequest<PageReference[]>(`/documents/${documentId}/backrefs`, {
    cache: 'no-store',
  })
}

// ---------------------------------------------------------------- 知识库 2.0

export type KnowledgeTemplate = {
  id: string
  ownerUserId: string | null
  projectId: string | null
  key: string
  label: string
  icon: string
  category: string
  /** 作用域：personal | team | project（builtin 模板为 personal）。 */
  scope: string
  html: string
  builtin: boolean
  /** 团队模板是否已发布（发布后空间成员可见）。 */
  published: boolean
  publishedAt: string | null
  sortOrder: number
}

export function listTemplates(projectId: string) {
  return apiRequest<KnowledgeTemplate[]>(`/projects/${projectId}/knowledge/templates`, {
    cache: 'no-store',
  })
}

export function createTemplate(
  projectId: string,
  input: {
    key?: string
    label: string
    icon?: string
    category?: string
    html?: string
    scope?: 'personal' | 'team' | 'project'
  },
) {
  return apiRequest<KnowledgeTemplate>(`/projects/${projectId}/knowledge/templates`, {
    method: 'POST',
    body: input,
  })
}

export function deleteTemplate(projectId: string, templateId: string) {
  return apiRequest<{ deleted: boolean }>(
    `/projects/${projectId}/knowledge/templates/${templateId}`,
    { method: 'DELETE' },
  )
}

export function updateNodeMeta(
  projectId: string,
  nodeId: string,
  input: {
    alias?: string
    summary?: string
    favorite?: boolean
    locked?: boolean
    archived?: boolean
    trashed?: boolean
  },
) {
  return apiRequest<KnowledgeNode>(`/projects/${projectId}/knowledge/nodes/${nodeId}/meta`, {
    method: 'PATCH',
    body: input,
  })
}

export function listTrash(projectId: string, spaceId?: string) {
  const query = spaceId ? `?spaceId=${encodeURIComponent(spaceId)}` : ''
  return apiRequest<KnowledgeNode[]>(`/projects/${projectId}/knowledge/trash${query}`, {
    cache: 'no-store',
  })
}

export function purgeNode(projectId: string, nodeId: string) {
  return apiRequest<{ purged: boolean }>(
    `/projects/${projectId}/knowledge/nodes/${nodeId}/purge`,
    { method: 'DELETE' },
  )
}

export function copyNode(projectId: string, nodeId: string, parentId?: string | null) {
  return apiRequest<KnowledgeNode>(`/projects/${projectId}/knowledge/nodes/${nodeId}/copy`, {
    method: 'POST',
    body: { parentId: parentId ?? null },
  })
}

export function batchKnowledgeNodes(
  projectId: string,
  input: { ids: string[]; op: string; parentId?: string | null; value?: string },
) {
  return apiRequest<{ affected: number }>(`/projects/${projectId}/knowledge/batch`, {
    method: 'POST',
    body: input,
  })
}

export type KnowledgeSummary = {
  nodeCount: number
  docCount: number
  folderCount: number
  commentCount: number
  openComments: number
  tagCount: number
  recentUpdates: KnowledgeNode[]
  contributors: { ownerUserId: string; documents: number }[]
  health: { kind: string; docId: string; title: string; message: string }[]
}

/**
 * 概览首屏真正用到的字段。
 *
 * 完整汇总里还有 contributors（贡献人榜单），概览页并不渲染它，
 * 在 api 层裁掉可以少占一份内存，也避免组件误用。
 */
export type KnowledgeSummaryLite = Omit<KnowledgeSummary, 'contributors'>

/**
 * 知识库概览汇总。
 *
 * spaceId 决定统计口径：传了只统计该知识库；
 * 不传（全部知识库）则统计项目下所有知识库。
 */
export function getKnowledgeSummary(
  projectId: string,
  spaceId?: string | null,
  opts?: { signal?: AbortSignal },
) {
  const query = spaceId ? `?spaceId=${encodeURIComponent(spaceId)}` : ''
  return apiRequest<KnowledgeSummary>(`/projects/${projectId}/knowledge/summary${query}`, {
    cache: 'no-store',
    signal: opts?.signal,
  })
}

/**
 * 概览的轻量变体：只返回首屏要画的字段。
 *
 * 后端目前没有「精简汇总」模式，网络体量与完整汇总一致；
 * 裁剪发生在 api 层，组件不必知道 contributors 的存在。
 */
export async function getKnowledgeSummaryLite(
  projectId: string,
  spaceId?: string | null,
  opts?: { signal?: AbortSignal },
): Promise<KnowledgeSummaryLite> {
  const summary = await getKnowledgeSummary(projectId, spaceId, opts)
  const { contributors: _contributors, ...lite } = summary
  return lite
}

export type KnowledgeEvent = {
  id: string
  projectId: string
  eventType: string
  nodeId: string | null
  documentId: string | null
  actorUserId: string
  payload: string
  createdAt: string
}

export function listKnowledgeEvents(
  projectId: string,
  limit = 30,
  spaceId?: string | null,
  opts?: { signal?: AbortSignal },
) {
  const query = new URLSearchParams({ limit: String(limit) })
  if (spaceId) query.set('spaceId', spaceId)
  return apiRequest<KnowledgeEvent[]>(`/projects/${projectId}/knowledge/events?${query.toString()}`, {
    cache: 'no-store',
    signal: opts?.signal,
  })
}

/** 导出目录树 Markdown。spaceId 传了只导出该知识库。 */
export function exportKnowledgeTree(projectId: string, spaceId?: string | null) {
	const query = spaceId ? `?spaceId=${encodeURIComponent(spaceId)}` : ''
  return apiRequest<{ filename: string; format: string; content: string }>(
    `/projects/${projectId}/knowledge/export${query}`,
    { cache: 'no-store' },
  )
}

export type DocProperties = {
  docId: string
  ownerUserId: string
  status: 'draft' | 'published' | 'archived'
  reviewerUserId: string | null
  dueAt: string | null
  tags: string
  summary: string
  coverColor: string
  coverUrl: string
  /** 参与人（逗号分隔的用户 ID）。 */
  members: string
  /** 优先级：low | normal | high | urgent。 */
  priority: string
  /** 里程碑 / 迭代周期 / 自定义数值。 */
  milestone: string
  sprint: string
  number: number
  /** 自定义字段定义与取值。 */
  fields: FieldDef[]
  fieldValues: Record<string, unknown>
  /** 公式字段的计算结果。 */
  computed: Record<string, number>
  updatedAt: string
  createdAt: string
}

export function getDocProperties(documentId: string) {
  return apiRequest<DocProperties>(`/documents/${documentId}/properties`, {
    cache: 'no-store',
  })
}

export function updateDocProperties(
  documentId: string,
  input: {
    status?: string
    tags?: string
    summary?: string
    coverColor?: string
    coverUrl?: string
    dueAt?: string | null
    clearDueAt?: boolean
    reviewerUserId?: string | null
    members?: string
    priority?: string
    milestone?: string
    sprint?: string
    number?: number
  },
) {
  return apiRequest<DocProperties>(`/documents/${documentId}/properties`, {
    method: 'PUT',
    body: input,
  })
}

export type DocComment = {
  id: string
  docId: string
  authorUserId: string
  parentId: string | null
  quote: string
  anchor: number
  /** 划线区间（正文字符偏移）。 */
  anchorFrom: number
  anchorTo: number
  /** 被 @ 的用户 ID（逗号分隔）。 */
  mentions: string
  /** 表情回应：{"👍": ["userId"]}。 */
  reactions: Record<string, string[]>
  /** 当前用户是否未读。 */
  unread: boolean
  content: string
  resolved: boolean
  createdAt: string
  updatedAt: string
  /** 可选的 Yjs 相对位置，缺省时仍走划线/块偏移。 */
  yRel?: string
  blockId?: string | null
  blockOffset?: number
  /** 引用原文前后各约 40 字的上下文快照。 */
  contextBefore?: string
  contextAfter?: string
  /** 锚点状态：live（引用仍在正文）/ detached（引用已被删除，批注保留归档）。 */
  anchorState?: 'live' | 'detached'
  /** 失效原因：edit（正文编辑删除）/ command（删除块或段）。 */
  removedBy?: string
}

export function listComments(documentId: string) {
  return apiRequest<DocComment[]>(`/documents/${documentId}/comments`, {
    cache: 'no-store',
  })
}

export function addComment(
  documentId: string,
  input: {
    content: string
    quote?: string
    parentId?: string | null
    /** 划线区间（正文字符偏移）。 */
    anchorFrom?: number
    anchorTo?: number
    /** 被 @ 的用户 ID。 */
    mentions?: string[]
    blockId?: string | null
    blockOffset?: number
    yRel?: string
  },
) {
  return apiRequest<DocComment>(`/documents/${documentId}/comments`, {
    method: 'POST',
    body: input,
  })
}

export function updateComment(
  documentId: string,
  commentId: string,
  input: { content?: string; resolved?: boolean },
) {
  return apiRequest<DocComment>(`/documents/${documentId}/comments/${commentId}`, {
    method: 'PATCH',
    body: input,
  })
}

export function deleteComment(documentId: string, commentId: string) {
  return apiRequest<{ deleted: boolean }>(`/documents/${documentId}/comments/${commentId}`, {
    method: 'DELETE',
  })
}

export function touchView(documentId: string) {
  return apiRequest<{ ok: boolean }>(`/documents/${documentId}/view`, {
    method: 'POST',
  })
}

export type RecentKnowledgeView = {
  docId: string
  title: string
  viewedAt: string
}

export function listRecentViews(limit = 20) {
  return apiRequest<RecentKnowledgeView[]>(`/documents/knowledge/recent?limit=${limit}`, {
    cache: 'no-store',
  })
}

export function exportKnowledgeDoc(documentId: string, format: string) {
  return apiRequest<{ filename: string; format: string; content: string }>(
    `/documents/${documentId}/knowledge-export?format=${format}`,
    { cache: 'no-store' },
  )
}

// ---------------------------------------------------------------- 知识库 3.0

export type KnowledgeNodeData = {
  nodeId: string
  kind: 'sheet' | 'mindmap' | 'attachment'
  data: unknown
  updatedAt?: string
}

export function getNodeData(projectId: string, nodeId: string) {
  return apiRequest<KnowledgeNodeData>(
    `/projects/${projectId}/knowledge/nodes/${nodeId}/data`,
    { cache: 'no-store' },
  )
}

/** 条 56：分享页实时取数（挂 Base 时按记录级可见过滤）。普通编辑器请用 getNodeData。 */
export function getNodeDataScoped(projectId: string, nodeId: string) {
  return apiRequest<KnowledgeNodeData>(
    `/projects/${projectId}/knowledge/nodes/${nodeId}/data/scoped`,
    { cache: 'no-store' },
  )
}

export function saveNodeData(
  projectId: string,
  nodeId: string,
  kind: string,
  data: unknown,
  expectedUpdatedAt?: string,
) {
  return apiRequest<KnowledgeNodeData>(
    `/projects/${projectId}/knowledge/nodes/${nodeId}/data`,
    { method: 'PUT', body: { kind, data, expectedUpdatedAt } },
  )
}

export function unlinkedMentions(projectId: string, docId: string) {
  return apiRequest<KnowledgeNode[]>(`/projects/${projectId}/knowledge/docs/${docId}/unlinked`)
}

export function ensureDailyNote(projectId: string) {
  return apiRequest<KnowledgeNode>(`/projects/${projectId}/knowledge/daily-note`, { method: 'POST', body: {} })
}

export function clipUrl(projectId: string, url: string) {
  return apiRequest<KnowledgeNode>(`/projects/${projectId}/knowledge/clip`, { method: 'POST', body: { url } })
}

export function cloneNode(projectId: string, nodeId: string) {
  return apiRequest<KnowledgeNode>(`/projects/${projectId}/knowledge/nodes/${nodeId}/clone`, { method: 'POST', body: {} })
}

export function setHoistRoot(projectId: string, rootId: string) {
  return apiRequest(`/projects/${projectId}/knowledge/hoist`, { method: 'PUT', body: { rootId } })
}

export function dueFlashcards(projectId: string) {
  return apiRequest<Array<{ id: string; front: string; back: string }>>(`/projects/${projectId}/knowledge/flashcards/due`)
}

export function createFlashcard(
  projectId: string,
  body: { documentId?: string; front: string; back: string },
) {
  return apiRequest(`/projects/${projectId}/knowledge/flashcards`, { method: 'POST', body })
}

export function reviewFlashcard(projectId: string, cardId: string, rating: number) {
  return apiRequest(`/projects/${projectId}/knowledge/flashcards/${cardId}/review`, {
    method: 'POST',
    body: { rating },
  })
}

export function getDocSurface(projectId: string, docId: string) {
  return apiRequest<{ mode: string; frames: unknown; scene: unknown }>(
    `/projects/${projectId}/knowledge/docs/${docId}/surface`,
  )
}

export function saveDocSurface(
  projectId: string,
  docId: string,
  body: { mode: string; frames: unknown; scene: unknown },
) {
  return apiRequest(`/projects/${projectId}/knowledge/docs/${docId}/surface`, { method: 'PUT', body })
}

export function touchNodePresence(projectId: string, nodeId: string, editing: boolean) {
  return apiRequest(`/projects/${projectId}/knowledge/nodes/${nodeId}/presence`, {
    method: 'POST',
    body: { editing },
  })
}

/** 条 56：编辑者设置纯知识表某一行的可见范围（space | restricted）。旧版数组行无稳定 id 时不要调用。 */
export function setSheetRowVisibility(
  projectId: string,
  nodeId: string,
  rowKey: string,
  visibility: 'space' | 'restricted',
) {
  return apiRequest<KnowledgeNodeData>(
    `/projects/${projectId}/knowledge/nodes/${nodeId}/data/row-visibility`,
    { method: 'PUT', body: { rowKey, visibility } },
  )
}

export type KnowledgeShare = {
  id: string
  /** 被分享的文档；节点分享（导图 / 表格）时为空。 */
  documentId: string | null
  /** 被分享的知识库节点；文档分享时为空。 */
  nodeId?: string | null
  /** 内容类型：doc | canvas | mindmap | sheet。 */
  kind?: string
  projectId: string
  token: string
  role: 'view' | 'comment' | 'edit'
  createdBy: string
  expiresAt: string | null
  /** true 表示该分享设置了访问口令（口令只存摘要，明文不可还原）。 */
  hasPassword?: boolean
  /** false 时分享页禁止复制与导出。 */
  allowCopy: boolean
  /** 分享白名单（逗号分隔的用户 ID）：非空时仅名单内成员可访问。 */
  allowUsers: string
  /** 允许嵌入的父页面 origin；空=禁止嵌入。 */
  embedOrigins?: string
  embed?: string
  createdAt: string
}

export function listShares(documentId: string) {
  return apiRequest<KnowledgeShare[]>(`/documents/${documentId}/shares`, { cache: 'no-store' })
}

export function createShare(
  documentId: string,
  input: {
    role: 'view' | 'comment' | 'edit'
    expiresAt?: string | null
    /** 访问口令（服务端只存摘要）。 */
    password?: string
    /** false 时分享页禁止复制与导出。 */
    allowCopy?: boolean
    scope?: 'internet' | 'org' | 'users'
    allowUsers?: string
  },
) {
  return apiRequest<KnowledgeShare>(`/documents/${documentId}/shares`, {
    method: 'POST',
    body: input,
  })
}

export function revokeShare(documentId: string, shareId: string) {
  return apiRequest<{ revoked: boolean }>(`/documents/${documentId}/shares/${shareId}`, {
    method: 'DELETE',
  })
}

/**
 * 原地修改文档分享的访问口令（token 不变，旧口令立刻失效）。
 *
 * password 传空串表示清除口令：分享页从此不再要求口令。
 */
export function updateSharePassword(documentId: string, shareId: string, password: string) {
  return apiRequest<KnowledgeShare>(`/documents/${documentId}/shares/${shareId}/password`, {
    method: 'PATCH',
    body: { password },
  })
}

/** 条 67：文档分享嵌入域名白名单；空串禁止 iframe 嵌入。 */
export function updateShareEmbedOrigins(documentId: string, shareId: string, embedOrigins: string) {
  return apiRequest<KnowledgeShare>(`/documents/${documentId}/shares/${shareId}/embed-origins`, {
    method: 'PATCH',
    body: { embedOrigins },
  })
}


/** 列出知识库节点的分享链接（思维导图 / 多维表格）。 */
export function listNodeShares(projectId: string, nodeId: string) {
  return apiRequest<KnowledgeShare[]>(`/projects/${projectId}/knowledge/nodes/${nodeId}/shares`, {
    cache: 'no-store',
  })
}

/** 给知识库节点创建分享链接。 */
export function createNodeShare(
  projectId: string,
  nodeId: string,
  input: {
    role: 'view' | 'comment' | 'edit'
    expiresAt?: string | null
    /** 访问口令（服务端只存摘要）。 */
    password?: string
    /** false 时分享页禁止复制与导出。 */
    allowCopy?: boolean
    scope?: 'internet' | 'org' | 'users'
    allowUsers?: string
  },
) {
  return apiRequest<KnowledgeShare>(`/projects/${projectId}/knowledge/nodes/${nodeId}/shares`, {
    method: 'POST',
    body: input,
  })
}

/** 撤销节点分享链接。 */
export function revokeNodeShare(projectId: string, nodeId: string, shareId: string) {
  return apiRequest<{ revoked: boolean }>(
    `/projects/${projectId}/knowledge/nodes/${nodeId}/shares/${shareId}`,
    { method: 'DELETE' },
  )
}

/** 设置节点分享白名单。 */
export function setNodeShareAllowList(
  projectId: string,
  nodeId: string,
  shareId: string,
  allowUsers: string,
) {
  return apiRequest<KnowledgeShare>(
    `/projects/${projectId}/knowledge/nodes/${nodeId}/shares/${shareId}/allowlist`,
    { method: 'PATCH', body: { allowUsers } },
  )
}

export function updateNodeShareEmbedOrigins(
  projectId: string,
  nodeId: string,
  shareId: string,
  embedOrigins: string,
) {
  return apiRequest<KnowledgeShare>(
    `/projects/${projectId}/knowledge/nodes/${nodeId}/shares/${shareId}/embed-origins`,
    { method: 'PATCH', body: { embedOrigins } },
  )
}


/** 原地修改节点分享（导图 / 表格）的访问口令；空串表示清除口令。 */
export function updateNodeSharePassword(
  projectId: string,
  nodeId: string,
  shareId: string,
  password: string,
) {
  return apiRequest<KnowledgeShare>(
    `/projects/${projectId}/knowledge/nodes/${nodeId}/shares/${shareId}/password`,
    { method: 'PATCH', body: { password } },
  )
}

export type SharedDoc = {
  token: string
  /** 允许嵌入的父页面 origin 白名单。 */
  embedOrigins?: string
  /** 关联项目：已登录成员可对剥行的关联表块实时取数。 */
  projectId?: string
  role: 'view' | 'comment' | 'edit'
  /** 内容类型：doc | canvas | mindmap | sheet。 */
  kind: string
  title: string
  html: string
  /** 画布分享的模板与内容。 */
  canvas?: { templateId: string; data: unknown } | null
  /** 导图 / 表格的结构化内容。 */
  data?: unknown
  expiresAt: string | null
  /** false 时分享页禁止复制与导出。 */
  allowCopy: boolean
  /** true 表示这份分享需要口令，正文要带口令换取。 */
  requiresPassword: boolean
}

/** 链接卡片预览：标题 + 已转存到附件库的封面图本地路径。 */
export type LinkPreview = {
  url: string
  title: string
  image: string
}

/**
 * 取链接卡片预览。
 *
 * 抓取在**服务端**完成并走 netguard：内网 / 云元数据地址一律拒绝，
 * 封面图会被转存到附件库。前端不再直接访问用户填的第三方地址。
 */
export async function fetchLinkPreview(url: string): Promise<LinkPreview> {
  return apiRequest<LinkPreview>('/knowledge/link-preview', {
    method: 'POST',
    body: { url },
  })
}

/** 分享页是公开入口：用裸 fetch 拉取，访客不需要登录态。 */
export async function fetchSharedDoc(token: string, password = ''): Promise<SharedDoc> {
  const url = `/api/knowledge/shares/${encodeURIComponent(token)}`
  // 口令走请求体：放在查询串里会留在浏览器历史、Referer 和代理日志中。
  if (password) {
    const unlock = await fetch(`${url}/unlock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ password }),
    })
    if (!unlock.ok) throw await shareError(unlock)
    return (await unlock.json()) as SharedDoc
  }
  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
  })
  if (!res.ok) throw await shareError(res)
  return (await res.json()) as SharedDoc
}

/** 分享失效的原因码 → 访客能看懂的中文说明（清单 v3 #61）。 */
export const SHARE_ERROR_TEXT: Record<string, string> = {
  share_revoked: '该分享已被创建者撤销。',
  share_expired: '该分享已过有效期。',
  share_consumed: '该分享是一次性链接，已经被打开过了。',
  share_forbidden: '你没有访问这份分享的权限。',
  validation_error: '口令不正确。',
}

/** 按服务端原因码与状态码给出访客可读的说明。 */
export function shareErrorText(code: string, status: number): string {
  const text = SHARE_ERROR_TEXT[code]
  if (text) return text
  if (status === 410) return '该分享已失效。'
  if (status === 403) return '你没有访问这份分享的权限。'
  return '分享链接无效或已过期'
}

/** 把服务端的失效原因带进 Error.message，页面据此给出准确说明。 */
async function shareError(res: Response): Promise<Error> {
  let code = ''
  try {
    const data = (await res.json()) as { code?: string }
    code = data.code || ''
  } catch {
    code = ''
  }
  return new Error(shareErrorText(code, res.status))
}

export type DocVersion = {
  id: string
  documentId: string
  title: string
  html: string
  authorUserId: string
  saveVersion: number
  /** 版本备注：如「发布版」。 */
  label: string
  createdAt: string
  /** 协同整包；空表示该版本只有 HTML。 */
  yjsState?: string
}

export function listDocVersions(documentId: string, limit = 30) {
  return apiRequest<DocVersion[]>(`/documents/${documentId}/versions?limit=${limit}`, {
    cache: 'no-store',
  })
}

export function diffDocVersions(documentId: string, from: string, to: string) {
  return apiRequest<{ diff: string }>(`/documents/${documentId}/versions/${from}/diff/${to}`, {
    cache: 'no-store',
  })
}

export type KnowledgeGraph = {
  nodes: { id: string; title: string; nodeType: string; documentId: string; author: string }[]
  edges: { source: string; target: string; type: 'tree' | 'reference' }[]
}

/**
 * 知识图谱。
 *
 * spaceId 传了只画该知识库的节点与连线；不传则画项目下所有知识库。
 */
export function getKnowledgeGraph(projectId: string, spaceId?: string | null) {
  const query = spaceId ? `?spaceId=${encodeURIComponent(spaceId)}` : ''
  return apiRequest<KnowledgeGraph>(`/projects/${projectId}/knowledge/graph${query}`, {
    cache: 'no-store',
  })
}

export type KnowledgeSearchHit = {
  nodeId: string
  documentId: string
  title: string
  summary: string
  nodeType: string
  spaceId?: string
  spaceName?: string
  author: string
  authorId: string
  tags: string
  updatedAt: string
  snippet: string
  /** 命中评论时的评论 id，用来滚到那一条。 */
  commentId?: string
  /** 正文字数：搜索结果按字数排序时用。 */
  words: number
  /** 检索超时后降级（只按标题命中）时为 true（069）。 */
  degraded?: boolean
  /** 命中句之前的一段上下文（DSL 检索返回）。 */
  contextBefore?: string
  /** 命中句之后的一段上下文（DSL 检索返回）。 */
  contextAfter?: string
  /** 命中句在正文纯文本里的字符区间（DSL 检索返回）。 */
  matchStart?: number
  matchEnd?: number
  /** 本条结果命中的关键词，用于高亮。 */
  terms?: string[]
  /** 目录面包屑 */
  folderPath?: string
  hiddenReason?: string
}

/** 标签聚合（条 005）。 */

/** 项目里用过的标签及文档数。 */
export type KnowledgeTagAggregate = {
  tag: string
  count: number
}

/** 某个标签下的文档聚合结果。 */
export type KnowledgeTagDocuments = {
  tag: string
  total: number
  /** 挂进目录树的节点。 */
  nodes: KnowledgeNode[]
  /** 没挂进目录树的散落文档 id。 */
  docIds: string[]
}

/** 列出项目里用过的标签及文档数。 */
export function listProjectTags(projectId: string) {
  return apiRequest<KnowledgeTagAggregate[]>(
    `/projects/${projectId}/knowledge/tags`,
    { cache: 'no-store' },
  )
}

/** 列出某个标签下的全部文档（跨空间，按可见性过滤）。 */
export function listTagDocuments(projectId: string, tag: string) {
  return apiRequest<KnowledgeTagDocuments>(
    `/projects/${projectId}/knowledge/tags/${encodeURIComponent(tag)}/documents`,
    { cache: 'no-store' },
  )
}

/** 检索分面（条 055）。 */
export type KnowledgeSearchFacetValue = {
  value: string
  label?: string
  count: number
}

export type KnowledgeSearchFacet = {
  field: string
  values: KnowledgeSearchFacetValue[]
  total: number
}

export type KnowledgeSearchFacets = {
  query: string
  total: number
  facets: KnowledgeSearchFacet[]
}

/**
 * 取检索分面（按类型 / 知识库 / 作者 / 标签给出命中计数）。
 *
 * 分面计数与检索结果口径一致 —— 后端复用同一套 DSL 条件算命中集。
 */
export function searchKnowledgeFacets(
  projectId: string,
  params: { q?: string; includeArchived?: boolean } = {},
) {
  const query = new URLSearchParams()
  if (params.q) query.set('q', params.q)
  if (params.includeArchived) query.set('includeArchived', '1')
  const suffix = query.toString() ? `?${query.toString()}` : ''
  return apiRequest<KnowledgeSearchFacets>(
    `/projects/${projectId}/knowledge/search/facets${suffix}`,
    { cache: 'no-store' },
  )
}

export function searchKnowledgeSpace(
  projectId: string,
  params: {
    q?: string
    authorId?: string
    nodeType?: string
    limit?: number
    /** 排序：''（最近更新）| word（字数）| title（标题）。 */
    sort?: string
    /** 把检索范围限制在某个知识库内；不传 = 全部知识库。 */
    spaceId?: string | null
    /** 只搜这个文件夹及其子孙。 */
    folderId?: string | null
    /** 为真时结果包含已归档节点。默认排除。 */
    includeArchived?: boolean
  } = {},
) {
  const query = new URLSearchParams()
  if (params.q) query.set('q', params.q)
  if (params.authorId) query.set('authorId', params.authorId)
  if (params.nodeType) query.set('nodeType', params.nodeType)
  if (params.sort) query.set('sort', params.sort)
  if (params.limit) query.set('limit', String(params.limit))
  if (params.spaceId) query.set('spaceId', params.spaceId)
  if (params.folderId) query.set('folderId', params.folderId)
  if (params.includeArchived) query.set('includeArchived', '1')
  const suffix = query.toString() ? `?${query.toString()}` : ''
  return apiRequest<KnowledgeSearchHit[]>(
    `/projects/${projectId}/knowledge/search${suffix}`,
    { cache: 'no-store' },
  )
}

export type KnowledgeAnswer = {
  documentId: string
  title: string
  snippet: string
  score: number
  /** 出处：命中来自哪篇文档。 */
  source: string
  /** 置信度 0-1。 */
  confidence: number
  /** 句子级引用：带原文与字符区间，前端据此高亮。 */
  citations?: KnowledgeCitation[]
}

export type KnowledgeCitation = {
  docId: string
  /** 被引用的原句。 */
  quote: string
  /** 原句在正文纯文本里的字符区间。 */
  start: number
  end: number
  /** 命中块 id：对不上时为空。 */
  blockId?: string
}

/** 相关文档推荐（共现引用 / 同标签 / 同作者）。 */
export type RelatedDoc = {
  docId: string
  title: string
  /** 相关度分值，越大越相关。 */
  score: number
  /** 中文理由短语，例如「被 3 篇文档引用」。 */
  reason: string
  nodeId?: string
  spaceId?: string
  spaceName?: string
  updatedAt: string
}

export function askKnowledgeSpace(projectId: string, question: string) {
  return apiRequest<KnowledgeAnswer[]>(`/projects/${projectId}/knowledge/ask`, {
    method: 'POST',
    body: { question },
  })
}

/** 与某篇文档相关的其它文档（共现引用 / 同标签 / 同作者）。 */
export function listRelatedDocs(projectId: string, docId: string, limit = 6) {
  return apiRequest<RelatedDoc[]>(
    `/projects/${projectId}/knowledge/docs/${docId}/related?limit=${limit}`,
    { cache: 'no-store' },
  )
}

export type PresenceUser = {
  userId: string
  name: string
  avatar: string
  editing: boolean
  /** 协作者当前编辑位置（标题文本 + 偏移）。 */
  cursor: string
  lastSeen: string
}

export function heartbeatPresence(documentId: string, editing: boolean, cursor = '') {
  return apiRequest<{ ok: boolean }>(`/documents/${documentId}/presence`, {
    method: 'POST',
    body: { editing, cursor },
  })
}

export function listPresence(documentId: string) {
  return apiRequest<PresenceUser[]>(`/documents/${documentId}/presence`, { cache: 'no-store' })
}

export function getDocSummary(documentId: string) {
  return apiRequest<{ summary: string }>(`/documents/${documentId}/summary`, {
    cache: 'no-store',
  })
}

export function getDocTags(documentId: string) {
  return apiRequest<string[]>(`/documents/${documentId}/tags`, { cache: 'no-store' })
}

/** 飞书导入的逐条结果：成功给出 nodeId，失败给出原因，非文档节点给出说明。 */
export type FeishuImportResult = {
  title: string
  token: string
  nodeId: string
  error: string
  note: string
}

export function importFeishuSpace(
  projectId: string,
  spaceToken: string,
  parentId?: string | null,
  spaceId?: string | null,
) {
  return apiRequest<{ imported: number; results: FeishuImportResult[] }>(
    `/projects/${projectId}/knowledge/feishu/import`,
    {
      method: 'POST',
      body: { spaceToken, parentId: parentId ?? null, spaceId: spaceId ?? null },
    },
  )
}

/** 批量导入飞书在线文档：一次可粘贴多个文档链接（每行一个）。 */
export function importFeishuDocs(
  projectId: string,
  links: string[],
  parentId?: string | null,
  spaceId?: string | null,
) {
  return apiRequest<{ results: FeishuImportResult[] }>(
    `/projects/${projectId}/knowledge/feishu/import-docs`,
    {
      method: 'POST',
      body: { links, parentId: parentId ?? null, spaceId: spaceId ?? null },
    },
  )
}

/** 导入单篇飞书文档：粘贴飞书文档链接即可（087）。 */
export function importFeishuDoc(
  projectId: string,
  docToken: string,
  parentId?: string | null,
  spaceId?: string | null,
) {
  return apiRequest<KnowledgeNode>(`/projects/${projectId}/knowledge/feishu/import-doc`, {
    method: 'POST',
    body: { docToken, parentId: parentId ?? null, spaceId: spaceId ?? null },
  })
}

export function notifyFeishu(projectId: string, text: string) {
  return apiRequest<{ ok: boolean }>(`/projects/${projectId}/knowledge/feishu/notify`, {
    method: 'POST',
    body: { text },
  })
}

// ---------------------------------------------------------------- 知识库 4.0

/** 归档区节点。 */
export function listArchivedNodes(projectId: string, spaceId?: string) {
  const query = spaceId ? `?spaceId=${encodeURIComponent(spaceId)}` : ''
  return apiRequest<KnowledgeNode[]>(`/projects/${projectId}/knowledge/archived${query}`, {
    cache: 'no-store',
  })
}

/** 节点悬浮统计：子节点数、正文字数、评论数。 */
export type KnowledgeNodeStats = { children: number; words: number; comments: number }

export function getKnowledgeNodeStats(projectId: string, nodeId: string) {
  return apiRequest<KnowledgeNodeStats>(
    `/projects/${projectId}/knowledge/nodes/${nodeId}/stats`,
    { cache: 'no-store' },
  )
}

/** 关联推荐：同作者 / 同引用 / 同标签的相关文档。 */
export function getRelatedDocs(projectId: string, nodeId: string, limit = 6) {
  return apiRequest<KnowledgeSearchHit[]>(
    `/projects/${projectId}/knowledge/nodes/${nodeId}/related?limit=${limit}`,
    { cache: 'no-store' },
  )
}

/** 一键回填缺失的摘要。 */
export function fillKnowledgeSummaries(projectId: string) {
  return apiRequest<{ filled: number }>(`/projects/${projectId}/knowledge/summaries/fill`, {
    method: 'POST',
  })
}

export function updateTemplate(
  projectId: string,
  templateId: string,
  input: { label?: string; html?: string; sortOrder?: number; scope?: string },
) {
  return apiRequest<KnowledgeTemplate>(
    `/projects/${projectId}/knowledge/templates/${templateId}`,
    { method: 'PATCH', body: input },
  )
}

/** 把一篇文档另存为模板。 */
export function saveDocAsTemplate(documentId: string, label: string) {
  return apiRequest<KnowledgeTemplate>(`/documents/${documentId}/save-as-template`, {
    method: 'POST',
    body: { label },
  })
}

/** 跨项目检索。 */
export function globalSearchKnowledge(
  params: {
    q?: string
    projectId?: string
    nodeType?: string
    sort?: string
    limit?: number
    includeArchived?: boolean
  } = {},
) {
  const query = new URLSearchParams()
  if (params.q) query.set('q', params.q)
  if (params.projectId) query.set('projectId', params.projectId)
  if (params.nodeType) query.set('type', params.nodeType)
  if (params.sort) query.set('sort', params.sort)
  if (params.limit) query.set('limit', String(params.limit))
  if (params.includeArchived) query.set('includeArchived', '1')
  const suffix = query.toString() ? `?${query.toString()}` : ''
  return apiRequest<KnowledgeSearchHit[]>(`/knowledge/search/global${suffix}`, { cache: 'no-store' })
}

/** 多轮追问：把历史问题一起带上。 */
export function askKnowledgeFollowUp(projectId: string, question: string, context: string[]) {
  return apiRequest<KnowledgeAnswer[]>(`/projects/${projectId}/knowledge/ask/followup`, {
    method: 'POST',
    body: { question, context },
  })
}

/** 跨项目问答。 */
export function askKnowledgeGlobal(question: string) {
  return apiRequest<KnowledgeAnswer[]>('/knowledge/ask/global', {
    method: 'POST',
    body: { question },
  })
}


/** 整空间静态站 ZIP（条 32）：服务端拼装；超约 128MB 拒绝。 */
export async function exportKnowledgeStaticSite(projectId: string, spaceId?: string | null) {
  const query = spaceId ? `?spaceId=${encodeURIComponent(spaceId)}` : ''
  const res = await apiRequest<Blob>(`/projects/${projectId}/knowledge/export/static-site${query}`, {
    responseType: 'blob',
  })
  const url = URL.createObjectURL(res)
  const link = document.createElement('a')
  link.href = url
  link.download = 'knowledge-static-site.zip'
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

/** 整空间打包导出：目录树 + 每篇文档的 Markdown。spaceId 传了只打包该知识库。 */
export async function exportKnowledgeSpaceZip(projectId: string, spaceId?: string | null) {
	const query = spaceId ? `?spaceId=${encodeURIComponent(spaceId)}` : ''
  const res = await apiRequest<Blob>(`/projects/${projectId}/knowledge/export/zip${query}`, {
    responseType: 'blob',
  })
  const url = URL.createObjectURL(res)
  const link = document.createElement('a')
  link.href = url
  link.download = 'knowledge-space.zip'
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

/** 疑似重复文档分组。 */
export function listSimilarDocs(
  projectId: string,
  spaceId?: string | null,
  opts?: { signal?: AbortSignal },
) {
  const query = spaceId ? `?spaceId=${encodeURIComponent(spaceId)}` : ''
  return apiRequest<KnowledgeSearchHit[][]>(`/projects/${projectId}/knowledge/similar${query}`, {
    cache: 'no-store',
    signal: opts?.signal,
  })
}

export type KnowledgeQualityItem = {
  docId: string
  title: string
  kind: string
  detail: string
  suggest: string
}

/** 文档质量体检。 */
export function listQualityIssues(
  projectId: string,
  limit = 50,
  spaceId?: string | null,
  opts?: { signal?: AbortSignal },
) {
  const query = new URLSearchParams({ limit: String(limit) })
  if (spaceId) query.set('spaceId', spaceId)
  return apiRequest<KnowledgeQualityItem[]>(
    `/projects/${projectId}/knowledge/quality?${query.toString()}`,
    { cache: 'no-store', signal: opts?.signal },
  )
}

/** 敏感内容扫描。 */
export function scanSensitiveText(projectId: string, text: string) {
  return apiRequest<{ kind: string; match: string }[]>(
    `/projects/${projectId}/knowledge/scan`,
    { method: 'POST', body: { text } },
  )
}

/** 给历史版本加备注。 */
export function labelDocVersion(documentId: string, versionId: string, label: string) {
  return apiRequest<DocVersion>(`/documents/${documentId}/versions/${versionId}/label`, {
    method: 'POST',
    body: { label },
  })
}

/** 版本作者显示名。 */
export function listVersionAuthors(documentId: string) {
  return apiRequest<Record<string, string>>(`/documents/${documentId}/versions/authors`, {
    cache: 'no-store',
  })
}

/** 分享页评论（role=comment / edit）。 */
export async function addShareComment(token: string, password: string, content: string) {
  const res = await fetch(`/api/knowledge/shares/${encodeURIComponent(token)}/comments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password, content }),
  })
  if (!res.ok) throw new Error('评论失败')
  return (await res.json()) as DocComment
}

/** 分享页保存正文（role=edit）。 */
export async function updateShareContent(token: string, password: string, html: string) {
  const res = await fetch(`/api/knowledge/shares/${encodeURIComponent(token)}/content`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password, html }),
  })
  if (!res.ok) throw new Error('保存失败')
  return (await res.json()) as { ok: boolean }
}

/** 清理超期回收站节点。 */
export function purgeExpiredTrash(projectId: string, keepDays?: number) {
  const body = keepDays === undefined ? {} : { keepDays }
  return apiRequest<{ purged: number }>(`/projects/${projectId}/knowledge/trash/purge`, {
    method: 'POST',
    body,
  })
}

export function createKnowledgeShortcut(
  projectId: string,
  input: { targetNodeId: string; parentId?: string | null; spaceId?: string | null; title?: string },
) {
  return apiRequest<KnowledgeNode>(`/projects/${projectId}/knowledge/shortcuts`, {
    method: 'POST',
    body: input,
  })
}

export type KnowledgeSpaceGroup = {
  id: string
  projectId: string
  spaceId: string
  name: string
  role: string
  createdAt: string
  updatedAt: string
  /** 正文去掉 HTML 标签后的字符数：目录按字数排序用（服务端拼上）。 */
  wordCount?: number
}

export function listKnowledgeSpaceGroups(projectId: string, spaceId: string) {
  return apiRequest<KnowledgeSpaceGroup[]>(`/projects/${projectId}/knowledge/spaces/${spaceId}/groups`, {
    cache: 'no-store',
  })
}

export function createKnowledgeSpaceGroup(
  projectId: string,
  spaceId: string,
  input: { name: string; role?: string },
) {
  return apiRequest<KnowledgeSpaceGroup>(`/projects/${projectId}/knowledge/spaces/${spaceId}/groups`, {
    method: 'POST',
    body: input,
  })
}

export function deleteKnowledgeSpaceGroup(projectId: string, spaceId: string, groupId: string) {
  return apiRequest<{ ok: boolean }>(
    `/projects/${projectId}/knowledge/spaces/${spaceId}/groups/${groupId}`,
    { method: 'DELETE' },
  )
}

export function addKnowledgeSpaceGroupMember(
  projectId: string,
  spaceId: string,
  groupId: string,
  userId: string,
) {
  return apiRequest<{ ok: boolean }>(
    `/projects/${projectId}/knowledge/spaces/${spaceId}/groups/${groupId}/members`,
    { method: 'POST', body: { userId } },
  )
}

export function removeKnowledgeSpaceGroupMember(
  projectId: string,
  spaceId: string,
  groupId: string,
  userId: string,
) {
  return apiRequest<{ ok: boolean }>(
    `/projects/${projectId}/knowledge/spaces/${spaceId}/groups/${groupId}/members/${userId}`,
    { method: 'DELETE' },
  )
}

/** Notion / Markdown ZIP 整库导入。 */
export async function importNotionZip(
  projectId: string,
  file: File,
  parentId?: string | null,
  spaceId?: string | null,
) {
  const qs = new URLSearchParams()
  if (parentId) qs.set('parentId', parentId)
  if (spaceId) qs.set('spaceId', spaceId)
  const form = new FormData()
  form.append('file', file)
  const q = qs.toString() ? `?${qs.toString()}` : ''
  return apiRequest<{ results: { title: string; nodeId: string; error: string; note: string }[] }>(
    `/projects/${projectId}/knowledge/import/notion-zip${q}`,
    { method: 'POST', body: form },
  )
}


export async function exportKnowledgeSubtree(projectId: string, rootId: string) {
  return apiRequest<{ content: string; filename: string }>(`/projects/${projectId}/knowledge/export/subtree`, {
    method: 'POST',
    body: JSON.stringify({ rootId }),
  })
}

export async function replaceKnowledgeAttachment(
  projectId: string,
  nodeId: string,
  body: { path: string; filename?: string; size?: number; mimeType?: string },
) {
  return apiRequest<KnowledgeNode>(`/projects/${projectId}/knowledge/nodes/${nodeId}/replace-attachment`, {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export async function fetchPublicKnowledgeSpace(spaceId: string) {
  return apiRequest<{ space: KnowledgeSpace; nodes: KnowledgeNode[] }>(`/public/knowledge/spaces/${spaceId}`, {
    cache: 'no-store',
  })
}

export async function getPublicKnowledgeSite(slug: string) {
  return apiRequest<{ space: KnowledgeSpace; nodes: KnowledgeNode[] }>(
    `/public/knowledge/sites/${encodeURIComponent(slug)}`,
    { cache: 'no-store' },
  )
}

export async function getPublicKnowledgeByHost(host?: string) {
  const q = host ? `?host=${encodeURIComponent(host)}` : ''
  return apiRequest<{ space: KnowledgeSpace; nodes: KnowledgeNode[] }>(`/public/knowledge/by-host${q}`, {
    cache: 'no-store',
  })
}

export type PublicKnowledgeDoc = {
  nodeId: string
  title: string
  nodeType: string
  kind: string
  html?: string
  markdown?: string
}

export async function getPublicKnowledgeSiteNode(slug: string, nodeId: string) {
  return apiRequest<PublicKnowledgeDoc>(
    `/public/knowledge/sites/${encodeURIComponent(slug)}/nodes/${encodeURIComponent(nodeId)}`,
    { cache: 'no-store' },
  )
}

export async function getPublicKnowledgeByHostNode(nodeId: string, host?: string) {
  const q = host ? `?host=${encodeURIComponent(host)}` : ''
  return apiRequest<PublicKnowledgeDoc>(
    `/public/knowledge/by-host/nodes/${encodeURIComponent(nodeId)}${q}`,
    { cache: 'no-store' },
  )
}



export function previewDeleteKnowledgeSpace(projectId: string, spaceId: string) {
  return apiRequest<{
    spaceId: string
    spaceName: string
    nodeCount: number
    shareCount: number
    privateCount: number
    message: string
  }>(`/projects/${projectId}/knowledge/spaces/${spaceId}/delete-preview`, { cache: 'no-store' })
}

export function getKnowledgeTreeChildren(
  projectId: string,
  params: { spaceId?: string | null; parentId?: string | null } = {},
) {
  const q = new URLSearchParams()
  if (params.spaceId) q.set('spaceId', params.spaceId)
  if (params.parentId) q.set('parentId', params.parentId)
  const suffix = q.toString() ? `?${q}` : ''
  return apiRequest<KnowledgeNode[]>(`/projects/${projectId}/knowledge/tree/children${suffix}`, { cache: 'no-store' })
}

export function backfillKnowledgePinyin(projectId: string) {
  return apiRequest<{ updated: number }>(`/projects/${projectId}/knowledge/pinyin/backfill`, { method: 'POST' })
}

export function repairDanglingRefs(projectId: string, spaceId?: string | null) {
  const q = spaceId ? `?spaceId=${encodeURIComponent(spaceId)}` : ''
  return apiRequest<{ repaired: number }>(`/projects/${projectId}/knowledge/dangling-refs/repair${q}`, { method: 'POST' })
}


export async function packKnowledgeAttachments(
  projectId: string,
  params: { spaceId?: string | null; tag?: string } = {},
) {
  const q = new URLSearchParams()
  if (params.spaceId) q.set('spaceId', params.spaceId)
  if (params.tag) q.set('tag', params.tag)
  const suffix = q.toString() ? `?${q}` : ''
  const res = await apiRequest<Blob>(`/projects/${projectId}/knowledge/attachments/pack${suffix}`, {
    responseType: 'blob',
  })
  const url = URL.createObjectURL(res)
  const link = document.createElement('a')
  link.href = url
  link.download = 'attachments.zip'
  link.click()
  URL.revokeObjectURL(url)
}

export function previewKnowledgeOrphans(projectId: string) {
  return apiRequest<{ found: number; deleted: number; message: string }>(
    `/projects/${projectId}/knowledge/orphans/preview`,
    { cache: 'no-store' },
  )
}

export function purgeKnowledgeOrphans(projectId: string) {
  return apiRequest<{ found: number; deleted: number; message: string }>(
    `/projects/${projectId}/knowledge/orphans/purge`,
    { method: 'POST' },
  )
}

export function listExpiredKnowledgeShares(projectId: string) {
  return apiRequest<{ id: string; documentId: string; role: string; expiresAt: string }[]>(
    `/projects/${projectId}/knowledge/shares/expired`,
    { cache: 'no-store' },
  )
}

export function purgeExpiredKnowledgeShares(projectId: string) {
  return apiRequest<{ revoked: number }>(`/projects/${projectId}/knowledge/shares/expired/purge`, {
    method: 'POST',
  })
}

export function getAttachmentNodeData(projectId: string, nodeId: string) {
  return apiRequest<{ kind: string; data: unknown }>(
    `/projects/${projectId}/knowledge/nodes/${nodeId}/attachment-data`,
    { cache: 'no-store' },
  )
}


export function restoreAttachmentVersion(projectId: string, nodeId: string, index: number) {
  return apiRequest(`/projects/${projectId}/knowledge/nodes/${nodeId}/restore-attachment`, {
    method: 'POST',
    body: JSON.stringify({ index }),
  })
}

export function previewMediaOrphans(projectId: string) {
  return apiRequest<{ found: number; deleted: number; message: string; items?: { assetId: string; name: string; path: string; size: number }[] }>(
    `/projects/${projectId}/knowledge/media-orphans/preview`,
    { cache: 'no-store' },
  )
}

export function purgeMediaOrphans(projectId: string) {
  return apiRequest<{ found: number; deleted: number; message: string }>(
    `/projects/${projectId}/knowledge/media-orphans/purge`,
    { method: 'POST' },
  )
}

export function listAttachmentDownloads(projectId: string) {
  return apiRequest<{ id: string; nodeId: string; actorId: string; payload: string; createdAt: string }[]>(
    `/projects/${projectId}/knowledge/attachment-downloads`,
    { cache: 'no-store' },
  )
}

export function recordAttachmentDownload(projectId: string, body: { nodeId?: string; detail?: string } = {}) {
  return apiRequest<{ ok: boolean }>(`/projects/${projectId}/knowledge/attachment-downloads`, {
    method: 'POST',
    body: JSON.stringify(body),
  })
}


export function listPermissionEvents(projectId: string) {
  return apiRequest<{ id: string; nodeId: string; actorId: string; payload: string; createdAt: string }[]>(
    `/projects/${projectId}/knowledge/permission-events`,
    { cache: 'no-store' },
  )
}

export function getMyKnowledgeRole(projectId: string) {
  return apiRequest<{ role: string }>(`/projects/${projectId}/knowledge/my-role`, { cache: 'no-store' })
}

export function listDocWatches(projectId: string) {
  return apiRequest<{ id: string; docId: string; projectId: string }[]>(
    `/projects/${projectId}/knowledge/watches`,
    { cache: 'no-store' },
  )
}

export function watchDocument(projectId: string, docId: string) {
  return apiRequest<{ watching: boolean }>(`/projects/${projectId}/knowledge/docs/${docId}/watch`, { method: 'POST' })
}

export function unwatchDocument(projectId: string, docId: string) {
  return apiRequest<{ watching: boolean }>(`/projects/${projectId}/knowledge/docs/${docId}/watch`, { method: 'DELETE' })
}


export type KnowledgeAccessRequest = {
  id: string
  projectId: string
  docId: string
  requesterId: string
  status: string
  createdAt: string
  updatedAt: string
  /** 正文去掉 HTML 标签后的字符数：目录按字数排序用（服务端拼上）。 */
  wordCount?: number
}

export function listAccessRequests(projectId: string, status = 'pending') {
  const q = status ? `?status=${encodeURIComponent(status)}` : ''
  return apiRequest<KnowledgeAccessRequest[]>(`/projects/${projectId}/knowledge/access-requests${q}`)
}

export function requestDocumentAccess(projectId: string, docId: string) {
  return apiRequest<KnowledgeAccessRequest>(`/projects/${projectId}/knowledge/access-requests`, {
    method: 'POST',
    body: { docId },
  })
}

export function decideAccessRequest(projectId: string, requestId: string, approve: boolean) {
  return apiRequest<KnowledgeAccessRequest>(
    `/projects/${projectId}/knowledge/access-requests/${requestId}/decision`,
    { method: 'POST', body: { approve } },
  )
}

export type SpaceQuota = {
  spaceId: string
  maxDocs: number
  docCount: number
  maxAttachmentBytes: number
  attachmentBytes: number
  docsExceeded: boolean
  bytesExceeded: boolean
}

export function getSpaceQuota(projectId: string, spaceId: string) {
  return apiRequest<SpaceQuota>(`/projects/${projectId}/knowledge/spaces/${spaceId}/quota`)
}


export type ReadingReportRow = {
  docId: string
  title: string
  readers: number
  laterCount: number
}

export function getReadingReport(projectId: string, spaceId?: string | null) {
  const q = spaceId ? `?spaceId=${encodeURIComponent(spaceId)}` : ''
  return apiRequest<ReadingReportRow[]>(`/projects/${projectId}/knowledge/reading-report${q}`)
}


export type PermMatrixRow = { role: string; action: string; allowed: boolean; scope: string; note: string }
export type PermSelfCheckRow = { action: string; expect: boolean; actual: boolean; ok: boolean; detail: string }

export function getPermissionMatrix(projectId: string) {
  return apiRequest<{ matrix: PermMatrixRow[] }>(`/projects/${projectId}/knowledge/permission-matrix`, { cache: 'no-store' })
}

export function selfCheckPermissionMatrix(projectId: string) {
  return apiRequest<{ role: string; checks: PermSelfCheckRow[] }>(
    `/projects/${projectId}/knowledge/permission-matrix/self-check`,
    { cache: 'no-store' },
  )
}


/** 把知识库整库迁移到另一个项目。 */
export function moveKnowledgeSpaceProject(projectId: string, spaceId: string, toProjectId: string) {
  return apiRequest(`/projects/${projectId}/knowledge/spaces/${spaceId}/transfer`, {
    method: 'POST',
    body: { toProjectId },
  })
}

/** 把目录子树迁移到另一个项目（可换父级）。 */
export function moveKnowledgeSubtree(
  projectId: string,
  nodeId: string,
  toProjectId: string,
  parentId?: string | null,
) {
  return apiRequest(`/projects/${projectId}/knowledge/nodes/${nodeId}/transfer`, {
    method: 'POST',
    body: { toProjectId, parentId: parentId || null },
  })
}


export type MediaRefViewRow = {
  assetId: string
  originalName: string
  mimeType: string
  refCount: number
  sampleRefId?: string
  samplePath?: string
  docs?: { nodeId: string; docId?: string; title: string }[]
}

export function getMediaPolicy(projectId: string) {
  return apiRequest<{ projectId: string; allowedExts: string; virusScan?: boolean; clamAvailable?: boolean }>(`/projects/${projectId}/knowledge/media-policy`, { cache: 'no-store' })
}

export function putMediaPolicy(projectId: string, allowedExts: string, virusScan = true) {
  return apiRequest(`/projects/${projectId}/knowledge/media-policy`, {
    method: 'PUT',
    body: { allowedExts, virusScan },
  })
}

export function listMediaReferenceView(projectId: string) {
  return apiRequest<MediaRefViewRow[]>(`/projects/${projectId}/knowledge/media-refs`, { cache: 'no-store' })
}

export function searchAttachments(projectId: string, q: string, limit?: number) {
  const query = new URLSearchParams()
  query.set('q', q)
  if (limit && limit > 0) query.set('limit', String(limit))
  return apiRequest<{ assetId: string; originalName: string; mimeType: string; nodeId?: string; score: number }[]>(
    `/projects/${projectId}/knowledge/attachments/search?${query.toString()}`,
    { cache: 'no-store' },
  )
}

export type UnifiedApprovalItem = { kind: string; id: string; title: string; status: string; createdAt?: string; refId?: string }

export function actDocReview(projectId: string, docId: string, action: string) {
  return apiRequest(`/projects/${projectId}/knowledge/docs/${docId}/review`, {
    method: 'POST',
    body: { action },
  })
}

export function decideDocSuggestions(
  projectId: string,
  docId: string,
  mode: 'accept' | 'reject',
  suggestionId?: string,
) {
  // suggestionId 可以是单条修订的 id，也可以是批处理分组 id（changeGroupId）。
  return apiRequest<{ html: string; decided: number; remaining: number; mode: string; suggestionId?: string }>(
    `/projects/${projectId}/knowledge/docs/${docId}/suggestions/decide`,
    { method: 'POST', body: { mode, ...(suggestionId ? { suggestionId } : {}) } },
  )
}

export function listUnifiedApprovals(projectId: string) {
  return apiRequest<UnifiedApprovalItem[]>(`/projects/${projectId}/knowledge/approvals`, { cache: 'no-store' })
}

export function listClassGrants(projectId: string) {
  return apiRequest<{ classification: string; minRole: string }[]>(`/projects/${projectId}/knowledge/class-grants`, { cache: 'no-store' })
}

export function putClassGrant(projectId: string, classification: string, minRole: string) {
  return apiRequest(`/projects/${projectId}/knowledge/class-grants`, {
    method: 'PUT',
    body: { classification, minRole },
  })
}

export function backupSpaceNow(projectId: string, spaceId: string) {
  return apiRequest<{ path: string; bytes: number; createdAt: string }>(
    `/projects/${projectId}/knowledge/spaces/${spaceId}/backup`,
    { method: 'POST', body: {} },
  )
}

export function listSpaceBackups(projectId: string, spaceId: string) {
  return apiRequest<{ path: string; bytes: number; createdAt: string }[]>(
    `/projects/${projectId}/knowledge/spaces/${spaceId}/backups`,
    { cache: 'no-store' },
  )
}


export function getBackupSchedule(projectId: string, spaceId: string) {
  return apiRequest<{ enabled: boolean; intervalHours: number; lastRunAt?: string }>(
    `/projects/${projectId}/knowledge/spaces/${spaceId}/backup-schedule`,
    { cache: 'no-store' },
  )
}

export function putBackupSchedule(projectId: string, spaceId: string, enabled: boolean, intervalHours: number) {
  return apiRequest(`/projects/${projectId}/knowledge/spaces/${spaceId}/backup-schedule`, {
    method: 'PUT',
    body: { enabled, intervalHours },
  })
}

export type KnowledgeTreePrefs = {
  id?: string
  collapsedJson: string
  /** 目录排序偏好：tree | updated | title | created | words。 */
  sortMode?: string
  /** 文件夹是否排在文档前面（混排开关）。 */
  mixedOrder?: boolean
  updatedAt?: string
  /** 库中已有记录；true 时即使 collapsedJson 为 [] 也表示远端全展开。 */
  exists: boolean
}

export function getTreePrefs(projectId: string, spaceId: string) {
  return apiRequest<KnowledgeTreePrefs>(
    `/projects/${projectId}/knowledge/spaces/${spaceId}/tree-prefs`,
    { cache: 'no-store' },
  )
}

/**
 * 保存目录树偏好。collapsedJson 必传；sortMode / mixedOrder 可选，
 * 不传时服务端保持原值（避免「只改折叠却把排序偏好抹了」）。
 */
export function putTreePrefs(
  projectId: string,
  spaceId: string,
  collapsedJson: string,
  extra?: { sortMode?: string; mixedOrder?: boolean },
) {
  return apiRequest<KnowledgeTreePrefs>(`/projects/${projectId}/knowledge/spaces/${spaceId}/tree-prefs`, {
    method: 'PUT',
    body: { collapsedJson, ...(extra ?? {}) },
  })
}


export type KbImportJob = {
  id: string
  kind: string
  status: string
  total: number
  done: number
  failed: number
  reportJson?: string
  createdAt: string
}

export function listKbImportJobs(projectId: string) {
  return apiRequest<KbImportJob[]>(`/projects/${projectId}/knowledge/import-jobs`, { cache: 'no-store' })
}

export function createKbImportJob(projectId: string, kind: string, total: number, report: unknown) {
  return apiRequest<KbImportJob>(`/projects/${projectId}/knowledge/import-jobs`, {
    method: 'POST',
    body: { kind, total, report },
  })
}

export function resumeKbImportJob(projectId: string, jobId: string) {
  return apiRequest<KbImportJob>(`/projects/${projectId}/knowledge/import-jobs/${jobId}/resume`, { method: 'POST', body: {} })
}

export function cancelKbImportJob(projectId: string, jobId: string) {
  return apiRequest<KbImportJob>(`/projects/${projectId}/knowledge/import-jobs/${jobId}/cancel`, { method: 'POST', body: {} })
}

export function updateKbImportJob(
  projectId: string,
  jobId: string,
  body: { status?: string; done?: number; failed?: number; report?: unknown },
) {
  return apiRequest<KbImportJob>(`/projects/${projectId}/knowledge/import-jobs/${jobId}`, {
    method: 'PATCH',
    body,
  })
}
