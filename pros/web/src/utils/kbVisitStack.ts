// 条 003：知识库内的前进 / 后退导航栈。
//
// ── 为什么需要 ────────────────────────────────────────────────────
//
// 知识库切换文档用的是 `router.replace`（不是 push），因为它要换掉地址栏
// 里的 documentId 而不新增历史记录 —— 否则每点一篇文档就多一条浏览器历史，
// 按一次后退只回到上一篇，几十次后才退出知识库。
//
// 副作用：**浏览器后退直接离开知识库整体**。
// 用户打开 A → B → C，想回 B 只能重新在树里找。
//
// 这里维护一个独立的访问栈（内存 + sessionStorage），
// 用 Alt+←/→ 在知识库内部穿梭，不动浏览器历史。
//
// ── 设计要点 ──────────────────────────────────────────────────────
//
//  - 栈元素是**完整路径**（含 query），这样 space / node 等参数能一并恢复；
//  - push 时截断「前进」部分（符合前进后退的直觉语义）；
//  - 与当前栈顶相同的路径不重复压栈（重渲染 / 同一文档重复点）；
//  - sessionStorage 持久化：刷新页面后仍能后退（同一标签页内）；
//  - 只存路径，不存组件状态。

/** 导航栈：entries 是路径列表，cursor 指向当前所在项。 */
export type VisitStack = {
  entries: string[]
  cursor: number
}

/** 单页最多记多少步，避免长时间使用后无限增长。 */
export const MAX_VISIT_ENTRIES = 50

export function createVisitStack(): VisitStack {
  return { entries: [], cursor: -1 }
}

/** 当前项（没有则空串）。 */
export function currentVisit(stack: VisitStack): string {
  return stack.cursor >= 0 ? stack.entries[stack.cursor] ?? '' : ''
}

/**
 * 压入一次访问。
 *
 * - 与栈顶相同 → 原样返回（不产生重复项）；
 * - 若 cursor 不在末尾（用户后退过），截断其后的「前进」部分；
 * - 超出上限时从头部丢弃最旧的。
 */
export function pushVisit(stack: VisitStack, path: string): VisitStack {
  const value = String(path ?? '')
  if (!value) return stack
  if (currentVisit(stack) === value) return stack

  const kept = stack.entries.slice(0, stack.cursor + 1)
  kept.push(value)
  const trimmed =
    kept.length > MAX_VISIT_ENTRIES ? kept.slice(kept.length - MAX_VISIT_ENTRIES) : kept
  return { entries: trimmed, cursor: trimmed.length - 1 }
}

export function canGoBack(stack: VisitStack): boolean {
  return stack.cursor > 0
}

export function canGoForward(stack: VisitStack): boolean {
  return stack.cursor >= 0 && stack.cursor < stack.entries.length - 1
}

/**
 * 后退一步。
 *
 * 返回新栈与目标路径；已在最早一项时返回 null（调用方不要跳转）。
 */
export function goBack(stack: VisitStack): { stack: VisitStack; path: string } | null {
  if (!canGoBack(stack)) return null
  const cursor = stack.cursor - 1
  return { stack: { entries: stack.entries, cursor }, path: stack.entries[cursor]! }
}

/**
 * 前进一步。
 *
 * 已在最新一项时返回 null。
 */
export function goForward(stack: VisitStack): { stack: VisitStack; path: string } | null {
  if (!canGoForward(stack)) return null
  const cursor = stack.cursor + 1
  return { stack: { entries: stack.entries, cursor }, path: stack.entries[cursor]! }
}

/** 序列化（存 sessionStorage）。 */
export function serializeVisitStack(stack: VisitStack): string {
  return JSON.stringify({ entries: stack.entries, cursor: stack.cursor })
}

/**
 * 反序列化。
 *
 * 任何异常输入都退回空栈 —— 导航栈坏掉不该让整个知识库页面白屏。
 */
export function parseVisitStack(raw: string | null | undefined): VisitStack {
  if (!raw) return createVisitStack()
  try {
    const parsed = JSON.parse(raw) as { entries?: unknown; cursor?: unknown }
    const entries = Array.isArray(parsed.entries)
      ? parsed.entries.filter((item): item is string => typeof item === 'string' && !!item)
      : []
    if (!entries.length) return createVisitStack()
    const limit = Math.min(entries.length, MAX_VISIT_ENTRIES)
    const trimmed = entries.slice(entries.length - limit)
    const rawCursor = Number(parsed.cursor)
    const cursor = Number.isFinite(rawCursor)
      ? Math.max(0, Math.min(Math.trunc(rawCursor), trimmed.length - 1))
      : trimmed.length - 1
    return { entries: trimmed, cursor }
  } catch {
    return createVisitStack()
  }
}

/** sessionStorage 键名（按项目区分，避免跨项目串栈）。 */
export function visitStackKey(projectId: string): string {
  return `kb-visit-stack:${projectId || 'default'}`
}