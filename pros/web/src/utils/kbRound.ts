export type Crumb = { id: string; title: string }

/** 深层路径只留开头、省略号和最后几级，避免顶栏被撑出屏幕。 */
export function collapseCrumbs(items: Crumb[], max = 4): Crumb[] {
  if (items.length <= max) return items
  const tail = Math.max(1, max - 2)
  return [items[0]!, { id: 'ellipsis', title: '…' }, ...items.slice(items.length - tail)]
}

export function dropSearchHistory(history: string[], query: string): string[] {
  const q = query.trim()
  if (!q) return history
  return history.filter((item) => item !== q)
}

export function personFieldOptions(options: string[] | undefined, people: string[] | undefined): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const name of [...(people || []), ...(options || [])]) {
    const text = String(name || '').trim()
    if (!text || seen.has(text)) continue
    seen.add(text)
    out.push(text)
  }
  return out
}

export function omitKnownDocs<T extends { documentId?: string; nodeId?: string }>(
  items: T[],
  known: string[],
): T[] {
  const skip = new Set(known.map((id) => id.trim()).filter(Boolean))
  if (!skip.size) return items
  return items.filter((item) => {
    const doc = item.documentId || ''
    const node = item.nodeId || ''
    return !skip.has(doc) && !skip.has(node)
  })
}
