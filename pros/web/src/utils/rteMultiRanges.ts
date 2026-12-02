/**
 * 多段选择（清单 #3）。
 *
 * TipTap / ProseMirror 原生只有单选区，没有「同时选中三段文字」的概念。
 * 但真实写作里经常需要「把这三段都加粗」「把这三段都改成列表」。
 *
 * 这里不追求原生多光标（改动面太大、协同下极易错位），
 * 而是采用「范围集合 + 逐段执行」：
 *   ⌘/Ctrl + 拖选把第二段、第三段加入范围集合 → 顶部浮出批量操作条 →
 *   点「加粗」时依次对每段范围执行一次命令。
 *
 * 执行顺序按位置**从后往前**，这样前段的位置不会被前一次的内容变更顶偏。
 */

export type RteRange = { from: number; to: number }

export type RteRangeSelection = {
  anchor: number
  head: number
}

/**
 * 编辑器最小接口。
 *
 * 注意：`setTextSelection` / `deleteSelection` 在 TipTap 里是**普通命令**，
 * 直接调用返回 boolean，没有 `.run()`；
 * 只有 `toggleBold` 这类链式命令才返回 `{ run }`。
 * 所以这里优先走 `chain()`，回退到 `commands` 时必须判断有没有 `.run`。
 */
export type RteRangeEditor = {
  state: { selection: unknown }
  commands: {
    setTextSelection?: (pos: { from: number; to: number }) => unknown
    deleteSelection?: () => unknown
  }
  chain?: () => RteChain
}

/** TipTap 的链式调用句柄（v3 只有 chain 上的方法才带 run）。 */
export type RteChain = {
  focus: () => RteChain
  setTextSelection: (pos: { from: number; to: number }) => RteChain
  deleteSelection: () => RteChain
  run: () => boolean
}

/** 把选区移动到指定区间。 */
function selectRange(editor: RteRangeEditor, pos: unknown): void {
  const chain = editor.chain?.()
  if (chain) {
    chain.focus().setTextSelection(pos as { from: number; to: number }).run()
    return
  }
  const result = editor.commands.setTextSelection?.(pos as { from: number; to: number }) as
    | { run?: () => boolean }
    | boolean
    | undefined
  if (result && typeof result === 'object' && typeof result.run === 'function') {
    result.run()
  }
}

/** 删除当前选区（同样是普通命令，不能无脑 `.run()`）。 */
export function deleteCurrentSelection(editor: unknown): void {
  const ed = editor as RteRangeEditor
  const chain = ed.chain?.()
  if (chain) {
    chain.focus().deleteSelection().run()
    return
  }
  const result = ed.commands.deleteSelection?.() as { run?: () => boolean } | boolean | undefined
  if (result && typeof result === 'object' && typeof result.run === 'function') {
    result.run()
  }
}

/** 规范化：排序 + 合并重叠/相邻区间。空区间（from===to）视为无效，丢弃。 */
export function normalizeRanges(ranges: RteRange[]): RteRange[] {
  const valid = ranges
    .filter((range) => range && range.from !== range.to)
    .map((range) => ({ from: Math.min(range.from, range.to), to: Math.max(range.from, range.to) }))
    .sort((a, b) => a.from - b.from)
  const merged: RteRange[] = []
  for (const range of valid) {
    const last = merged[merged.length - 1]
    if (last && range.from <= last.to) {
      last.to = Math.max(last.to, range.to)
      continue
    }
    merged.push({ ...range })
  }
  return merged
}

/** 判断某区间是否已在集合中（用于 ⌘ 再次点选时取消）。 */
export function hasRange(ranges: RteRange[], range: RteRange): boolean {
  const target = { from: Math.min(range.from, range.to), to: Math.max(range.from, range.to) }
  return ranges.some((item) => item.from === target.from && item.to === target.to)
}

/** 加入 / 移除一个区间，返回新的集合（不改入参）。 */
export function toggleRange(ranges: RteRange[], range: RteRange): RteRange[] {
  const next = ranges.filter((item) => !(item.from === range.from && item.to === range.to))
  if (next.length === ranges.length) next.push(range)
  return normalizeRanges(next)
}

/** 把当前选区转成区间；空选区（光标态）返回 null。 */
export function rangeFromSelection(selection: RteRangeSelection): RteRange | null {
  const from = Math.min(selection.anchor, selection.head)
  const to = Math.max(selection.anchor, selection.head)
  if (from === to) return null
  return { from, to }
}

/**
 * 对一组区间依次执行动作。
 *
 * 动作签名与 ProseMirror chain 一致：拿到 editor，把选区设到目标区间再执行。
 * 执行完恢复原选区，避免用户「点一下加粗，光标就跑掉了」。
 */
export function applyToRanges(
  editor: RteRangeEditor,
  ranges: RteRange[],
  action: (editor: unknown) => boolean | void,
): void {
  const list = normalizeRanges(ranges)
  if (!list.length) return
  const original = editor.state.selection
  // 从后往前：前一次改动不会顶偏后面区间的起点。
  for (const range of [...list].reverse()) {
    selectRange(editor, { from: range.from, to: range.to })
    action(editor)
  }
  // 删除类动作会改变文档长度，原选区位置可能已越界；
  // 恢复失败不影响动作本身的结果，不能让它把整批操作打断。
  try {
    selectRange(editor, original)
  } catch {
    /* 选区恢复失败，忽略 */
  }
}

/** 多段选择的提示文案，例如「已选 3 段 · 218 字」。 */
export function describeRanges(ranges: RteRange[], textLength?: (from: number, to: number) => number): string {
  const list = normalizeRanges(ranges)
  if (!list.length) return ''
  const chars = textLength
    ? list.reduce((sum, range) => sum + textLength(range.from, range.to), 0)
    : 0
  return chars > 0 ? `已选 ${list.length} 段 · ${chars} 字` : `已选 ${list.length} 段`
}
