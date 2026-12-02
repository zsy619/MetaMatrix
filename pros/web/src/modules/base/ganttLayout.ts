/** 甘特图的刻度、平移和拉伸。 */

export type GanttZoom = 'day' | 'week' | 'month'

export function ganttDayWidth(zoom: GanttZoom): number {
  if (zoom === 'week') return 16
  if (zoom === 'month') return 6
  return 36
}

export function addDays(iso: string, days: number): string {
  const base = iso.slice(0, 10)
  const [y, m, d] = base.split('-').map(Number)
  const date = new Date(Date.UTC(y, (m || 1) - 1, d || 1))
  date.setUTCDate(date.getUTCDate() + days)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`
}

/** 整条平移。结束日跟着开始日一起动，间隔不变。 */
export function shiftBar(start: string, end: string, deltaDays: number): { start: string; end: string } {
  return { start: addDays(start, deltaDays), end: addDays(end, deltaDays) }
}

/** 拉左缘改开始，拉右缘改结束。结束不能早于开始。 */
export function resizeBar(
  start: string,
  end: string,
  edge: 'start' | 'end',
  deltaDays: number,
): { start: string; end: string } {
  if (edge === 'start') {
    let next = addDays(start, deltaDays)
    if (next > end) next = end
    return { start: next, end }
  }
  let next = addDays(end, deltaDays)
  if (next < start) next = start
  return { start, end: next }
}

/** 点一次加上依赖，再点一次去掉。 */
export function toggleDependency(current: unknown, targetId: string): string[] {
  const list = Array.isArray(current) ? current.map(String) : current ? [String(current)] : []
  if (list.includes(targetId)) return list.filter((id) => id !== targetId)
  return [...list, targetId]
}

/** 前置任务结束后，再隔 lag 天才允许开始。lag 为负表示可以重叠。 */
export function startAfterLag(predecessorEnd: string, lagDays: number): string {
  return addDays(predecessorEnd, lagDays)
}

export type GanttTask = {
  id: string
  start: string
  end: string
  /** 前置任务 id。 */
  deps: string[]
  /** 前置任务 id → 提前量（天）。缺省 0。 */
  lag?: Record<string, number>
}

function taskSpan(task: GanttTask): number {
  const start = task.start.slice(0, 10)
  const end = (task.end || task.start).slice(0, 10)
  if (!start || end < start) return 1
  const [ys, ms, ds] = start.split('-').map(Number)
  const [ye, me, de] = end.split('-').map(Number)
  const a = Date.UTC(ys, (ms || 1) - 1, ds || 1)
  const b = Date.UTC(ye, (me || 1) - 1, de || 1)
  return Math.max(1, Math.round((b - a) / 86400000) + 1)
}

/**
 * 关键路径：依赖图上总工期最长的那条链。
 * 有环时跳过回边，避免算不完。
 */
export function criticalTaskIds(tasks: GanttTask[]): string[] {
  const byId = new Map(tasks.map((task) => [task.id, task]))
  const memo = new Map<string, { length: number; path: string[] }>()
  const visiting = new Set<string>()
  function walk(id: string): { length: number; path: string[] } {
    const cached = memo.get(id)
    if (cached) return cached
    const task = byId.get(id)
    if (!task || visiting.has(id)) return { length: 0, path: [] }
    visiting.add(id)
    let best = { length: taskSpan(task), path: [id] }
    for (const dep of task.deps) {
      if (!byId.has(dep) || dep === id) continue
      const prev = walk(dep)
      const lag = task.lag?.[dep] ?? 0
      const length = prev.length + Math.max(0, lag) + taskSpan(task)
      if (length > best.length) best = { length, path: [...prev.path, id] }
    }
    visiting.delete(id)
    memo.set(id, best)
    return best
  }
  let winner: string[] = []
  let longest = 0
  for (const task of tasks) {
    const got = walk(task.id)
    if (got.length > longest) {
      longest = got.length
      winner = got.path
    }
  }
  return winner
}

/** 计划开始和基线开始相差的天数。正数表示比基线晚。 */
export function baselineSlipDays(start: string, baseline: string): number {
  const left = start.slice(0, 10)
  const right = baseline.slice(0, 10)
  if (!left || !right) return 0
  const [ys, ms, ds] = left.split('-').map(Number)
  const [ye, me, de] = right.split('-').map(Number)
  const a = Date.UTC(ys, (ms || 1) - 1, ds || 1)
  const b = Date.UTC(ye, (me || 1) - 1, de || 1)
  return Math.round((a - b) / 86400000)
}
