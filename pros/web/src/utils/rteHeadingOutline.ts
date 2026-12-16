/**
 * 标题层级连续性检查（飞书「标题层级不连续」提示）。
 *
 * 写长文时最常见的排版问题是跳级：上一节是 H1，下一节直接写 H3；
 * 目录树会断层、导出的大纲也会错位。
 * 这里只做纯计算（判定 + 修复方案），真正的写回由调用方用 ProseMirror 事务做。
 */
import type { Editor } from '@tiptap/core'

export interface OutlineLevelItem {
  level: number
  text?: string
  pos?: number
}

export interface HeadingLevelJump {
  /** 在标题序列中的下标。 */
  index: number
  /** 上一条的层级。 */
  from: number
  /** 当前跳到的层级。 */
  to: number
  /** 应该是的层级（上一条 + 1，最多 6）。 */
  expected: number
  /** 标题文字（用于提示）。 */
  text?: string
}

/**
 * 找出跳级：当前层级比上一条深了 1 级以上（H1 → H3）就算跳级。
 * 第一条标题不受约束（文档可以从 H2 开始）。
 */
export function detectHeadingLevelJumps(items: readonly OutlineLevelItem[]): HeadingLevelJump[] {
  const jumps: HeadingLevelJump[] = []
  for (let index = 1; index < items.length; index += 1) {
    const prev = items[index - 1]
    const cur = items[index]
    if (!prev || !cur) continue
    const from = prev.level || 1
    const to = cur.level || 1
    if (to <= from + 1) continue
    jumps.push({
      index,
      from,
      to,
      expected: Math.min(6, from + 1),
      text: cur.text,
    })
  }
  return jumps
}

/** 修复方案：把跳级的标题改成期望层级。 */
export function planHeadingLevelFix(jumps: readonly HeadingLevelJump[]): Array<{ index: number; level: number }> {
  return jumps.map((jump) => ({ index: jump.index, level: jump.expected }))
}

/** 跳级提示文案（给消息框用）。 */
export function describeHeadingJumps(jumps: readonly HeadingLevelJump[]): string {
  return jumps
    .map((jump) => `「${jump.text || '未命名标题'}」H${jump.from} → H${jump.to}，应为 H${jump.expected}`)
    .join('\n')
}

/**
 * 把修复方案写回文档（一次事务）。
 * 只改层级，不动文字；返回真正改掉的条数。
 */
export function applyHeadingLevelFixes(
  editor: Editor,
  fixes: readonly { index: number; level: number }[],
  items: readonly OutlineLevelItem[],
): number {
  const { state, view } = editor
  const tr = state.tr
  let applied = 0
  for (const fix of fixes) {
    const item = items[fix.index]
    if (!item || item.pos == null) continue
    const node = state.doc.nodeAt(item.pos)
    if (!node || node.type.name !== 'heading') continue
    tr.setNodeMarkup(item.pos, undefined, { ...node.attrs, level: fix.level })
    applied += 1
  }
  if (applied) view.dispatch(tr)
  return applied
}
