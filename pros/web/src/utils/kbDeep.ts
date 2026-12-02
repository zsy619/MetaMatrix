/** 知识库深化：检索语法与高亮、文件夹批量操作、首页聚合、新手推荐、Markdown 文件夹导入规划。 */
import type { KbDocRef, KbState } from './kbHundred'

export type ParsedSearch = {
  text: string
  title: string[]
  tag: string[]
  from: string[]
}

const FIELD_ALIASES: Record<string, keyof Omit<ParsedSearch, 'text'>> = {
  title: 'title',
  标题: 'title',
  tag: 'tag',
  标签: 'tag',
  from: 'from',
  作者: 'from',
}

/** 与服务端 ParseSearchSyntax 保持一致：title:/tag:/from: 前缀，值可用双引号包住空格。 */
export function parseSearchQuery(raw: string): ParsedSearch {
  const out: ParsedSearch = { text: '', title: [], tag: [], from: [] }
  const rest: string[] = []
  const re = /(\S+?)[:：](?:"([^"]*)"|“([^”]*)”|(\S+))|(\S+)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(raw))) {
    const key = FIELD_ALIASES[(m[1] || '').toLowerCase()]
    const value = m[2] ?? m[3] ?? m[4]
    if (key && value) out[key].push(value)
    else rest.push(m[0])
  }
  out.text = rest.join(' ').trim()
  return out
}

export type HighlightPart = { text: string; hit: boolean }

/** 把文本按关键词切成命中/未命中片段，调用方用 <mark> 渲染，避免 v-html。 */
export function highlightParts(text: string, terms: string[], maxLength = 160): HighlightPart[] {
  const needles = [...new Set(terms.map((t) => t.trim()).filter(Boolean))].sort((a, b) => b.length - a.length)
  if (!needles.length) return [{ text: text.slice(0, maxLength), hit: false }]
  const lower = text.toLowerCase()
  const first = Math.min(
    ...needles.map((n) => lower.indexOf(n.toLowerCase())).filter((i) => i >= 0),
    Number.POSITIVE_INFINITY,
  )
  const start = Number.isFinite(first) ? Math.max(0, first - 20) : 0
  const slice = text.slice(start, start + maxLength)
  const sliceLower = slice.toLowerCase()
  const marks: [number, number][] = []
  for (const n of needles) {
    const needle = n.toLowerCase()
    let at = sliceLower.indexOf(needle)
    while (at >= 0) {
      marks.push([at, at + needle.length])
      at = sliceLower.indexOf(needle, at + needle.length)
    }
  }
  marks.sort((a, b) => a[0] - b[0] || b[1] - a[1])
  const merged: [number, number][] = []
  for (const mark of marks) {
    const last = merged[merged.length - 1]
    if (last && mark[0] <= last[1]) last[1] = Math.max(last[1], mark[1])
    else merged.push([...mark])
  }
  const parts: HighlightPart[] = []
  let cursor = 0
  for (const [a, b] of merged) {
    if (a > cursor) parts.push({ text: slice.slice(cursor, a), hit: false })
    parts.push({ text: slice.slice(a, b), hit: true })
    cursor = b
  }
  if (cursor < slice.length) parts.push({ text: slice.slice(cursor), hit: false })
  if (start > 0) parts.unshift({ text: '…', hit: false })
  return parts
}

export function pushSearchHistory(history: string[], query: string, max = 20): string[] {
  const q = query.trim()
  if (!q) return history
  return [q, ...history.filter((item) => item !== q)].slice(0, max)
}

export function suggestFromHistory(history: string[], prefix: string, limit = 6): string[] {
  const p = prefix.trim().toLowerCase()
  return history.filter((item) => item.toLowerCase().includes(p) && item.toLowerCase() !== p).slice(0, limit)
}

export function folderDescendants(state: KbState, folderId: string): Set<string> {
  const out = new Set<string>([folderId])
  let grew = true
  while (grew) {
    grew = false
    for (const f of state.folders) {
      if (f.parentId && out.has(f.parentId) && !out.has(f.id)) {
        out.add(f.id)
        grew = true
      }
    }
  }
  return out
}

