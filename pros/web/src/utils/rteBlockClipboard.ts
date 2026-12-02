/**
 * 块级复制 / 剪切 / 粘贴（清单 #5）。
 *
 现状问题：
  - 直接用 `text/html` 剪贴板，粘贴时 HTML 里带着原文档的 `data-block-id`，
    会和目标文档里的块 ID 撞车（blockIdentity 插件随后要花一轮事务去重编号）；
  - 复制的是「选区片段」，粘到另一篇文档里会带上对方的样式与内联尺寸，
    粘到同一篇里则经常错位一格。
 *
 这里引入自定义 MIME `application/x-metamatrix-rte-block`：
  复制时同时写两份 —— 浏览器通用 `text/html`（保证能粘到外部应用），
  以及自定义 MIME（携带结构化块数据，粘贴回本编辑器时按「块」插入并重新生成 ID）。
 */

/** 自定义 MIME：携带结构化块数据。 */
export const BLOCK_CLIPBOARD_MIME = 'application/x-metamatrix-rte-block'

/** 剪贴板载荷版本号，便于后续结构演进。 */
export const BLOCK_CLIPBOARD_VERSION = 1

export type BlockClipboardBlock = {
  /** 该块在源文档里的稳定 ID（仅用于溯源，粘贴时会重新生成）。 */
  sourceId: string
  /** 该块的 HTML。 */
  html: string
  /** 该块的纯文本，用于降级粘贴。 */
  text: string
}

export type BlockClipboardPayload = {
  version: number
  /** 来源标识（一般是文档 ID），便于调试。 */
  source: string
  blocks: BlockClipboardBlock[]
}

/** 构造载荷；空块列表返回 null（没有可复制的东西）。 */
export function buildBlockPayload(
  blocks: BlockClipboardBlock[],
  source = '',
): BlockClipboardPayload | null {
  const list = blocks.filter((block) => block && (block.html || block.text))
  if (!list.length) return null
  return { version: BLOCK_CLIPBOARD_VERSION, source, blocks: list }
}

/** 序列化成 JSON 字符串（写入剪贴板）。 */
export function serializeBlockPayload(payload: BlockClipboardPayload): string {
  return JSON.stringify(payload)
}

/**
 * 解析剪贴板里的载荷。
 * 任何非法输入都返回 null：剪贴板内容来自用户，不可信，
 * 不能因为格式不对就让编辑器抛错。
 */
export function parseBlockPayload(raw: string | null | undefined): BlockClipboardPayload | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return null
    if (parsed.version !== BLOCK_CLIPBOARD_VERSION) return null
    if (!Array.isArray(parsed.blocks) || !parsed.blocks.length) return null
    const blocks = parsed.blocks
      .filter(
        (block: unknown): block is BlockClipboardBlock =>
          !!block &&
          typeof block === 'object' &&
          typeof (block as BlockClipboardBlock).html === 'string',
      )
      .map((block: BlockClipboardBlock) => ({
        sourceId: typeof block.sourceId === 'string' ? block.sourceId : '',
        html: block.html,
        text: typeof block.text === 'string' ? block.text : '',
      }))
    if (!blocks.length) return null
    return {
      version: BLOCK_CLIPBOARD_VERSION,
      source: typeof parsed.source === 'string' ? parsed.source : '',
      blocks,
    }
  } catch {
    return null
  }
}

/** 降级用的纯文本（粘贴到非本编辑器时也能看懂）。 */
export function payloadToPlainText(payload: BlockClipboardPayload): string {
  return payload.blocks.map((block) => block.text).join('\n')
}

/** 生成降级 HTML：把每块包成 <p>，保留基本文本。 */
export function payloadToFallbackHtml(payload: BlockClipboardPayload): string {
  const escape = (text: string) =>
    text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
  return payload.blocks
    .map((block) => `<p>${escape(block.text || stripHtml(block.html))}</p>`)
    .join('')
}

/** 去掉标签，只留文本（用于降级）。 */
export function stripHtml(html: string): string {
  return html
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim()
}

