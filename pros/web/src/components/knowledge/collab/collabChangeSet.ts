import { apiRequest } from '../../../api/http'

/**
 * 变更集视图（清单 69）。
 *
 * 目标：一页看清「谁 / 何时 / 改了哪些块」。
 *
 * 数据来源有两条：
 * 1. 文档审计事件 `GET /documents/:id/audit` → 表 `kb_doc_audit_events`
 *    （字段：documentId / userId / action / blockId / detail / createdAt）。
 *    这是**权威**来源：谁在什么时候动了哪个块，块 id 就是正文的 data-block-id。
 * 2. 版本快照兜底：审计没数据时，用相邻两版 HTML 的 data-block-id 集合差异
 *    估算「这一版动了哪些块」。精度不如审计，但零后端依赖。
 *
 * 说明：本模块只读，不写任何表；后端补接口的建议见同目录 README-collab-enhancements.md 的「后端契约建议」。
 */

export type DocAuditEvent = {
  id: string
  documentId: string
  userId: string
  /** 动作类型，如 update / create / delete / comment。 */
  action: string
  /** 关联的块 id（data-block-id）；拿不到时为空。 */
  blockId: string
  /** 补充说明（后端自由文本）。 */
  detail: string
  createdAt: string
}

/** 拉取文档审计事件。失败由调用方决定怎么提示。 */
export async function fetchDocAudit(
  documentId: string,
  limit = 200,
): Promise<DocAuditEvent[]> {
  const rows = await apiRequest<DocAuditEvent[]>(
    `/documents/${encodeURIComponent(documentId)}/audit?limit=${limit}`,
    { cache: 'no-store' },
  )
  return Array.isArray(rows) ? rows : []
}

export type ChangeSetEntry = {
  /** 稳定 id（同一批次的标识）。 */
  id: string
  /** 操作者 userId。 */
  actorId: string
  /** 操作者显示名（宿主提供映射时才有）。 */
  actorName?: string
  /** 本批第一条事件时间。 */
  at: string
  /** 本批最后一条事件时间。 */
  lastAt: string
  /** 涉及的动作类型。 */
  actions: string[]
  /** 涉及的块 id。 */
  blockIds: string[]
  /** 事件条数。 */
  count: number
}

export type ChangeSetActorGroup = {
  actorId: string
  actorName?: string
  /** 事件条数。 */
  count: number
  /** 涉及的不同块数量。 */
  blockCount: number
  /** 最后一次改动时间。 */
  lastAt: string
  /** 该操作者动过的块 id。 */
  blockIds: string[]
  /** 该操作者的批次。 */
  entries: ChangeSetEntry[]
}

export type ChangeSetSummary = {
  /** 批次总数。 */
  batches: number
  /** 事件总数。 */
  events: number
  /** 参与人数。 */
  actors: number
  /** 涉及的不同块数量。 */
  blocks: number
  firstAt: string
  lastAt: string
}

/** 审计事件里可能出现的块 id（detail 里是逗号分隔的 uuid 列表）。 */
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi

/**
 * 从一条审计事件里取出全部块 id。
 *
 * 后端当前把首个块写进 `blockId`，把完整块列表塞在 `detail` 里（逗号分隔的 uuid），
 * 所以这里两个字段都扫一遍，避免变更集只显示「第一个块」。
 */
export function blockIdsFromEvent(event: DocAuditEvent): string[] {
  const out: string[] = []
  if (event.blockId) out.push(event.blockId)
  const detail = event.detail || ''
  if (detail) {
    const matched = detail.match(UUID_RE) ?? []
    for (const id of matched) {
      if (!out.includes(id)) out.push(id)
    }
  }
  return out
}

/** 同一操作者在该时间窗内的连续事件算一批。 */
export const CHANGE_SET_WINDOW_MS = 5 * 60 * 1000

/** 动作类型的中文名。 */
export function changeActionLabel(action: string): string {
  const map: Record<string, string> = {
    create: '新建',
    update: '修改',
    edit: '修改',
    save: '保存',
    delete: '删除',
    remove: '删除',
    rename: '重命名',
    move: '移动',
    comment: '评论',
    comment_reply: '回复评论',
    permission: '改权限',
    version: '保存版本',
    restore: '恢复版本',
    collab: '协同编辑',
  }
  return map[action] || action || '操作'
}

/**
 * 把审计事件聚合成变更集批次：同一操作者、时间相近的连续事件合并成一条。
 */
