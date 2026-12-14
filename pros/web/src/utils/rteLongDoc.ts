/**
 * 超长文档分片挂载（清单 v6 #82）。
 *
 * 问题：知识库里有一批十万字级别的文档，编辑器一次性把全文塞进 ProseMirror，
 * 首屏要等整篇解析 + 渲染完成，白屏时间随字数线性增长。
 *
 * 做法（**只影响渲染节奏，不改文档模型**）：
 * 把 HTML 按**顶层块**切成若干片，编辑器先只挂载第一片，
 * 其余片在空闲时逐片追加（追加的事务不进撤销历史）。
 *
 * 这里只放纯逻辑：切分与计数。真正的挂载在 RichTextEditor 里做。
 */

/**
 * 超过这个顶层块数才启用分片挂载（普通文档完全不受影响）。
 *
 * ## 为什么是 300 而不是 1500
 *
 * 真机实测（600 段 / 10.5 万字，`data-perf-open-*` 分段埋点）：
 *
 * | 阶段 | 时刻 |
 * |---|---|
 * | 正文到手 | 92 ms |
 * | 首屏可见 | 136 ms |
 * | **编辑器建成（解析 + 首次渲染）** | **1002 ms** |
 * | 收尾完成（块身份回填等） | 1009 ms |
 *
 * 也就是说 **910ms 全花在「一次性把全文解析建树并渲染」上**（占可编辑总时长 90%），
 * 而收尾只占 7ms。这正是分片挂载要解决的问题 ——
 * 让编辑器先只挂第一片，剩下的在空闲时逐片追加，首屏就不用等全文。
 *
 * 原来的 1500 块阈值意味着：600 段、10 万字这种「飞书级别的大文档」
 * 根本不会触发分片，用户还是要干等近 1 秒。300 块（约 5 万字）以上就分片，
 * 普通短文档（几十到两百块）完全不受影响。
 */
export const LONG_DOC_BLOCK_THRESHOLD = 300

/** 单片最多多少个顶层块。 */
export const LONG_DOC_CHUNK_BLOCKS = 120

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr',
])

function tagName(raw: string): string {
  const match = /^<\/?\s*([a-zA-Z][\w:-]*)/.exec(raw)
  return match ? match[1].toLowerCase() : ''
}

/**
 * 按顶层块切分 HTML。
 *
 * 只做「顶层元素」的切分：段落 / 标题 / 表格 / 列表 / 引用各自成片，
 * 列表内部的 <li> 不会被切开（否则 HTML 结构会坏）。
 */
export function splitTopLevelHtml(html: string): string[] {
  const source = html ?? ''
  if (!source.trim()) return []
  const chunks: string[] = []
  let depth = 0
  let start = 0
  let index = 0

  while (index < source.length) {
    const lt = source.indexOf('<', index)
    if (lt < 0) break
    if (depth === 0 && lt > start) {
      // 顶层文本（正常文档不会出现，保留以免丢内容）
      const text = source.slice(start, lt)
      if (text.trim()) chunks.push(text)
      start = lt
    }
    if (source.startsWith('<!--', lt)) {
      const end = source.indexOf('-->', lt)
      index = end < 0 ? source.length : end + 3
      // 顶层注释不算一块，直接跳过（否则会被当成「顶层文本」切出来）。
      if (depth === 0) start = index
      continue
    }
    const gt = source.indexOf('>', lt)
    if (gt < 0) break
    const raw = source.slice(lt, gt + 1)
    const name = tagName(raw)
    const closing = raw.startsWith('</')
    const voidTag = VOID_TAGS.has(name) || /\/>$/.test(raw)
    if (closing) depth = Math.max(0, depth - 1)
    else if (!voidTag) depth += 1
    if (depth === 0) {
      chunks.push(source.slice(start, gt + 1))
      start = gt + 1
    }
    index = gt + 1
  }
  if (start < source.length) {
    const tail = source.slice(start)
    if (tail.trim()) chunks.push(tail)
  }
  return chunks
}

/** 顶层块数量。 */
export function countTopLevelBlocks(html: string): number {
  return splitTopLevelHtml(html).length
}

/**
 * 把顶层块按固定片数分组，每片一个 HTML 字符串。
 * 空文档返回空数组。
 */
export function chunkTopLevelHtml(html: string, chunkSize = LONG_DOC_CHUNK_BLOCKS): string[] {
  const blocks = splitTopLevelHtml(html)
  if (!blocks.length) return []
  const size = Math.max(1, Math.floor(chunkSize))
  const out: string[] = []
  for (let i = 0; i < blocks.length; i += size) {
    out.push(blocks.slice(i, i + size).join(''))
  }
  return out
}

/** 该文档是否需要分片挂载。 */
export function needsChunkedHydration(html: string, threshold = LONG_DOC_BLOCK_THRESHOLD): boolean {
  return countTopLevelBlocks(html) > threshold
}

/* ------------------------------------------------------------------ *
 * 分片规划器
 * ------------------------------------------------------------------ */

export type HydrationPlan = {
  /** 应该立刻交给编辑器的首片（没分片时为空字符串）。 */
  firstChunk: string
  /** 其余待空闲追加的片（没分片时为空数组）。 */
  restChunks: string[]
  /** 总片数（没分片时为 1）。 */
  total: number
  /** 是否真的需要分片挂载。 */
  chunked: boolean
}

export type HydrationPlanner = {
  /**
   * 规划一次。
   *
   * 语义要点（都是实测踩过的坑）：
   * - **空内容不算已规划**：编辑器常先以空内容挂载、正文随后异步到达，
   *   若把空内容当作「已规划」，正文到达后就再也不会分片。
   * - 规划过一次且有过内容之后，后续调用直接复用结果（不重复扫全文）。
   */
  plan: (fullHtml: string) => HydrationPlan
  /** 是否已经完成规划。 */
  isPlanned: () => boolean
  /** 测试用：重置。 */
  reset: () => void
}

export function createHydrationPlanner(options: {
  threshold?: number
  chunkSize?: number
  /** 协同文档由 Y.Doc 持有全文，永不分片。 */
  collaborative?: boolean
} = {}): HydrationPlanner {
  const threshold = options.threshold ?? LONG_DOC_BLOCK_THRESHOLD
  const chunkSize = options.chunkSize ?? LONG_DOC_CHUNK_BLOCKS
  const collaborative = options.collaborative ?? false
  let planned = false
  let cached: HydrationPlan | null = null

  function whole(): HydrationPlan {
    return { firstChunk: '', restChunks: [], total: 1, chunked: false }
  }

  return {
    plan(fullHtml: string): HydrationPlan {
      if (collaborative) {
        planned = true
        cached = { firstChunk: fullHtml, restChunks: [], total: 1, chunked: false }
        return cached
      }
      if (planned && cached) return cached
      // 空内容不算已规划（见上方注释）。
      if (!fullHtml.trim()) return whole()
      planned = true
      if (countTopLevelBlocks(fullHtml) <= threshold) {
        cached = whole()
        return cached
      }
      const chunks = chunkTopLevelHtml(fullHtml, chunkSize)
      cached = {
        firstChunk: chunks[0] ?? '',
        restChunks: chunks.slice(1),
        total: chunks.length,
        chunked: chunks.length > 1,
      }
      return cached
    },
    isPlanned: () => planned,
    reset() {
      planned = false
      cached = null
    },
  }
}