/**
 * 从剪贴板数据里取块载荷。
 *
 * `data` 传的是 `DataTransfer` 或 `ClipboardData` 的 items 列表；
 * 优先读自定义 MIME，读不到再回退到 `text/plain`（识别不出结构就返回 null，
 * 让调用方走普通粘贴）。
 */
export function extractBlockPayload(
  data: {
    getData?: (type: string) => string
    items?: ArrayLike<{ type: string; getAsString?: (cb: (s: string) => void) => void }>
  } | null
  | undefined,
): BlockClipboardPayload | null {
  if (!data) return null
  if (data.getData) {
    const direct = parseBlockPayload(data.getData(BLOCK_CLIPBOARD_MIME))
    if (direct) return direct
  }
  const items = data.items
  if (items) {
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i]
      if (!item || item.type !== BLOCK_CLIPBOARD_MIME) continue
      const raw = readItemText(item)
      const parsed = parseBlockPayload(raw)
      if (parsed) return parsed
    }
  }
  return null
}

function readItemText(item: {
  getAsString?: (cb: (s: string) => void) => void
}): string {
  let out = ''
  if (typeof item.getAsString !== 'function') return out
  try {
    item.getAsString((value) => {
      out = value
    })
  } catch {
    return ''
  }
  return out
}

/**
 * 写入剪贴板。
 *
 * 浏览器端用 `navigator.clipboard.write` + `ClipboardItem`；
 * 环境不支持时返回 false，调用方应给出「浏览器不支持」的提示，而不是静默失败。
 */
export async function writeBlockClipboard(
  payload: BlockClipboardPayload,
  clipboard?: {
    write?: (items: unknown[]) => Promise<void>
    ClipboardItem?: new (items: Record<string, unknown>) => unknown
  },
): Promise<boolean> {
  const api = clipboard ?? (globalThis as unknown as {
    clipboard?: {
      write?: (items: unknown[]) => Promise<void>
      ClipboardItem?: new (items: Record<string, unknown>) => unknown
    }
  }).clipboard
  if (!api || typeof api.write !== 'function' || typeof api.ClipboardItem !== 'function') {
    return false
  }
  const item = new api.ClipboardItem({
    [BLOCK_CLIPBOARD_MIME]: serializeBlockPayload(payload),
    'text/html': payloadToFallbackHtml(payload),
    'text/plain': payloadToPlainText(payload),
  })
  try {
    await api.write([item])
    return true
  } catch {
    return false
  }
}

/**
 * 从编辑器当前选区收集顶层块。
 *
 * 只取**完整落在选区内的顶层块**：半个块粘出去会得到破损结构。
 * 选区起点不在块首时，向下取整到最近一个块的起点。
 */
export function collectBlocksFromSelection(editor: {
  state: {
    selection: { from: number; to: number; anchor: number; head: number }
    doc: {
      resolve: (pos: number) => {
        depth: number
        node: { type: { name: string } }
        before: (depth: number) => number
      }
      childCount: number
      child: (index: number) => {
        toString: () => string
        textContent: string
        attrs: Record<string, unknown>
      }
    }
  }
}): BlockClipboardBlock[] {
  const { from, to } = editor.state.selection
  if (from >= to) return []
  const blocks: BlockClipboardBlock[] = []
  const doc = editor.state.doc
  for (let index = 0; index < doc.childCount; index += 1) {
    const node = doc.child(index)
    const nodeStart = index === 0 ? 0 : doc.resolve(index).before(1) + 1
    const nodeEnd = nodeStart + node.toString().length
    if (nodeStart >= from && nodeEnd <= to) {
      blocks.push({
        sourceId: typeof node.attrs?.dataBlockId === 'string' ? node.attrs.dataBlockId : '',
        html: serializeNodeHtml(node),
        text: node.textContent || '',
      })
    }
  }
  return blocks
}

function serializeNodeHtml(node: { toString: () => string; textContent: string }): string {
  // node.toString() 对 DOM 节点返回 outerHTML，对 ProseMirror 节点返回序列化文本。
  const value = node.toString()
  if (value.startsWith('<')) return value
  return `<p>${value}</p>`
}
