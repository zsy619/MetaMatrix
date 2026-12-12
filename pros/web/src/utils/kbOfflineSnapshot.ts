/**
 * 条 100：整库离线只读快照（IndexedDB）。
 * 基于已有 rteDraftStore 的 IDB 能力扩展；**无同步、无冲突合并**，只能算部分实现。
 */
/** 条 100：附件节点离线缓存（元数据必有；字节能取到才带 blob）。 */
export type KbOfflineAttachment = {
  path: string
  name: string
  mime?: string
  size?: number
  /** 已缓存的原文件；取不到字节时为 undefined。 */
  blob?: Blob
  /** 文本类附件额外缓存正文，便于离线直接阅读。 */
  text?: string
}

export type KbOfflineNode = {
  id: string
  title: string
  nodeType: string
  parentId?: string | null
  html?: string
  attachments?: KbOfflineAttachment[]
}

export type KbOfflineSnapshot = {
  spaceId: string
  spaceName: string
  savedAt: number
  nodes: KbOfflineNode[]
}

const DB_NAME = 'mm-kb-offline'
const STORE = 'snapshots'

function idbRequest<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function openDb(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = factory.open(DB_NAME, 1)
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE)
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export async function saveKbOfflineSnapshot(
  snap: KbOfflineSnapshot,
  factory: IDBFactory = indexedDB,
): Promise<void> {
  const db = await openDb(factory)
  const tx = db.transaction(STORE, 'readwrite')
  await idbRequest(tx.objectStore(STORE).put(snap, snap.spaceId))
}

export async function loadKbOfflineSnapshot(
  spaceId: string,
  factory: IDBFactory = indexedDB,
): Promise<KbOfflineSnapshot | undefined> {
  const db = await openDb(factory)
  const tx = db.transaction(STORE, 'readonly')
  return (await idbRequest(tx.objectStore(STORE).get(spaceId))) as KbOfflineSnapshot | undefined
}

export async function deleteKbOfflineSnapshot(
  spaceId: string,
  factory: IDBFactory = indexedDB,
): Promise<void> {
  const db = await openDb(factory)
  const tx = db.transaction(STORE, 'readwrite')
  await idbRequest(tx.objectStore(STORE).delete(spaceId))
}

/** 条 100：离线正文保留富文本 + 多维表 + 画布 + 思维导图纯文本 + 附件；单篇与总量设上限，避免撑爆本机配额。 */
/** 走 document HTML 拉取的类型。sheet / canvas / mindmap / attachment 另走专用 fill。 */
export const KB_OFFLINE_HTML_NODE_TYPES = new Set(['doc', 'note'])
export const KB_OFFLINE_BODY_NODE_TYPES = new Set(['doc', 'note', 'sheet', 'canvas', 'mindmap', 'attachment'])
export const KB_OFFLINE_MAX_BODY_CHARS = 512 * 1024
export const KB_OFFLINE_MAX_TOTAL_CHARS = 16 * 1024 * 1024
/** 单个附件最大缓存 8MB；整库附件总量 32MB。超限只留元数据。 */
export const KB_OFFLINE_MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024
export const KB_OFFLINE_MAX_ATTACHMENTS_TOTAL_BYTES = 32 * 1024 * 1024

export type KbOfflineBodySource = {
  id: string
  nodeType: string
  documentId?: string | null
}

/**
 * 为目录节点补离线正文。fetchHtml 失败（无权限/网络）时该节点只留目录，不抛错。
 * 返回带正文节点数。
 */
export async function fillKbOfflineBodies<T extends KbOfflineNode>(
  nodes: T[],
  sources: KbOfflineBodySource[],
  fetchHtml: (documentId: string) => Promise<string | undefined>,
): Promise<number> {
  const byId = new Map(sources.map((s) => [s.id, s]))
  let total = 0
  let filled = 0
  for (const node of nodes) {
    const src = byId.get(node.id)
    if (!src || !src.documentId || !KB_OFFLINE_HTML_NODE_TYPES.has(src.nodeType)) continue
    if (total >= KB_OFFLINE_MAX_TOTAL_CHARS) break
    let html: string | undefined
    try {
      html = await fetchHtml(src.documentId)
    } catch {
      continue
    }
    if (typeof html !== 'string') continue
    if (html.length > KB_OFFLINE_MAX_BODY_CHARS) continue
    if (total + html.length > KB_OFFLINE_MAX_TOTAL_CHARS) break
    node.html = html
    total += html.length
    filled += 1
  }
  return filled
}

