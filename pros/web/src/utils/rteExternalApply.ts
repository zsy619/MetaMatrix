import { normalizeHtml } from './rteContent'

/**
 * 「飞书级丝滑」的第一道门槛：**回声不能先付全文解析的钱**。
 *
 * 早前 RichTextEditor 的 modelValue watch 是这么排的：
 *   1. rewriteUnknownBlocksForSchema(...)  ← DOMParser 解析全文（最贵）
 *   2. ed.getHTML()                       ← 全量序列化（次贵）
 *   3. 才开始比较「内容是不是一样」
 *
 * 于是每次按键，父层把刚 emit 的正文原样送回来时，
 * 都要先完整解析 + 序列化一遍，才发现「其实不用动」。
 *
 * 这里把「回声判断」抽成一个纯函数，好处是：
 *   - 能在单测里直接断言「回声时不触发重活」；
 *   - 组件里那行顺序改动有测试兜着，不会被后来人改回去。
 */

export type EchoDecision = {
  /** 是否可以直接返回（什么都不用做）。 */
  skip: boolean
  /** 命中原因，便于排查。 */
  reason: 'echo' | 'same' | 'external'
}

/**
 * 判断外部传入的正文是否可以直接跳过。
 *
 * @param incoming 父层传进来的正文（原始 HTML）
 * @param lastEmittedNorm 最近一次 emit 出去的正文（已归一化）
 * @param isSameAsEditor 外部内容是否与编辑器现状一致（调用方按需提供，避免这里做全量序列化）
 */
export function decideExternalApply(
  incoming: string | null | undefined,
  lastEmittedNorm: string,
  isSameAsEditor?: () => boolean,
): EchoDecision {
  // 快速路径：只做一次字符串归一化 + 比较，不碰 DOM。
  const rawNorm = normalizeHtml(incoming ?? '')
  if (lastEmittedNorm && lastEmittedNorm === rawNorm) {
    return { skip: true, reason: 'echo' }
  }
  // 内容与编辑器现状一致：调用方才知道怎么比（可能需要全量序列化）。
  if (isSameAsEditor?.()) {
    return { skip: true, reason: 'same' }
  }
  return { skip: false, reason: 'external' }
}