export type MoveResult = { state: KbState; moved: number; error?: string }

/** 把一批文件夹移到新父级；不允许移入自己或自己的子孙。 */
export function moveFolders(state: KbState, ids: string[], parentId: string | null): MoveResult {
  if (parentId && !state.folders.some((f) => f.id === parentId)) return { state, moved: 0, error: '目标文件夹不存在' }
  const blocked = new Set<string>()
  for (const id of ids) folderDescendants(state, id).forEach((x) => blocked.add(x))
  if (parentId && blocked.has(parentId)) return { state, moved: 0, error: '不能把文件夹移入它自己或子文件夹' }
  const pick = new Set(ids)
  let moved = 0
  const folders = state.folders.map((f) => {
    if (!pick.has(f.id) || f.parentId === parentId) return f
    moved += 1
    return { ...f, parentId }
  })
  return { state: { ...state, folders }, moved }
}

/** 一批文档放入文件夹；folderId 为 null 表示移回根目录。 */
export function moveDocs(state: KbState, docIds: string[], folderId: string | null): MoveResult {
  if (folderId && !state.folders.some((f) => f.id === folderId)) return { state, moved: 0, error: '目标文件夹不存在' }
  const placement = { ...state.placement }
  let moved = 0
  for (const id of docIds) {
    if (folderId === null) {
      if (id in placement) {
        delete placement[id]
        moved += 1
      }
    } else if (placement[id] !== folderId) {
      placement[id] = folderId
      moved += 1
    }
  }
  return { state: { ...state, placement }, moved }
}

export type HomeDigest = {
  recent: KbDocRef[]
  favorites: KbDocRef[]
  openTasks: KbState['tasks']
  dueTasks: KbState['tasks']
  openComments: number
  inReview: KbDocRef[]
}

export function buildHomeDigest(docs: KbDocRef[], state: KbState, today: string, limit = 6): HomeDigest {
  const live = docs.filter((d) => !d.archived && !state.trash.some((t) => t.docId === d.id))
  const byId = new Map(live.map((d) => [d.id, d]))
  const recent = [...live].sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '')).slice(0, limit)
  const favorites = state.favorite.map((id) => byId.get(id)).filter((d): d is KbDocRef => !!d).slice(0, limit)
  const openTasks = state.tasks.filter((t) => !t.done && byId.has(t.docId))
  return {
    recent,
    favorites,
    openTasks,
    dueTasks: openTasks.filter((t) => t.due && t.due <= today),
    openComments: state.comments.filter((c) => !c.resolved && byId.has(c.docId)).length,
    inReview: live.filter((d) => state.status[d.id] === 'review'),
  }
}

export type Recommendation = { id: string; name: string; reason: string }

