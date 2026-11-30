import type { Node as PmNode } from '@tiptap/pm/model'
import { EditorState } from '@tiptap/pm/state'

/**
 * 取节点的安全版：位置越界或非法时返回 null，不抛异常。
 *
 * 事务映射后的旧位置可能落到新文档之外（整篇删空、大段删除、拖拽落点失效）。
 * `doc.nodeAt(pos)` 在这种情况下会抛 `RangeError: Position N outside of fragment`。
 * 如果这行代码位于 ProseMirror 的 appendTransaction 里，异常会让整笔用户事务被丢弃
 * （表现：刚删掉的内容立刻弹回来），所以所有「映射后再取节点」的地方都走这里。
 */
export function nodeAtSafe(doc: PmNode, pos: number): PmNode | null {
  if (!Number.isInteger(pos) || pos < 0 || pos > doc.content.size) return null
  try {
    return doc.nodeAt(pos)
  } catch {
    return null
  }
}

/** resolve 的安全版：位置非法时返回 null，不抛异常。 */
export function resolveSafe(doc: PmNode, pos: number): ReturnType<PmNode['resolve']> | null {
  if (!Number.isInteger(pos) || pos < 0 || pos > doc.content.size) return null
  try {
    return doc.resolve(pos)
  } catch {
    return null
  }
}

let fallbackInstalled = false

/**
 * 给编辑器装一道「用户编辑永不丢失」的兜底。
 *
 * ProseMirror 的 `applyTransaction` 会依次跑各插件的 filterTransaction / appendTransaction。
 * 任何一个插件抛异常，整笔用户事务都会被丢弃——编辑器把旧内容原样渲染回去，
 * 用户看到的就是「刚删掉的正文立刻又回来了」。
 *
 * 这里把 `EditorState.prototype.applyTransaction` 包一层：一旦插件抛错，
 * 就退回到「只应用根事务」的路径，保证用户的输入 / 删除仍然落地，
 * 只是这一轮的派生维护（补 ID、重编号之类）被跳过。
 */
export function installTransactionFallback(): void {
  if (fallbackInstalled) return
  const proto = EditorState.prototype as
    | { applyTransaction?: (tr: unknown) => unknown; applyInner?: (tr: unknown) => unknown }
    | undefined
  if (!proto || typeof proto.applyTransaction !== 'function') return
  const original = proto.applyTransaction
  proto.applyTransaction = function patchedApplyTransaction(this: unknown, rootTr: unknown) {
    try {
      return original.call(this, rootTr)
    } catch (err) {
      console.error('[rte] 事务应用失败，已降级为只应用根事务（用户编辑不丢）', err)
      const applyInner = (this as { applyInner?: (tr: unknown) => unknown }).applyInner
      if (typeof applyInner !== 'function') throw err
      return { state: applyInner.call(this, rootTr), transactions: [rootTr] }
    }
  }
  fallbackInstalled = true
}