/** 离线查看用：把缓存 HTML 转成纯文本（不渲染 HTML，避免离线视图执行内容）。 */
export function kbOfflineHtmlToText(html: string): string {
  return String(html || '')
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    .replace(/<\/(p|div|h[1-6]|li|tr|blockquote|pre)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** 条 100：把多维表节点数据压成可离线阅读的纯文本（TSV 风格）。 */
export function serializeSheetForOffline(data: unknown): string | undefined {
  if (!data || typeof data !== 'object') return undefined
  const sheet = data as {
    fields?: Array<{ id?: string; name?: string }>
    rows?: Array<{ cells?: Record<string, unknown> }>
  }
  const fields = Array.isArray(sheet.fields) ? sheet.fields : []
  if (!fields.length) return undefined
  const headers = fields.map((f, i) => String(f?.name || f?.id || `列${i + 1}`).replace(/\t|\n/g, ' '))
  const lines = [headers.join('\t')]
  const rows = Array.isArray(sheet.rows) ? sheet.rows : []
  for (const row of rows.slice(0, 2000)) {
    const cells = row?.cells && typeof row.cells === 'object' ? row.cells : {}
    const cols = fields.map((f) => {
      const key = String(f?.id || '')
      const raw = key ? (cells as Record<string, unknown>)[key] : ''
      if (raw == null) return ''
      if (Array.isArray(raw)) return raw.map(String).join(',')
      return String(raw).replace(/\t|\n/g, ' ')
    })
    lines.push(cols.join('\t'))
  }
  const textOut = lines.join('\n').trim()
  if (!textOut) return undefined
  if (textOut.length > KB_OFFLINE_MAX_BODY_CHARS) return textOut.slice(0, KB_OFFLINE_MAX_BODY_CHARS)
  return textOut
}

/**
 * 为 sheet 节点补离线正文（存进 html 字段，查看时走纯文本）。
 * fetchSheet 失败时该节点只留目录。
 */
export async function fillKbOfflineSheetBodies<T extends KbOfflineNode>(
  nodes: T[],
  sources: Array<{ id: string; nodeType: string }>,
  fetchSheet: (nodeId: string) => Promise<unknown>,
): Promise<number> {
  const byId = new Map(sources.map((s) => [s.id, s]))
  let total = nodes.reduce((sum, n) => sum + (typeof n.html === 'string' ? n.html.length : 0), 0)
  let filled = 0
  for (const node of nodes) {
    const src = byId.get(node.id)
    if (!src || src.nodeType !== 'sheet') continue
    if (typeof node.html === 'string') continue
    if (total >= KB_OFFLINE_MAX_TOTAL_CHARS) break
    let data: unknown
    try {
      data = await fetchSheet(node.id)
    } catch {
      continue
    }
    const textBody = serializeSheetForOffline(data)
    if (!textBody) continue
    if (total + textBody.length > KB_OFFLINE_MAX_TOTAL_CHARS) break
    node.html = textBody
    total += textBody.length
    filled += 1
  }
  return filled
}


/** 画布 JSON 里优先抽取的可读字段（对齐后端 content.Extract 口径）。 */
const CANVAS_TEXT_KEYS = new Set([
  'text', 'title', 'prompt', 'label', 'name', 'content', 'description',
  'leftLabel', 'rightLabel', 'topLabel', 'bottomLabel', 'letter', 'notes',
])

const CANVAS_SKIP_KEYS = new Set([
  'dataurl', 'dataUrl', 'mime', 'mimeType', 'mimetype', 'size', 'color', 'bgColor',
  'bgcolor', 'fontFamily', 'fontSize', 'fontWeight', 'style', 'pattern', 'position',
  'kind', 'createdAt', 'updatedAt', 'schemaVersion', 'id', 'type', 'templateId',
  'contentHash', 'headRevisionId',
])

/**
 * 条 100：从已有画布节点 JSON（document.currentData）抽出可离线阅读的纯文本。
 * 只取已知文案字段，跳过 dataURL / 样式，避免把二进制和样式噪声写进快照。
 */
export function serializeCanvasForOffline(data: unknown): string | undefined {
  if (data == null) return undefined
  const lines: string[] = []
  const seen = new Set<string>()
  const walk = (v: unknown, depth: number) => {
    if (depth > 12 || lines.length >= 4000) return
    if (v == null) return
    if (typeof v === 'string') {
      const s = v.trim()
      if (!s || s.length > 8000) return
      if (/^data:[^;]+;base64,/i.test(s) || /^https?:\/\//i.test(s)) return
      if (seen.has(s)) return
      seen.add(s)
      lines.push(s)
      return
    }
    if (Array.isArray(v)) {
      for (const item of v) walk(item, depth + 1)
      return
    }
    if (typeof v === 'object') {
      const obj = v as Record<string, unknown>
      for (const [k, val] of Object.entries(obj)) {
        if (CANVAS_SKIP_KEYS.has(k)) continue
        if (CANVAS_TEXT_KEYS.has(k) && typeof val === 'string') {
          walk(val, depth + 1)
          continue
        }
        // html 富文本嵌在画布里时剥标签
        if (k === 'html' && typeof val === 'string') {
          const plain = kbOfflineHtmlToText(val)
          if (plain) walk(plain, depth + 1)
          continue
        }
        if (val && typeof val === 'object') walk(val, depth + 1)
      }
    }
  }
  walk(data, 0)
  const textOut = lines.join('\n').trim()
  if (!textOut) return undefined
  if (textOut.length > KB_OFFLINE_MAX_BODY_CHARS) return textOut.slice(0, KB_OFFLINE_MAX_BODY_CHARS)
  return textOut
}

/**
 * 为 canvas 节点补离线正文（存进 html 字段，查看时走纯文本）。
 * fetchCanvas 失败时该节点只留目录。
 */
export async function fillKbOfflineCanvasBodies<T extends KbOfflineNode>(
  nodes: T[],
  sources: Array<{ id: string; nodeType: string; documentId?: string | null }>,
  fetchCanvas: (documentId: string) => Promise<unknown>,
): Promise<number> {
  const byId = new Map(sources.map((s) => [s.id, s]))
  let total = nodes.reduce((sum, n) => sum + (typeof n.html === 'string' ? n.html.length : 0), 0)
  let filled = 0
  for (const node of nodes) {
    const src = byId.get(node.id)
    if (!src || src.nodeType !== 'canvas' || !src.documentId) continue
    if (typeof node.html === 'string') continue
    if (total >= KB_OFFLINE_MAX_TOTAL_CHARS) break
    let data: unknown
    try {
      data = await fetchCanvas(src.documentId)
    } catch {
      continue
    }
    const textBody = serializeCanvasForOffline(data)
    if (!textBody) continue
    if (total + textBody.length > KB_OFFLINE_MAX_TOTAL_CHARS) break
    node.html = textBody
    total += textBody.length
    filled += 1
  }
  return filled
}

/** 判断是否文本类附件（离线时额外缓存正文）。 */
export function isKbOfflineTextAttachment(name: string, mime = ''): boolean {
  const fileName = String(name || '').toLowerCase()
  const type = String(mime || '').toLowerCase()
  if (type.startsWith('text/') || type === 'application/json' || type === 'application/xml') return true
  return /\.(txt|md|markdown|json|csv|tsv|log|xml|html?|css|js|ts|yml|yaml)$/i.test(fileName)
}

/**
 * 条 100：思维导图 → 缩进大纲。
 * 兼容 nodes/edges 与旧版 { title, children }。
 */
export function serializeMindmapForOffline(data: unknown): string | undefined {
  if (!data || typeof data !== 'object') return undefined
  const raw = data as {
    title?: unknown
    nodes?: Array<{ id?: string; title?: unknown }>
    edges?: Array<{ source?: string; target?: string }>
    children?: Array<{ title?: unknown; children?: unknown[] }>
  }

  const lines: string[] = []
  const push = (depth: number, title: string) => {
    const t = String(title || '').replace(/\t|\n/g, ' ').trim() || '（空）'
    lines.push(`${'  '.repeat(Math.max(0, depth))}- ${t}`)
  }

  if (Array.isArray(raw.nodes) && Array.isArray(raw.edges)) {
    const nodes = raw.nodes
    const byId = new Map(nodes.map((n) => [String(n.id || ''), n]))
    const kids = new Map<string, string[]>()
    const parents = new Set<string>()
    for (const e of raw.edges) {
      const s = String(e?.source || '')
      const t = String(e?.target || '')
      if (!s || !t || !byId.has(s) || !byId.has(t)) continue
      const list = kids.get(s) ?? []
      list.push(t)
      kids.set(s, list)
      parents.add(t)
    }
    const roots = nodes.filter((n) => n.id && !parents.has(String(n.id)))
    const walk = (id: string, depth: number) => {
      if (lines.length >= 4000) return
      const node = byId.get(id)
      if (!node) return
      push(depth, String(node.title ?? ''))
      for (const childId of kids.get(id) ?? []) walk(childId, depth + 1)
    }
    if (roots.length) roots.forEach((r) => walk(String(r.id), 0))
    else if (nodes[0]?.id) walk(String(nodes[0].id), 0)
  } else {
    const rootTitle = typeof raw.title === 'string' ? raw.title : '中心主题'
    push(0, rootTitle)
    const walkLegacy = (list: Array<{ title?: unknown; children?: unknown[] }> | undefined, depth: number) => {
      if (!Array.isArray(list)) return
      for (const item of list) {
        if (lines.length >= 4000) return
        push(depth, String(item?.title ?? '新分支'))
        if (Array.isArray(item?.children)) {
          walkLegacy(item.children as Array<{ title?: unknown; children?: unknown[] }>, depth + 1)
        }
      }
    }
    walkLegacy(raw.children, 1)
  }

  const textOut = lines.join('\n').trim()
  if (!textOut) return undefined
  if (textOut.length > KB_OFFLINE_MAX_BODY_CHARS) return textOut.slice(0, KB_OFFLINE_MAX_BODY_CHARS)
  return textOut
}

/**
 * 为 mindmap 节点补离线大纲（存进 html，查看时走纯文本）。
 * fetchMindmap 失败时该节点只留目录。
 */
export async function fillKbOfflineMindmapBodies<T extends KbOfflineNode>(
  nodes: T[],
  sources: Array<{ id: string; nodeType: string }>,
  fetchMindmap: (nodeId: string) => Promise<unknown>,
): Promise<number> {
  const byId = new Map(sources.map((s) => [s.id, s]))
  let total = nodes.reduce((sum, n) => sum + (typeof n.html === 'string' ? n.html.length : 0), 0)
  let filled = 0
  for (const node of nodes) {
    const src = byId.get(node.id)
    if (!src || src.nodeType !== 'mindmap') continue
    if (typeof node.html === 'string') continue
    if (total >= KB_OFFLINE_MAX_TOTAL_CHARS) break
    let data: unknown
    try {
      data = await fetchMindmap(node.id)
    } catch {
      continue
    }
    const textBody = serializeMindmapForOffline(data)
    if (!textBody) continue
    if (total + textBody.length > KB_OFFLINE_MAX_TOTAL_CHARS) break
    node.html = textBody
    total += textBody.length
    filled += 1
  }
  return filled
}

export type KbOfflineAttachmentFileMeta = {
  path?: unknown
  name?: unknown
  filename?: unknown
  mime?: unknown
  mimeType?: unknown
  size?: unknown
}

/** 从附件节点 data 解析 files 列表（path 必须以 /media/ 开头）。 */
export function readKbOfflineAttachmentFiles(data: unknown): Array<{
  path: string
  name: string
  mime?: string
  size?: number
}> {
  if (!data || typeof data !== 'object') return []
  const list = (data as { files?: unknown }).files
  if (!Array.isArray(list)) return []
  return list
    .map((item) => {
      const row = (item || {}) as KbOfflineAttachmentFileMeta
      const path = String(row.path || '')
      const name = String(row.name || row.filename || path.split('/').pop() || 'file')
      const mime = String(row.mime || row.mimeType || '') || undefined
      const sizeRaw = row.size
      const size = typeof sizeRaw === 'number' && Number.isFinite(sizeRaw) ? sizeRaw : undefined
      return { path, name, mime, size }
    })
    .filter((item) => item.path.startsWith('/media/'))
}

export type KbOfflineLoadAttachmentResult = {
  blob: Blob
  name?: string
  mime?: string
}

/**
 * 为 attachment 节点补离线附件：元数据必写；字节能取到且未超限则缓存 blob；
 * 文本类再缓存正文。单文件 8MB、总量 32MB；/media 元数据或字节失败时只留元数据。
 */
export async function fillKbOfflineAttachments<T extends KbOfflineNode>(
  nodes: T[],
  sources: Array<{ id: string; nodeType: string }>,
  fetchAttachmentData: (nodeId: string) => Promise<unknown>,
  loadFile: (path: string, name: string) => Promise<KbOfflineLoadAttachmentResult | undefined>,
): Promise<{ nodes: number; files: number; cached: number }> {
  const byId = new Map(sources.map((s) => [s.id, s]))
  let totalBytes = 0
  let filledNodes = 0
  let fileCount = 0
  let cached = 0
  for (const node of nodes) {
    const src = byId.get(node.id)
    if (!src || src.nodeType !== 'attachment') continue
    if (Array.isArray(node.attachments) && node.attachments.length) continue
    let data: unknown
    try {
      data = await fetchAttachmentData(node.id)
    } catch {
      continue
    }
    const metas = readKbOfflineAttachmentFiles(data)
    if (!metas.length) continue
    const attachments: KbOfflineAttachment[] = []
    for (const meta of metas) {
      fileCount += 1
      const entry: KbOfflineAttachment = {
        path: meta.path,
        name: meta.name,
        mime: meta.mime,
        size: meta.size,
      }
      const declared = typeof meta.size === 'number' ? meta.size : 0
      const overSingle = declared > KB_OFFLINE_MAX_ATTACHMENT_BYTES
      const overTotal = totalBytes >= KB_OFFLINE_MAX_ATTACHMENTS_TOTAL_BYTES
      if (!overSingle && !overTotal) {
        try {
          const loaded = await loadFile(meta.path, meta.name)
          if (loaded?.blob) {
            const size = loaded.blob.size
            if (
              size <= KB_OFFLINE_MAX_ATTACHMENT_BYTES
              && totalBytes + size <= KB_OFFLINE_MAX_ATTACHMENTS_TOTAL_BYTES
            ) {
              entry.blob = loaded.blob
              entry.size = size
              if (loaded.mime) entry.mime = loaded.mime
              if (loaded.name) entry.name = loaded.name
              totalBytes += size
              cached += 1
              if (isKbOfflineTextAttachment(entry.name, entry.mime || '')) {
                try {
                  const text = await loaded.blob.slice(0, 256 * 1024).text()
                  if (text && text.length <= KB_OFFLINE_MAX_BODY_CHARS) entry.text = text
                } catch {
                  /* 正文可选 */
                }
              }
            }
          }
        } catch {
          /* 元数据保留 */
        }
      }
      attachments.push(entry)
    }
    node.attachments = attachments
    // 便于「含正文」列表出现：有缓存正文的文本附件拼进 html 预览
    const textParts = attachments
      .filter((a) => typeof a.text === 'string' && a.text)
      .map((a) => `【${a.name}】\n${a.text}`)
    if (textParts.length) {
      const joined = textParts.join('\n\n')
      node.html = joined.length > KB_OFFLINE_MAX_BODY_CHARS
        ? joined.slice(0, KB_OFFLINE_MAX_BODY_CHARS)
        : joined
    }
    filledNodes += 1
  }
  return { nodes: filledNodes, files: fileCount, cached }
}

/** 离线查看：列出带附件的节点摘要。 */
export function listKbOfflineAttachmentNodes(nodes: KbOfflineNode[]): Array<{
  nodeId: string
  title: string
  files: Array<{ name: string; path: string; cached: boolean; size?: number; mime?: string }>
}> {
  return (nodes || [])
    .filter((n) => Array.isArray(n.attachments) && n.attachments.length > 0)
    .map((n) => ({
      nodeId: n.id,
      title: n.title,
      files: (n.attachments || []).map((a) => ({
        name: a.name,
        path: a.path,
        cached: !!a.blob,
        size: a.size,
        mime: a.mime,
      })),
    }))
}

