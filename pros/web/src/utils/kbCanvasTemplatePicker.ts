/**
 * 条 95：画布模板选择器（分组 / 搜索 / 最近）可测内核。
 */
export type KbCanvasTemplateItem = {
  id: string
  name: string
  description?: string
}

export function filterCanvasTemplateItems<T extends KbCanvasTemplateItem>(
  items: T[],
  query: string,
): T[] {
  const q = query.trim().toLowerCase()
  if (!q) return items.slice()
  return items.filter(
    (it) =>
      it.name.toLowerCase().includes(q) ||
      (it.description || '').toLowerCase().includes(q) ||
      String(it.id).toLowerCase().includes(q),
  )
}

/** 最近使用：去重置顶，最多 keep 条。 */
export function pushCanvasTemplateRecent(
  recentIds: string[],
  templateId: string,
  keep = 8,
): string[] {
  const id = String(templateId || '').trim()
  if (!id) return recentIds.slice(0, keep)
  return [id, ...recentIds.filter((x) => x !== id)].slice(0, keep)
}

export function resolveCanvasTemplateRecentItems<T extends KbCanvasTemplateItem>(
  all: T[],
  recentIds: string[],
): T[] {
  const byId = new Map(all.map((it) => [it.id, it]))
  return recentIds.map((id) => byId.get(id)).filter(Boolean) as T[]
}
