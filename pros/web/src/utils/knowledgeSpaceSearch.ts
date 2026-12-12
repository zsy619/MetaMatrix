/** 树内与高级检索默认条数（条 71）：两处必须一致。 */
export const DEFAULT_KNOWLEDGE_SPACE_SEARCH_LIMIT = 30

/** 附件检索默认条数（条 71）：与主检索对齐，handler 缺省同值。 */
export const DEFAULT_ATTACHMENT_SEARCH_LIMIT = 30

/**
 * 知识库空间检索参数归一化（条 71）。
 * KnowledgeTree 与 KbSearchPanel 共用，避免两处入口拼出不一致的查询。
 */
export type KnowledgeSpaceSearchInput = {
  q: string
  spaceId?: string | null
  nodeType?: string
  authorId?: string
  sort?: string
  limit?: number
  includeArchived?: boolean
}

export type KnowledgeSpaceSearchParams = {
  q: string
  spaceId?: string
  nodeType?: string
  authorId?: string
  sort?: string
  limit: number
  includeArchived: boolean
}

/** 把两处入口的筛选收成同一份请求体（空串字段省略）。 */
export function buildKnowledgeSpaceSearchParams(input: KnowledgeSpaceSearchInput): KnowledgeSpaceSearchParams {
  const q = (input.q || '').trim()
  const limit = !input.limit || input.limit <= 0 ? DEFAULT_KNOWLEDGE_SPACE_SEARCH_LIMIT : Math.min(input.limit, 200)
  const params: KnowledgeSpaceSearchParams = {
    q,
    limit,
    includeArchived: Boolean(input.includeArchived),
  }
  const spaceId = (input.spaceId || '').trim()
  if (spaceId) params.spaceId = spaceId
  const nodeType = (input.nodeType || '').trim()
  if (nodeType && nodeType !== 'all') params.nodeType = nodeType
  const authorId = (input.authorId || '').trim()
  if (authorId) params.authorId = authorId
  const sort = (input.sort || '').trim()
  if (sort && sort !== 'updated') params.sort = sort
  return params
}

/** 比较两份参数是否等价（用于一致性验收）。 */
export function sameKnowledgeSpaceSearchParams(
  a: KnowledgeSpaceSearchParams,
  b: KnowledgeSpaceSearchParams,
): boolean {
  return (
    a.q === b.q &&
    (a.spaceId || '') === (b.spaceId || '') &&
    (a.nodeType || '') === (b.nodeType || '') &&
    (a.authorId || '') === (b.authorId || '') &&
    (a.sort || '') === (b.sort || '') &&
    a.limit === b.limit &&
    a.includeArchived === b.includeArchived
  )
}


/** 附件检索命中（与 knowledgeApi.searchAttachments 对齐）。 */
export type AttachmentSearchHitLike = {
  assetId?: string
  originalName?: string
  mimeType?: string
  nodeId?: string
  score?: number
}

export type KnowledgeSearchHitLike = {
  nodeId: string
  documentId: string
  title: string
  summary: string
  snippet: string
  nodeType: string
  author: string
  authorId: string
  tags: string
  updatedAt: string
  words: number
  spaceId?: string
}

/** 把附件正文命中并进关键词结果（按 nodeId 去重）。树与面板共用（条 71/39）。 */
export function mergeAttachmentSearchHits<T extends KnowledgeSearchHitLike>(
  hits: T[],
  attHits: AttachmentSearchHitLike[] | null | undefined,
  spaceId?: string | null,
): T[] {
  if (!attHits?.length) return hits
  const merged = hits.slice()
  const seen = new Set(merged.map((h) => h.nodeId).filter(Boolean))
  for (const a of attHits) {
    const nid = a.nodeId || ''
    if (nid && seen.has(nid)) continue
    if (nid) seen.add(nid)
    const tip = `附件命中 · ${a.mimeType || ''}`.trim()
    merged.push({
      nodeId: nid,
      documentId: '',
      title: a.originalName || '附件',
      summary: tip,
      snippet: tip,
      nodeType: 'attachment',
      author: '',
      authorId: '',
      tags: '',
      updatedAt: '',
      words: 0,
      spaceId: spaceId || '',
    } as T)
  }
  return merged
}
