/** 看板、画廊、日历的纯布局规则，方便单测。 */

export type BoardField = {
  id: string
  name?: string
  type: string
  isPrimary?: boolean
}

/** 一张卡片只进一列。多选取第一个标签，避免同一条记录拆进好几列。 */
export function kanbanColumnKey(value: unknown): string {
  if (Array.isArray(value)) {
    const first = value.map((item) => String(item).trim()).find(Boolean)
    return first || '未分类'
  }
  if (value === undefined || value === null || String(value).trim() === '') return '未分类'
  return String(value)
}

/** 拖到新列：单选直接改值；多选把所在列的那个标签换成目标列，其余标签保留。 */
export function kanbanDropValue(type: string, current: unknown, toKey: string): unknown {
  if (type !== 'multi_select') return toKey
  const fromKey = kanbanColumnKey(current)
  const list = Array.isArray(current) ? current.map((item) => String(item)) : []
  const rest = list.filter((item) => item !== fromKey && item !== toKey)
  return [toKey, ...rest]
}

/** 列上已有的卡片数达到上限，且这张卡还不在该列，就拒绝放入。 */
export function kanbanOverLimit(count: number, limit: number | null | undefined, alreadyIn: boolean): boolean {
  if (limit == null || !Number.isFinite(limit) || limit <= 0) return false
  if (alreadyIn) return false
  return count >= limit
}

/** 同一负责人在这一列的卡片数达到「每人上限」时拒绝放入。 */
export function kanbanAssigneeOverLimit(
  assigneeCounts: Record<string, number>,
  assignee: string,
  limit: number | null | undefined,
  alreadyIn: boolean,
): boolean {
  if (!assignee || limit == null || !Number.isFinite(limit) || limit <= 0) return false
  if (alreadyIn) return false
  return (assigneeCounts[assignee] ?? 0) >= limit
}

export type RepeatRule = 'none' | 'daily' | 'weekly' | 'monthly'

/** 把一条日程按重复规则展开到可见日期范围内（含开始当天）。 */
export function expandRecurrence(start: string, rule: string, rangeStart: string, rangeEnd: string): string[] {
  const first = start.slice(0, 10)
  const from = rangeStart.slice(0, 10)
  const to = rangeEnd.slice(0, 10)
  if (!first || !from || !to || to < from) return first ? [first] : []
  const kind = (rule || 'none') as RepeatRule
  if (kind !== 'daily' && kind !== 'weekly' && kind !== 'monthly') {
    return first >= from && first <= to ? [first] : []
  }
  const out: string[] = []
  let cursor = first
  for (let guard = 0; guard < 400 && cursor <= to; guard += 1) {
    if (cursor >= from) out.push(cursor)
    if (kind === 'daily') cursor = addDaysIso(cursor, 1)
    else if (kind === 'weekly') cursor = addDaysIso(cursor, 7)
    else cursor = addMonthsIso(cursor, 1)
  }
  return out
}

function addDaysIso(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  const date = new Date(Date.UTC(y, (m || 1) - 1, d || 1))
  date.setUTCDate(date.getUTCDate() + days)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`
}

function addMonthsIso(iso: string, months: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  const date = new Date(Date.UTC(y, (m || 1) - 1, d || 1))
  date.setUTCMonth(date.getUTCMonth() + months)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`
}

/** 画廊卡片字段：配置优先；否则展示最多 6 个可读字段。 */
export function galleryCardFields<T extends BoardField>(fields: T[], configured?: string[]): T[] {
  if (Array.isArray(configured) && configured.length) {
    return configured
      .map((id) => fields.find((field) => field.id === id))
      .filter((field): field is T => Boolean(field))
  }
  return fields
    .filter((field) => !field.isPrimary && field.type !== 'formula' && field.type !== 'lookup' && field.type !== 'rollup')
    .slice(0, 6)
}

export function attachmentCoverUrl(value: unknown): string {
  if (!Array.isArray(value)) return ''
  const urls: string[] = []
  for (const item of value) {
    if (typeof item === 'string' && item.trim()) {
      urls.push(item.trim())
      continue
    }
    if (item && typeof item === 'object') {
      const rec = item as { url?: string; mime?: string; name?: string }
      const url = String(rec.url || '').trim()
      if (!url) continue
      const hint = `${rec.mime || ''} ${rec.name || ''} ${url}`
      if (/image\/|png|jpe?g|gif|webp|svg/i.test(hint)) return url
      urls.push(url)
    }
  }
  return urls[0] || ''
}

export type CalendarMode = 'month' | 'week' | 'day' | 'agenda'

export type CalendarCell = { key: string; date: Date; inRange: boolean }

function dayKey(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/** 当前看法要画出的日期格。月历含前后月补齐；周是 7 天；日是 1 天；日程是往后 14 天。 */
export function calendarCells(anchor: Date, mode: CalendarMode): CalendarCell[] {
  if (mode === 'day') {
    const date = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate())
    return [{ key: dayKey(date), date, inRange: true }]
  }
  if (mode === 'week') {
    const start = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate())
    start.setDate(start.getDate() - start.getDay())
    return Array.from({ length: 7 }, (_, index) => {
      const date = new Date(start)
      date.setDate(start.getDate() + index)
      return { key: dayKey(date), date, inRange: true }
    })
  }
  if (mode === 'agenda') {
    const start = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate())
    return Array.from({ length: 14 }, (_, index) => {
      const date = new Date(start)
      date.setDate(start.getDate() + index)
      return { key: dayKey(date), date, inRange: true }
    })
  }
  const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1)
  const start = new Date(first)
  start.setDate(first.getDate() - first.getDay())
  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(start)
    date.setDate(start.getDate() + index)
    return {
      key: dayKey(date),
      date,
      inRange: date.getMonth() === anchor.getMonth(),
    }
  })
}

export function shiftCalendarAnchor(anchor: Date, mode: CalendarMode, delta: number): Date {
  const next = new Date(anchor)
  if (mode === 'month') next.setMonth(next.getMonth() + delta)
  else if (mode === 'week' || mode === 'agenda') next.setDate(next.getDate() + delta * 7)
  else next.setDate(next.getDate() + delta)
  return next
}
