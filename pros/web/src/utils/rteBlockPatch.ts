/**
 * 块级增量保存的差分（清单 v2 #2）。
 *
 * 整篇保存的问题：一篇 5 万字的文档改一个段落，也要传 5 万字。
 * 这里把「上次保存的 HTML」和「当前 HTML」按 data-block-id 对齐，
 * 只产出真正变化的块操作（replace / delete / insert），
 * 让请求体大小只跟改动量走，不跟文档长度走。
 *
 * 拿不准的时候返回 null —— 调用方必须退回整篇保存，绝不猜。
 */

/** 一次块级操作。三种语义与服务端一一对应。 */
export type BlockPatchOp =
  | { op: 'replace'; blockId: string; html: string }
  | { op: 'delete'; blockId: string }
  | { op: 'insert'; anchorId: string; html: string }

/** 顶层块快照。 */
export type BlockSnapshot = {
  /** data-block-id。 */
  id: string
  /** 该块的 outerHTML。 */
  html: string
}

/** 解析器注入点：测试用 happy-dom 的 DOMParser，运行时用浏览器内置的。 */
export type HtmlParser = (html: string) => Document

function defaultParser(html: string): Document {
  if (typeof DOMParser === 'undefined') {
    throw new Error('DOMParser unavailable')
  }
  return new DOMParser().parseFromString(`<div id="root">${html}</div>`, 'text/html')
}

/**
 * 取出顶层块序列。
 *
 * 顶层出现「没有 data-block-id 的元素」或非空白文本时返回 null：
 * 这类内容没法用块级补丁表达，必须整篇保存。
 */
export function extractBlocks(html: string, parse: HtmlParser = defaultParser): BlockSnapshot[] | null {
  let doc: Document
  try {
    doc = parse(html)
  } catch {
    return null
  }
  const root = doc.getElementById('root')
  if (!root) return null
  const out: BlockSnapshot[] = []
  for (const child of Array.from(root.childNodes)) {
    if (child.nodeType === 3) {
      const text = (child.textContent || '').trim()
      if (!text) continue // 纯空白：忽略
      return null // 有裸文本：无法用块补丁表达
    }
    if (child.nodeType !== 1) return null
    const element = child as Element
    const id = (element.getAttribute('data-block-id') || '').trim()
    if (!id) return null
    out.push({ id, html: element.outerHTML })
  }
  return out
}

/**
 * 最长公共子序列（按块 id 对齐）。
 * 文档块数量在几百级别，O(n*m) 完全够用。
 */
function lcsPairs(oldIds: string[], newIds: string[]): Array<[number, number]> {
  const n = oldIds.length
  const m = newIds.length
  const table: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0))
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      table[i][j] = oldIds[i] === newIds[j]
        ? table[i + 1][j + 1] + 1
        : Math.max(table[i + 1][j], table[i][j + 1])
    }
  }
  const pairs: Array<[number, number]> = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (oldIds[i] === newIds[j]) {
      pairs.push([i, j])
      i += 1
      j += 1
    } else if (table[i + 1][j] >= table[i][j + 1]) {
      i += 1
    } else {
      j += 1
    }
  }
  return pairs
}

/**
 * 产出块级补丁。
 *
 * 返回 null 表示「不能安全地按块保存」，调用方应退回整篇保存。
 */
