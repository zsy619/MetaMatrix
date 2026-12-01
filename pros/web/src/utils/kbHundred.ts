/** 知识库补齐：文件夹、权限、分享、检索、任务和备份。状态可整份保存。 */

export type KbRole = 'read' | 'comment' | 'edit'
export type KbStatus = 'draft' | 'review' | 'published'

export type KbDocRef = {
  id: string
  title: string
  templateId?: string | null
  notes?: string
  text?: string
  updatedAt?: string
  archived?: boolean
}

export type KbState = {
  folders: { id: string; name: string; parentId: string | null }[]
  placement: Record<string, string>
  tags: Record<string, string[]>
  pinned: string[]
  favorite: string[]
  templates: { id: string; name: string; body: string }[]
  covers: Record<string, { cover: string; summary: string }>
  roles: Record<string, Record<string, KbRole>>
  shares: {
    id: string
    docId: string
    token: string
    expires: string
    password: string
    noCopy: boolean
    watermark: string
  }[]
  status: Record<string, KbStatus>
  reviews: { docId: string; action: 'submit' | 'approve' | 'reject'; comment: string }[]
  watchers: Record<string, string[]>
  notifications: { id: string; text: string; read: boolean }[]
  comments: { id: string; docId: string; text: string; resolved: boolean }[]
  tasks: { id: string; docId: string; text: string; done: boolean; due: string }[]
  links: { from: string; to: string }[]
  savedSearches: { name: string; query: string; tag?: string; templateId?: string; from?: string; to?: string }[]
  trash: { docId: string; at: string }[]
  access: { docId: string; at: string; who: string }[]
  media: { id: string; name: string; docIds: string[]; ocr: string; bytes: number }[]
  quotaBytes: number
  backupIncludeArchived: boolean
  backupLimit: number
  backupEveryDays: number
  feishuQueue: { id: string; name: string; status: 'waiting' | 'retry' | 'done' }[]
  presence: { docId: string; user: string; offset: number }[]
  offlineQueue: { docId: string; html: string }[]
  sensitiveWords: string[]
  publish: Record<string, { scope: string; watermark: boolean; expires: string }>
  snippets: { title: string; body: string }[]
  formInbox: { docId: string; fields: Record<string, string> }[]
  speakerNotes: Record<string, string>
  viewPrefs: Record<string, { focus: boolean; paper: boolean; fullscreen: boolean }>
}

export function emptyKbState(): KbState {
  return {
    folders: [],
    placement: {},
    tags: {},
    pinned: [],
    favorite: [],
    templates: [],
    covers: {},
    roles: {},
    shares: [],
    status: {},
    reviews: [],
    watchers: {},
    notifications: [],
    comments: [],
    tasks: [],
    links: [],
    savedSearches: [],
    trash: [],
    access: [],
    media: [],
    quotaBytes: 1024 * 1024 * 1024,
    backupIncludeArchived: false,
    backupLimit: 200,
    backupEveryDays: 0,
    feishuQueue: [],
    presence: [],
    offlineQueue: [],
    sensitiveWords: [],
    publish: {},
    snippets: [],
    formInbox: [],
    speakerNotes: {},
    viewPrefs: {},
  }
}

const STORAGE_KEY = 'mm.kb.hundred.v1'

export function loadKbState(): KbState {
  if (typeof localStorage === 'undefined') return emptyKbState()
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return emptyKbState()
    return { ...emptyKbState(), ...JSON.parse(raw) }
  } catch {
    return emptyKbState()
  }
}