/** 新手模板推荐：先给用过的类型的相邻模板，再补常用，没有历史时给最前面的几个。 */
export function recommendTemplates(
  templates: { id: string; name: string }[],
  usedIds: string[],
  limit = 3,
): Recommendation[] {
  const used = new Map<string, number>()
  for (const id of usedIds) used.set(id, (used.get(id) || 0) + 1)
  const ranked = templates
    .map((t, index) => ({ t, score: used.get(t.id) || 0, index }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
  return ranked.slice(0, limit).map(({ t, score }) => ({
    id: t.id,
    name: t.name,
    reason: score > 0 ? `你用过 ${score} 次` : '新手常用',
  }))
}

export type ImportFile = { path: string; text: string }
export type ImportPlanNode = {
  path: string
  title: string
  folders: string[]
  body: string
  warnings: string[]
}
export type ImportPlan = { nodes: ImportPlanNode[]; folders: string[]; skipped: { path: string; reason: string }[] }

const NOTION_ID = /\s+[0-9a-f]{32}$/i

/** Notion 导出的名字末尾带 32 位 id，去掉后才是人看的标题。 */
export function cleanImportName(name: string): string {
  return name.replace(/\.(md|markdown|txt)$/i, '').replace(NOTION_ID, '').trim()
}

function stripFrontMatter(text: string): { body: string; meta: Record<string, string> } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text)
  if (!m) return { body: text, meta: {} }
  const meta: Record<string, string> = {}
  for (const line of m[1]!.split(/\r?\n/)) {
    const kv = /^([\w-]+)\s*:\s*(.*)$/.exec(line)
    if (kv) meta[kv[1]!.toLowerCase()] = kv[2]!.replace(/^["']|["']$/g, '')
  }
  return { body: text.slice(m[0].length), meta }
}

/** 把一批带路径的 Markdown 规划成「文件夹树 + 文档」，路径目录映射为知识库文件夹。 */
export function planMarkdownImport(files: ImportFile[], maxBytes = 2 * 1024 * 1024): ImportPlan {
  const nodes: ImportPlanNode[] = []
  const skipped: ImportPlan['skipped'] = []
  const folders = new Set<string>()
  const seen = new Map<string, number>()
  for (const file of files) {
    const path = file.path.replace(/\\/g, '/').replace(/^\.?\//, '')
    if (!/\.(md|markdown|txt)$/i.test(path)) {
      skipped.push({ path, reason: '不是 Markdown 文件' })
      continue
    }
    if (file.text.length > maxBytes) {
      skipped.push({ path, reason: '文件过大' })
      continue
    }
    const segments = path.split('/').filter(Boolean)
    const fileName = segments.pop() || ''
    const folderNames = segments.map(cleanImportName).filter(Boolean)
    const { body, meta } = stripFrontMatter(file.text)
    const h1 = /^#\s+(.+?)\s*#*\s*$/m.exec(body)
    const title = meta.title || h1?.[1] || cleanImportName(fileName) || '未命名'
    const warnings: string[] = []
    if (/!\[[^\]]*\]\((?!https?:|data:)[^)]+\)/.test(body)) warnings.push('含本地图片引用，需要一并上传图片')
    if (/\[\[[^\]]+\]\]/.test(body)) warnings.push('含 [[双链]]，将保留为文本')
    const key = `${folderNames.join('/')}/${title}`
    const n = (seen.get(key) || 0) + 1
    seen.set(key, n)
    for (let i = 1; i <= folderNames.length; i += 1) folders.add(folderNames.slice(0, i).join('/'))
    nodes.push({
      path,
      title: n > 1 ? `${title} (${n})` : title,
      folders: folderNames,
      body,
      warnings,
    })
  }
  return { nodes, folders: [...folders].sort(), skipped }
}

export type ImportProgress = { total: number; done: number; failed: { path: string; reason: string }[] }

export function importProgress(total: number): ImportProgress {
  return { total, done: 0, failed: [] }
}

export function advanceImport(p: ImportProgress, path: string, error?: string): ImportProgress {
  return error
    ? { ...p, failed: [...p.failed, { path, reason: error }] }
    : { ...p, done: p.done + 1 }
}

export type SearchHitGroup<T> = { spaceId: string; spaceName: string; hits: T[] }

/** 按知识库把检索结果分成组，同一库保持原来的先后。没归库的放在「未归类」。 */
export function groupSearchHits<T extends { spaceId?: string; spaceName?: string }>(hits: T[]): SearchHitGroup<T>[] {
  const order: string[] = []
  const groups = new Map<string, SearchHitGroup<T>>()
  for (const hit of hits) {
    const spaceId = hit.spaceId || ''
    const key = spaceId || 'none'
    let group = groups.get(key)
    if (!group) {
      group = { spaceId, spaceName: hit.spaceName || (spaceId ? '知识库' : '未归类'), hits: [] }
      groups.set(key, group)
      order.push(key)
    }
    group.hits.push(hit)
  }
  return order.map((key) => groups.get(key)!)
}
