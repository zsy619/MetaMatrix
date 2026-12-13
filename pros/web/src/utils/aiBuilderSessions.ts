/**
 * AI 构建模式的会话存档。
 *
 * 为什么要单独一个模块：
 *   AI 构建页的会话列表原本是写死的演示数据（合同审计系统 / 报销管理 / 客户跟进），
 *   刷新即丢、点了没反应。这里把「一次构建」的输入、规划结果与改动清单
 *   落到浏览器本地存储，会话列表就能真的回看与继续。
 *
 * 存储口径与项目其它偏好一致：按用户分桶（`metamatrix:ai-builder:sessions:<userKey>`），
 * 不同账号在同一台机器上互不串数据。
 */

/** 一次构建里的一张表（与画布上的表节点一一对应）。 */
export interface AiBuildSessionTable {
  name: string
  fields: string[]
  status: 'pending' | 'drawing' | 'done'
}

/** 一处改动：谁改的（我 / AI）、改的是哪张表的哪个字段。 */
export interface AiBuildSessionChange {
  id: number
  target: string
  field: string
  by: 'me' | 'AI'
}

/** 审批泳道上的一个节点。 */
export interface AiBuildSessionNode {
  id: string
  lane: number
  name: string
}

/** 两张表之间的一条关系连线。 */
export interface AiBuildSessionRelation {
  from: string
  to: string
}

export interface AiBuildSession {
  id: string
  /** 会话标题：取用户输入的前若干字。 */
  title: string
  /** 用户的原始需求。 */
  prompt: string
  /** 后端返回的规划（ai 模式或 local 降级）。 */
  plan: string
  tables: AiBuildSessionTable[]
  thought: string[]
  changes: AiBuildSessionChange[]
  nodes: AiBuildSessionNode[]
  /** 表间关系连线（旧存档可能没有，解析时回落空数组）。 */
  relations: AiBuildSessionRelation[]
  createdAt: number
  updatedAt: number
}

export const AI_BUILDER_SESSIONS_KEY = 'metamatrix:ai-builder:sessions'

/** 单账号最多保留多少条会话：超出的按更新时间倒序淘汰最旧的。 */
export const MAX_AI_BUILD_SESSIONS = 30

