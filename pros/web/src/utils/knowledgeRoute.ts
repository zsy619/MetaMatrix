/** 知识库页内部跳转时要留下来的查询参数。点目录不能把当前知识库清成「全部」。 */

import type { LocationQuery, LocationQueryValue } from 'vue-router'

export function keepKnowledgeSpace(
  query: LocationQuery,
  spaceId: string,
): Record<string, LocationQueryValue | LocationQueryValue[]> {
  const next: Record<string, LocationQueryValue | LocationQueryValue[]> = {}
  for (const [key, value] of Object.entries(query)) {
    if (value == null || value === '') continue
    next[key] = value
  }
  if (spaceId) next.space = spaceId
  return next
}

/** 知识库画布节点「独立窗口打开」时的路由参数（条 98）。 */
export type CanvasOpenNode = {
  documentId?: string | null
  documentTemplateId?: string | null
  documentCanvasType?: string | null
}

export function resolveCanvasTemplateParam(node: CanvasOpenNode): string {
  return String(node.documentTemplateId || node.documentCanvasType || '')
    .trim()
    .replace(/_/g, '-')
}

/** 返回可交给 router.push 的 location；模板或文档 id 缺失时返回 null。 */
export function buildCanvasOpenLocation(node: CanvasOpenNode): {
  name: 'canvas'
  params: { templateId: string }
  query: { documentId: string }
} | null {
  const templateId = resolveCanvasTemplateParam(node)
  const documentId = String(node.documentId || '').trim()
  if (!templateId || !documentId) return null
  return {
    name: 'canvas',
    params: { templateId },
    query: { documentId },
  }
}

/** 表格 / 导图 / 附件等非文档节点的深链查询（条 98）。刷新后靠 node + nt 还原右侧面板。 */
export type KnowledgeStructuredOpenNode = {
  id: string
  nodeType: string
}

export function buildKnowledgeNodeOpenQuery(
  query: LocationQuery,
  spaceId: string,
  node: KnowledgeStructuredOpenNode,
): Record<string, LocationQueryValue | LocationQueryValue[]> {
  const next = keepKnowledgeSpace(query, spaceId)
  const id = String(node.id || '').trim()
  const nt = String(node.nodeType || '').trim()
  if (id) next.node = id
  else delete next.node
  if (nt) next.nt = nt
  else delete next.nt
  // 打开结构化节点时清掉文档路由残留无关，query 层只留 node。
  delete next.documentId
  return next
}

/** 从路由 query 解析待打开的结构化节点；缺 id 返回 null。 */
export function parseKnowledgeNodeOpenQuery(query: LocationQuery): {
  nodeId: string
  nodeType: string
} | null {
  const rawId = query.node
  const firstId = Array.isArray(rawId) ? rawId[0] : rawId
  // 空数组时 firstId 是 undefined：先判空再转字符串，避免得到字面量 "undefined"。
  const id = firstId == null ? '' : String(firstId).trim()
  if (!id) return null
  const rawNt = query.nt
  const firstNt = Array.isArray(rawNt) ? rawNt[0] : rawNt
  const nodeType = firstNt == null ? '' : String(firstNt).trim()
  return { nodeId: id, nodeType }
}

/**
 * 分屏深链参数（清单 004）。
 *
 * 清单写的是「路由加 ?split=<nodeId>」，但分屏打开的是**文档**而不是目录节点
 * （树右键菜单里发的是 `documentId`），所以参数存文档 id。
 */
export const KB_SPLIT_QUERY_KEY = 'split'

/** 从路由 query 解析分屏文档 id；没有或非法时返回空串。 */
export function parseKbSplitQuery(query: LocationQuery): string {
  const raw = query[KB_SPLIT_QUERY_KEY]
  const first = Array.isArray(raw) ? raw[0] : raw
  // 注意：空数组时 first 是 undefined，必须先判空再转字符串，
  // 否则 String(undefined) 会得到字面量 "undefined"。
  if (first == null) return ''
  return String(first).trim()
}

/**
 * 在保留现有 query 的前提下写入 / 清除分屏参数。
 *
 * 清除时用 `delete` 而不是置空串：vue-router 会把空串参数也写进 URL，
 * 刷新后分屏就“看起来还开着”但其实没内容。
 */
export function withKbSplitQuery(
  query: LocationQuery,
  spaceId: string,
  splitDocumentId: string,
): Record<string, LocationQueryValue | LocationQueryValue[]> {
  const next = keepKnowledgeSpace(query, spaceId)
  if (splitDocumentId) next[KB_SPLIT_QUERY_KEY] = splitDocumentId
  else delete next[KB_SPLIT_QUERY_KEY]
  return next
}

export function clearKnowledgeNodeOpenQuery(
  query: LocationQuery,
  spaceId: string,
): Record<string, LocationQueryValue | LocationQueryValue[]> {
  const next = keepKnowledgeSpace(query, spaceId)
  delete next.node
  delete next.nt
  return next
}