export function buildChangeSet(
  events: DocAuditEvent[],
  opts?: {
    actorNames?: Record<string, string>
    windowMs?: number
  },
): ChangeSetEntry[] {
  const windowMs = opts?.windowMs ?? CHANGE_SET_WINDOW_MS
  const rows = [...events]
    .filter((e) => e && typeof e.createdAt === 'string')
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())

  const entries: ChangeSetEntry[] = []
  for (const row of rows) {
    const time = new Date(row.createdAt).getTime()
    const last = entries[entries.length - 1]
    const sameActor = last && last.actorId === row.userId
    const withinWindow = last && Math.abs(time - new Date(last.lastAt).getTime()) <= windowMs
    if (last && sameActor && withinWindow) {
      last.count += 1
      last.lastAt = row.createdAt
      if (row.action && !last.actions.includes(row.action)) last.actions.push(row.action)
      for (const id of blockIdsFromEvent(row)) {
        if (!last.blockIds.includes(id)) last.blockIds.push(id)
      }
      continue
    }
    const entry: ChangeSetEntry = {
      id: row.id || `${row.userId}-${row.createdAt}`,
      actorId: row.userId,
      at: row.createdAt,
      lastAt: row.createdAt,
      actions: row.action ? [row.action] : [],
      blockIds: blockIdsFromEvent(row),
      count: 1,
    }
    const name = opts?.actorNames?.[row.userId]
    if (name) entry.actorName = name
    entries.push(entry)
  }
  // 新的在前，方便看「最近谁动了什么」。
  return entries.reverse()
}

/** 按操作者分组。 */
export function groupChangeSetByActor(entries: ChangeSetEntry[]): ChangeSetActorGroup[] {
  const groups = new Map<string, ChangeSetActorGroup>()
  for (const entry of entries) {
    let group = groups.get(entry.actorId)
    if (!group) {
      group = {
        actorId: entry.actorId,
        count: 0,
        blockCount: 0,
        lastAt: entry.at,
        blockIds: [],
        entries: [],
      }
      if (entry.actorName) group.actorName = entry.actorName
      groups.set(entry.actorId, group)
    }
    group.count += entry.count
    group.entries.push(entry)
    const time = new Date(entry.lastAt).getTime()
    if (time > new Date(group.lastAt).getTime()) group.lastAt = entry.lastAt
    for (const id of entry.blockIds) {
      if (!group.blockIds.includes(id)) group.blockIds.push(id)
    }
  }
  for (const group of groups.values()) {
    group.blockCount = group.blockIds.length
  }
  return [...groups.values()].sort(
    (a, b) => new Date(b.lastAt).getTime() - new Date(a.lastAt).getTime(),
  )
}

/** 变更集总览。 */
export function summarizeChangeSet(entries: ChangeSetEntry[]): ChangeSetSummary {
  const actors = new Set<string>()
  const blocks = new Set<string>()
  let events = 0
  let firstAt = ''
  let lastAt = ''
  for (const entry of entries) {
    actors.add(entry.actorId)
    for (const id of entry.blockIds) blocks.add(id)
    events += entry.count
    if (!firstAt || new Date(entry.at).getTime() < new Date(firstAt).getTime()) firstAt = entry.at
    if (!lastAt || new Date(entry.lastAt).getTime() > new Date(lastAt).getTime()) lastAt = entry.lastAt
  }
  return {
    batches: entries.length,
    events,
    actors: actors.size,
    blocks: blocks.size,
    firstAt,
    lastAt,
  }
}

/* ------------------------------------------------------------------ *
 * 版本快照兜底
 * ------------------------------------------------------------------ */

export type VersionLike = {
  id: string
  html: string
  authorUserId: string
  saveVersion: number
  label?: string
  createdAt: string
}

/** 从 HTML 里取出全部 data-block-id。 */
export function extractBlockIds(html: string): string[] {
  if (!html || typeof html !== 'string') return []
  const out: string[] = []
  const re = /data-block-id\s*=\s*"([^"]+)"/g
  let m = re.exec(html)
  while (m) {
    const id = (m[1] || '').trim()
    if (id && !out.includes(id)) out.push(id)
    m = re.exec(html)
  }
  return out
}

/**
 * 用相邻版本的块 id 集合差异估算变更集（审计不可用时的兜底）。
 * 只报告「块集合变了」的版本；纯文字修改不体现块级差异。
 */
export function changeSetFromVersions(versions: VersionLike[]): ChangeSetEntry[] {
  const sorted = [...versions].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
  )
  const entries: ChangeSetEntry[] = []
  // 第一版只作为基线，不算「改动」；从第二版开始比较相邻两版的块集合。
  let previous: string[] = sorted.length ? extractBlockIds(sorted[0].html || '') : []
  for (const v of sorted.slice(1)) {
    const current = extractBlockIds(v.html || '')
    const changed = current.filter((id) => !previous.includes(id))
    const removed = previous.filter((id) => !current.includes(id))
    const blockIds = [...changed, ...removed]
    if (blockIds.length) {
      const entry: ChangeSetEntry = {
        id: v.id,
        actorId: v.authorUserId,
        at: v.createdAt,
        lastAt: v.createdAt,
        actions: ['version'],
        blockIds,
        count: 1,
      }
      entries.push(entry)
    }
    previous = current
  }
  return entries.reverse()
}

/** 块 id 太长时只显示头尾，便于在窄侧栏里展示。 */
export function shortBlockId(blockId: string, head = 6): string {
  const id = (blockId || '').trim()
  if (!id) return ''
  if (id.length <= head * 2 + 1) return id
  return `${id.slice(0, head)}…${id.slice(-4)}`
}