export function aiBuilderSessionsKey(userKey: string): string {
  return userKey ? `${AI_BUILDER_SESSIONS_KEY}:${userKey}` : AI_BUILDER_SESSIONS_KEY
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function num(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

/** 会话里的表：脏数据一律丢掉，解析不出来就当空表。 */
function parseTables(raw: unknown): AiBuildSessionTable[] {
  if (!Array.isArray(raw)) return []
  const out: AiBuildSessionTable[] = []
  for (const item of raw) {
    if (!isRecord(item)) continue
    const name = str(item.name).trim()
    if (!name) continue
    const fields = Array.isArray(item.fields)
      ? item.fields.map((f) => str(f).trim()).filter((f) => f !== '')
      : []
    const status = item.status
    out.push({
      name,
      fields,
      status: status === 'drawing' || status === 'done' ? status : 'pending',
    })
  }
  return out
}

function parseChanges(raw: unknown): AiBuildSessionChange[] {
  if (!Array.isArray(raw)) return []
  const out: AiBuildSessionChange[] = []
  for (const item of raw) {
    if (!isRecord(item)) continue
    const target = str(item.target).trim()
    const field = str(item.field).trim()
    if (!target || !field) continue
    out.push({
      id: num(item.id),
      target,
      field,
      by: item.by === 'AI' ? 'AI' : 'me',
    })
  }
  return out
}

function parseNodes(raw: unknown): AiBuildSessionNode[] {
  if (!Array.isArray(raw)) return []
  const out: AiBuildSessionNode[] = []
  for (const item of raw) {
    if (!isRecord(item)) continue
    const id = str(item.id).trim()
    const name = str(item.name).trim()
    if (!id || !name) continue
    out.push({ id, lane: num(item.lane), name })
  }
  return out
}

/** 表关系连线：from/to 必须都在，指向不存在的表也保留（等表回来还能画上）。 */
function parseRelations(raw: unknown): AiBuildSessionRelation[] {
  if (!Array.isArray(raw)) return []
  const out: AiBuildSessionRelation[] = []
  for (const item of raw) {
    if (!isRecord(item)) continue
    const from = str(item.from).trim()
    const to = str(item.to).trim()
    if (!from || !to) continue
    out.push({ from, to })
  }
  return out
}

/** 解析存档内容：非法 JSON 或结构不对一律回落到空列表，不让脏数据卡住页面。 */
export function parseAiBuildSessions(raw: string | null): AiBuildSession[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    const out: AiBuildSession[] = []
    for (const item of parsed) {
      if (!isRecord(item)) continue
      const id = str(item.id).trim()
      const prompt = str(item.prompt)
      if (!id || !prompt) continue
      out.push({
        id,
        title: str(item.title).trim() || prompt.slice(0, 20),
        prompt,
        plan: str(item.plan),
        tables: parseTables(item.tables),
        thought: Array.isArray(item.thought) ? item.thought.map((t) => str(t)).filter((t) => t !== '') : [],
        changes: parseChanges(item.changes),
        nodes: parseNodes(item.nodes),
        relations: parseRelations(item.relations),
        createdAt: num(item.createdAt),
        updatedAt: num(item.updatedAt),
      })
    }
    return out
  } catch {
    return []
  }
}

/** 按更新时间倒序（新的在前），超出上限的裁掉最旧的。 */
export function sortAndTrimSessions(sessions: AiBuildSession[]): AiBuildSession[] {
  const sorted = [...sessions].sort((a, b) => b.updatedAt - a.updatedAt)
  return sorted.slice(0, MAX_AI_BUILD_SESSIONS)
}

export function serializeAiBuildSessions(sessions: AiBuildSession[]): string {
  return JSON.stringify(sessions)
}

/** 新会话 id：时间戳 + 随机尾巴，够本地唯一就行。 */
export function newAiBuildSessionId(now: number = Date.now()): string {
  const rand = Math.random().toString(36).slice(2, 8)
  return `ab_${now.toString(36)}_${rand}`
}

/** 从需求文本生成会话标题（去掉换行，最多 24 字）。 */
export function deriveSessionTitle(prompt: string): string {
  const flat = prompt.replace(/\s+/g, ' ').trim()
  if (!flat) return '未命名会话'
  return flat.length > 24 ? `${flat.slice(0, 24)}…` : flat
}

/** 写入本地存储；隐私模式抛错时静默忽略（会话只在当前页面有效）。 */
export function saveAiBuildSessions(userKey: string, sessions: AiBuildSession[]): boolean {
  try {
    localStorage.setItem(
      aiBuilderSessionsKey(userKey),
      serializeAiBuildSessions(sortAndTrimSessions(sessions)),
    )
    return true
  } catch {
    return false
  }
}

export function loadAiBuildSessions(userKey: string): AiBuildSession[] {
  try {
    const raw = localStorage.getItem(aiBuilderSessionsKey(userKey))
    return sortAndTrimSessions(parseAiBuildSessions(raw))
  } catch {
    return []
  }
}

/** 覆盖某个会话（按 id 匹配）。找不到 id 时当作新增。 */
export function upsertAiBuildSession(
  sessions: AiBuildSession[],
  session: AiBuildSession,
): AiBuildSession[] {
  const idx = sessions.findIndex((s) => s.id === session.id)
  const next = idx >= 0 ? sessions.map((s, i) => (i === idx ? session : s)) : [session, ...sessions]
  return sortAndTrimSessions(next)
}

export function removeAiBuildSession(
  sessions: AiBuildSession[],
  id: string,
): AiBuildSession[] {
  return sessions.filter((s) => s.id !== id)
}
