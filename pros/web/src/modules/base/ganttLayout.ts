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
