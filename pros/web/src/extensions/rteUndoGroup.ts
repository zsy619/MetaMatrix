import { Extension } from '@tiptap/core'
import { closeHistory, isHistoryTransaction } from '@tiptap/pm/history'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import type { Transaction } from '@tiptap/pm/state'
import { ReplaceAroundStep, ReplaceStep } from '@tiptap/pm/transform'
import { ySyncPluginKey } from '@tiptap/y-tiptap'
import { shouldCloseUndoGroup, type UndoTxnLike } from '../utils/rteUndoLabel'
import { stepIsInline } from './rteTypingFastPath'

/**
 * 撤销分组。
 *
 * 连续打字仍由 ProseMirror 按 500ms 并成一步。
 * 换行、改块类型、粘贴、删掉整块，要和前面的句子切开，
 * 撤销先撤这一下，不会把刚打的字一起带走。
 * 拖拽调比例、连续改字号自带 composition 标记，这里不切开。
 */

const undoGroupKey = new PluginKey<{ last: UndoTxnLike | null }>('rteUndoGroup')

function replaceOf(step: Transaction['steps'][number]): ReplaceStep | ReplaceAroundStep | null {
  if (step instanceof ReplaceStep || step instanceof ReplaceAroundStep) return step
  return null
}

export function describeUndoTransaction(tr: Transaction): UndoTxnLike {
  const meta: Record<string, unknown> = {}
  if (tr.getMeta('paste') || tr.getMeta('uiEvent') === 'paste') meta.paste = true
  let removedType: string | undefined
  let addedType: string | undefined
  let from: number | undefined
  let to: number | undefined
  let structural = false
  for (let index = 0; index < tr.steps.length; index += 1) {
    const step = tr.steps[index]
    const doc = tr.docs[index]
    if (!step || !doc) continue
    if (!stepIsInline(step, doc)) structural = true
    const replace = replaceOf(step)
    if (!replace) continue
    if (from == null) from = replace.from
    to = replace.to
    replace.slice.content.forEach((node) => {
      if (node.isBlock) addedType = node.type.name
    })
    if (replace.from === replace.to || replace.to > doc.content.size) continue
    const node = doc.nodeAt(replace.from)
    if (node?.isBlock) removedType = node.type.name
  }
  if (structural && addedType == null && removedType == null) {
    addedType = 'block'
    removedType = 'text'
  }
  return { docChanged: tr.docChanged, removedType, addedType, from, to, meta }
}

function skipGrouping(tr: Transaction): boolean {
  if (!tr.docChanged) return true
  if (tr.getMeta('addToHistory') === false) return true
  if (tr.getMeta('appendedTransaction')) return true
  if (isHistoryTransaction(tr)) return true
  const sync = tr.getMeta(ySyncPluginKey) as { isChangeOrigin?: boolean } | undefined
  if (sync?.isChangeOrigin) return true
  return false
}

export const RteUndoGroup = Extension.create({
  name: 'rteUndoGroup',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: undoGroupKey,
        state: {
          init: () => ({ last: null as UndoTxnLike | null }),
          apply(tr, prev) {
            if (skipGrouping(tr)) return prev
            return { last: describeUndoTransaction(tr) }
          },
        },
        filterTransaction(tr, state) {
          if (skipGrouping(tr)) return true
          // 输入法上屏和拖拽手势已经把自己收成一步，不能再拆开。
          if (tr.getMeta('composition') != null) return true
          const prev = undoGroupKey.getState(state)?.last ?? null
          if (shouldCloseUndoGroup(prev, describeUndoTransaction(tr))) closeHistory(tr)
          return true
        },
      }),
    ]
  },
})