export function saveKbState(state: KbState) {
  if (typeof localStorage === 'undefined') return
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

export function chineseTokens(text: string): string[] {
  const tokens: string[] = []
  const latin = (text || '').toLowerCase().match(/[a-z0-9_]+/g) || []
  tokens.push(...latin)
  const runs = (text || '').match(/[\u4e00-\u9fff]+/g) || []
  for (const run of runs) {
    if (run.length === 1) tokens.push(run)
    for (let i = 0; i < run.length - 1; i += 1) tokens.push(run.slice(i, i + 2))
  }
  return tokens
}

export function createFolder(state: KbState, name: string, parentId: string | null = null): KbState {
  const next = clone(state)
  const id = `folder-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
  next.folders.push({ id, name: name.trim() || '未命名文件夹', parentId })
  return next
}

export function placeDoc(state: KbState, docId: string, folderId: string): KbState {
  const next = clone(state)
  if (!next.folders.some((folder) => folder.id === folderId)) return next
  next.placement[docId] = folderId
  return next
}

export function setTags(state: KbState, docId: string, tags: string[]): KbState {
  const next = clone(state)
  next.tags[docId] = [...new Set(tags.map((tag) => tag.trim()).filter(Boolean))]
  return next
}

export function toggleFlag(state: KbState, docId: string, key: 'pinned' | 'favorite'): KbState {
  const next = clone(state)
  const list = new Set(next[key])
  if (list.has(docId)) list.delete(docId)
  else list.add(docId)
  next[key] = [...list]
  return next
}

export function saveTemplate(state: KbState, name: string, body: string): KbState {
  const next = clone(state)
  next.templates.push({ id: `tpl-${next.templates.length + 1}`, name, body })
  return next
}

export function fillTemplate(body: string, fields: Record<string, string>): string {
  return body.replace(/\{\{\s*([\w\u4e00-\u9fff]+)\s*\}\}/g, (_, key) => fields[key] ?? '')
}

export function setCover(state: KbState, docId: string, cover: string, text: string): KbState {
  const next = clone(state)
  const summary = text.replace(/\s+/g, ' ').trim().slice(0, 80)
  next.covers[docId] = { cover, summary }
  return next
}

export function setRole(state: KbState, docId: string, userId: string, role: KbRole): KbState {
  const next = clone(state)
  next.roles[docId] = { ...(next.roles[docId] || {}), [userId]: role }
  return next
}

export function can(state: KbState, docId: string, userId: string, need: KbRole): boolean {
  const role = state.roles[docId]?.[userId]
  if (!role) return false
  const rank = { read: 1, comment: 2, edit: 3 }
  return rank[role] >= rank[need]
}

export function createShare(
  state: KbState,
  docId: string,
  opts: { expires: string; password?: string; noCopy?: boolean; watermark?: string },
): KbState {
  const next = clone(state)
  const token = `s-${docId.slice(0, 8)}-${next.shares.length + 1}`
  next.shares.push({
    id: `share-${next.shares.length + 1}`,
    docId,
    token,
    expires: opts.expires,
    password: opts.password || '',
    noCopy: !!opts.noCopy,
    watermark: opts.watermark || '',
  })
  return next
}

export function openShare(state: KbState, token: string, password: string, now: string): { ok: boolean; reason: string } {
  const share = state.shares.find((item) => item.token === token)
  if (!share) return { ok: false, reason: '链接不存在' }
  if (share.expires && share.expires < now) return { ok: false, reason: '链接已过期' }
  if (share.password && share.password !== password) return { ok: false, reason: '口令不对' }
  return { ok: true, reason: share.noCopy ? '只读且禁止复制' : '可以阅读' }
}

export function setStatus(state: KbState, docId: string, status: KbStatus): KbState {
  const next = clone(state)
  next.status[docId] = status
  return next
}

export function review(state: KbState, docId: string, action: 'submit' | 'approve' | 'reject', comment: string): KbState {
  const next = clone(state)
  next.reviews.push({ docId, action, comment })
  next.status[docId] = action === 'approve' ? 'published' : action === 'reject' ? 'draft' : 'review'
  return next
}

export function watchDoc(state: KbState, docId: string, userId: string): KbState {
  const next = clone(state)
  const list = new Set(next.watchers[docId] || [])
  list.add(userId)
  next.watchers[docId] = [...list]
  return next
}

export function notify(state: KbState, text: string): KbState {
  const next = clone(state)
  next.notifications.unshift({ id: `ntf-${next.notifications.length + 1}`, text, read: false })
  return next
}

export function syncTasks(state: KbState, docId: string, text: string): KbState {
  const next = clone(state)
  const found = [...text.matchAll(/[-*]\s+\[( |x|X)\]\s+(.+)/g)]
  const kept = next.tasks.filter((task) => task.docId !== docId)
  found.forEach((match, index) => {
    kept.push({
      id: `${docId}-task-${index + 1}`,
      docId,
      text: match[2].trim(),
      done: match[1].toLowerCase() === 'x',
      due: '',
    })
  })
  next.tasks = kept
  return next
}

export function setTaskDue(state: KbState, taskId: string, due: string): KbState {
  const next = clone(state)
  next.tasks = next.tasks.map((task) => (task.id === taskId ? { ...task, due } : task))
  return next
}

export function dueTasks(state: KbState, today: string) {
  return state.tasks.filter((task) => task.due && task.due <= today && !task.done)
}

export function addLink(state: KbState, from: string, to: string): KbState {
  const next = clone(state)
  if (!next.links.some((link) => link.from === from && link.to === to)) next.links.push({ from, to })
  return next
}

export function backlinks(state: KbState, docId: string): string[] {
  return state.links.filter((link) => link.to === docId).map((link) => link.from)
}

export function relationGraph(state: KbState) {
  const nodes = new Set<string>()
  state.links.forEach((link) => {
    nodes.add(link.from)
    nodes.add(link.to)
  })
  return { nodes: [...nodes], edges: state.links }
}

export type KbSearchQuery = {
  q?: string
  tag?: string
  templateId?: string
  from?: string
  to?: string
}

export function searchDocs(docs: KbDocRef[], state: KbState, query: KbSearchQuery) {
  const tokens = chineseTokens(query.q || '')
  return docs
    .map((doc) => {
      const hay = `${doc.title}\n${doc.notes || ''}\n${doc.text || ''}`
      const mediaHit = state.media.some(
        (item) => item.docIds.includes(doc.id) && chineseTokens(`${item.name}\n${item.ocr}`).some((token) => tokens.includes(token)),
      )
      const docTokens = new Set(chineseTokens(hay))
      const overlap = tokens.filter((token) => docTokens.has(token) || hay.includes(token)).length
      const tagOk = !query.tag || (state.tags[doc.id] || []).includes(query.tag)
      const tplOk = !query.templateId || doc.templateId === query.templateId
      const timeOk =
        (!query.from || (doc.updatedAt || '') >= query.from) && (!query.to || (doc.updatedAt || '') <= query.to)
      const offset = query.q ? hay.indexOf(query.q) : -1
      return { doc, score: overlap + (mediaHit ? 2 : 0), offset, tagOk, tplOk, timeOk }
    })
    .filter((row) => row.tagOk && row.tplOk && row.timeOk && (!tokens.length || row.score > 0))
    .sort((a, b) => b.score - a.score)
}

export function saveSearch(state: KbState, name: string, query: KbSearchQuery): KbState {
  const next = clone(state)
  next.savedSearches.push({ name, query: query.q || '', tag: query.tag, templateId: query.templateId, from: query.from, to: query.to })
  return next
}

export function trashDoc(state: KbState, docId: string, at: string): KbState {
  const next = clone(state)
  next.trash = next.trash.filter((item) => item.docId !== docId)
  next.trash.push({ docId, at })
  return next
}

export function purgeTrash(state: KbState, before: string): KbState {
  const next = clone(state)
  next.trash = next.trash.filter((item) => item.at >= before)
  return next
}

export function buildBackup(docs: KbDocRef[], state: KbState) {
  const rows = docs.filter((doc) => state.backupIncludeArchived || !doc.archived)
  return {
    count: Math.min(rows.length, state.backupLimit),
    truncated: rows.length > state.backupLimit,
    includeArchived: state.backupIncludeArchived,
    everyDays: state.backupEveryDays,
    ids: rows.slice(0, state.backupLimit).map((doc) => doc.id),
  }
}

export function mergeThreeWay(base: string, mine: string, theirs: string): { text: string; conflicts: number } {
  const a = base.split('\n')
  const b = mine.split('\n')
  const c = theirs.split('\n')
  const length = Math.max(a.length, b.length, c.length)
  const out: string[] = []
  let conflicts = 0
  for (let i = 0; i < length; i += 1) {
    const baseLine = a[i] ?? ''
    const mineLine = b[i] ?? ''
    const theirLine = c[i] ?? ''
    if (mineLine === theirLine) out.push(mineLine)
    else if (mineLine === baseLine) out.push(theirLine)
    else if (theirLine === baseLine) out.push(mineLine)
    else {
      conflicts += 1
      out.push(`<<<<<<< 我的`, mineLine, `=======`, theirLine, `>>>>>>> 云端`)
    }
  }
  return { text: out.join('\n'), conflicts }
}

export function acceptBlocks(blocks: { id: string; mine: string; theirs: string }[], take: Record<string, 'mine' | 'theirs'>) {
  return blocks.map((block) => ({ id: block.id, text: take[block.id] === 'theirs' ? block.theirs : block.mine }))
}

export function recordAccess(state: KbState, docId: string, who: string, at: string): KbState {
  const next = clone(state)
  next.access.unshift({ docId, who, at })
  return next
}

export function similarDocs(docs: KbDocRef[], min = 0.5) {
  const pairs: { a: string; b: string; score: number }[] = []
  for (let i = 0; i < docs.length; i += 1) {
    for (let j = i + 1; j < docs.length; j += 1) {
      const left = new Set(chineseTokens(`${docs[i].title}\n${docs[i].text || ''}`))
      const right = new Set(chineseTokens(`${docs[j].title}\n${docs[j].text || ''}`))
      const inter = [...left].filter((token) => right.has(token)).length
      const union = new Set([...left, ...right]).size || 1
      const score = inter / union
      if (score >= min) pairs.push({ a: docs[i].id, b: docs[j].id, score })
    }
  }
  return pairs
}

export function importBundle(docs: { title: string; text: string }[], prefix: string): KbDocRef[] {
  return docs.map((doc, index) => ({
    id: `${prefix}-${index + 1}`,
    title: doc.title,
    text: doc.text,
  }))
}

export function unusedMedia(state: KbState) {
  return state.media.filter((item) => item.docIds.length === 0)
}

export function mediaUsage(state: KbState) {
  const used = state.media.reduce((sum, item) => sum + item.bytes, 0)
  return { used, quota: state.quotaBytes, unused: unusedMedia(state).map((item) => item.id) }
}

export function enqueueFeishu(state: KbState, name: string): KbState {
  const next = clone(state)
  next.feishuQueue.push({ id: `fs-${next.feishuQueue.length + 1}`, name, status: 'waiting' })
  return next
}

export function retryFeishu(state: KbState, id: string): KbState {
  const next = clone(state)
  next.feishuQueue = next.feishuQueue.map((item) => (item.id === id ? { ...item, status: 'retry' } : item))
  return next
}