export function diffBlockPatches(
  oldHtml: string,
  newHtml: string,
  parse: HtmlParser = defaultParser,
): BlockPatchOp[] | null {
  const oldBlocks = extractBlocks(oldHtml, parse)
  const newBlocks = extractBlocks(newHtml, parse)
  if (!oldBlocks || !newBlocks) return null
  if (oldHtml === newHtml) return []

  const oldIds = oldBlocks.map((b) => b.id)
  const newIds = newBlocks.map((b) => b.id)
  const pairs = lcsPairs(oldIds, newIds)

  const alignedOld = new Set(pairs.map(([i]) => i))
  const alignedNew = new Set(pairs.map(([, j]) => j))
  const oldById = new Map(oldBlocks.map((b) => [b.id, b]))

  const replaces: BlockPatchOp[] = []
  const deletes: BlockPatchOp[] = []
  for (const [i, j] of pairs) {
    const before = oldBlocks[i]!
    const after = newBlocks[j]!
    if (before.html !== after.html) {
      replaces.push({ op: 'replace', blockId: before.id, html: after.html })
    }
  }
  oldBlocks.forEach((block, index) => {
    if (!alignedOld.has(index)) deletes.push({ op: 'delete', blockId: block.id })
  })

  // 新增块按文档顺序串成链：后一个插到前一个之后，
  // 这样同一锚点上的多个新增块顺序不会错乱。
  const inserts: BlockPatchOp[] = []
  let anchor = ''
  for (let j = 0; j < newBlocks.length; j += 1) {
    const block = newBlocks[j]!
    if (alignedNew.has(j)) {
      // 仍然存在的块：新插入的块要挂在它后面。
      anchor = oldById.has(block.id) ? block.id : anchor
      continue
    }
    inserts.push({ op: 'insert', anchorId: anchor, html: block.html })
    anchor = block.id
  }

  return [...replaces, ...deletes, ...inserts]
}

/**
 * 补丁的相对体积（相对整篇 HTML）。
 * 只用于埋点 / 观测，不参与保存决策。
 */
/**
 * 两个标签改了不同的块时，合成一份正文。
 *
 * 以 base 为共同起点：某一块只被一边改过就留下那边的结果；
 * 两边都改了同一块（或一边删、一边改）则返回 null，交给冲突面板，不能整篇覆盖。
 */
export function mergeDisjointBlockEdits(
  baseHtml: string,
  mineHtml: string,
  theirsHtml: string,
  parse: HtmlParser = defaultParser,
): string | null {
  const base = extractBlocks(baseHtml, parse)
  const mine = extractBlocks(mineHtml, parse)
  const theirs = extractBlocks(theirsHtml, parse)
  if (!base || !mine || !theirs) return null

  const baseMap = new Map(base.map((block) => [block.id, block.html]))
  const mineMap = new Map(mine.map((block) => [block.id, block.html]))
  const theirsMap = new Map(theirs.map((block) => [block.id, block.html]))
  const ids = new Set<string>([...baseMap.keys(), ...mineMap.keys(), ...theirsMap.keys()])

  for (const id of ids) {
    const before = baseMap.get(id)
    const left = mineMap.get(id)
    const right = theirsMap.get(id)
    if (left !== before && right !== before && left !== right) return null
  }

  const chosen = new Map<string, string>()
  for (const id of ids) {
    const before = baseMap.get(id)
    const left = mineMap.get(id)
    const right = theirsMap.get(id)
    const mineChanged = left !== before
    const theirsChanged = right !== before
    if (left === undefined && right === undefined) continue
    if (mineChanged && !theirsChanged) {
      if (left !== undefined) chosen.set(id, left)
      continue
    }
    if (theirsChanged && !mineChanged) {
      if (right !== undefined) chosen.set(id, right)
      continue
    }
    const kept = left !== undefined ? left : right
    if (kept !== undefined) chosen.set(id, kept)
  }

  const order: string[] = []
  for (const block of base) {
    if (chosen.has(block.id)) order.push(block.id)
  }
  const place = (side: BlockSnapshot[]) => {
    side.forEach((block, index) => {
      if (!chosen.has(block.id) || order.includes(block.id)) return
      let at = -1
      for (let prev = index - 1; prev >= 0; prev -= 1) {
        at = order.indexOf(side[prev]!.id)
        if (at >= 0) break
      }
      order.splice(at + 1, 0, block.id)
    })
  }
  place(mine)
  place(theirs)
  if (order.length !== chosen.size) return null
  return order.map((id) => chosen.get(id) || '').join('')
}

export function patchSizeRatio(newHtml: string, patches: BlockPatchOp[]): number {
  const full = Math.max(1, newHtml.length)
  const delta = patches.reduce((sum, op) => sum + ('html' in op ? op.html.length : 0), 0)
  return delta / full
}
