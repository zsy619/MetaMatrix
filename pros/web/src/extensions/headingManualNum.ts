import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { inlineEditHitsParent, transactionsAreInlineOnly } from './rteTypingFastPath'

/** 标题文字自己已经带了「1.」或「1.2」时，不再叠一层自动编号。 */
export function headingHasManualNumber(text: string): boolean {
  return /^(\d+(?:\.\d+)*)(?:[.、]\s*|\s+)/.test(text.trim())
}

const headingManualNumKey = new PluginKey<DecorationSet>('headingManualNum')

function manualNumDecorations(doc: import('@tiptap/pm/model').Node): DecorationSet {
  const marks: Decoration[] = []
  doc.descendants((node, pos) => {
    if (node.type.name !== 'heading') return
    if (!headingHasManualNumber(node.textContent)) return
    marks.push(Decoration.node(pos, pos + node.nodeSize, { 'data-manual-num': '1' }))
  })
  return DecorationSet.create(doc, marks)
}

export const HeadingManualNum = Extension.create({
  name: 'headingManualNum',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: headingManualNumKey,
        state: {
          init: (_config, state) => manualNumDecorations(state.doc),
          apply(tr, old, _prev, next) {
            if (!tr.docChanged) return old
            // 正文里打字不重扫标题。改到标题上、或块结构变了，才整篇重建。
            const inline = transactionsAreInlineOnly([tr])
            if (inline && !inlineEditHitsParent([tr], ['heading'])) return old.map(tr.mapping, tr.doc)
            return manualNumDecorations(next.doc)
          },
        },
        props: {
          decorations(state) {
            return headingManualNumKey.getState(state) || null
          },
        },
      }),
    ]
  },
})
