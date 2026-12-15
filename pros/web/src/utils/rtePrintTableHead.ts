import { Plugin, PluginKey } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { inlineMaintenanceSkipped } from '../extensions/rteTypingFastPath'

const printHeadKey = new PluginKey<{ epoch: number }>('rtePrintTableHead')

function childByTag(parent: Element, tag: string, predicate?: (el: Element) => boolean): HTMLElement | null {
  for (const child of parent.children) {
    if (child.tagName !== tag) continue
    if (predicate && !predicate(child)) continue
    return child as HTMLElement
  }
  return null
}

/** 把第一行表头复制进 thead。屏幕上藏起来，打印时浏览器会在每页重复。 */
export function syncPrintTableHeads(root: ParentNode) {
  root.querySelectorAll('table').forEach((table) => {
    const tbody = childByTag(table, 'TBODY')
    const existing = childByTag(table, 'THEAD', (el) => el.classList.contains('rte-print-head'))
    const realHead = childByTag(table, 'THEAD', (el) => !el.classList.contains('rte-print-head'))
    const row = tbody ? childByTag(tbody, 'TR') : null
    const cells = row ? Array.from(row.children) : []
    const header = !realHead && cells.length > 0 && cells.every((cell) => cell.tagName === 'TH')
    const rowSpans = cells.some((cell) => (cell as HTMLTableCellElement).rowSpan > 1)
    if (!header || !row || !tbody || rowSpans) {
      existing?.remove()
      return
    }
    const thead = existing ?? document.createElement('thead')
    thead.className = 'rte-print-head'
    thead.setAttribute('aria-hidden', 'true')
    const clone = row.cloneNode(true) as HTMLElement
    clone.setAttribute('contenteditable', 'false')
    clone.querySelectorAll('[contenteditable]').forEach((el) => el.setAttribute('contenteditable', 'false'))
    thead.replaceChildren(clone)
    if (!existing) table.insertBefore(thead, tbody)
  })
}

export function createPrintTableHeadPlugin(): Plugin {
  return new Plugin({
    key: printHeadKey,
    state: {
      init: () => ({ epoch: 0 }),
      apply(tr, prev, _old, state) {
        // 正文打字不克隆表头。改到表格里才更新打印用的 thead。
        if (inlineMaintenanceSkipped(state, [tr], ['table'])) return prev
        return { epoch: prev.epoch + 1 }
      },
    },
    view(editorView: EditorView) {
      const paint = () => {
        if (!editorView.isDestroyed) syncPrintTableHeads(editorView.dom)
      }
      queueMicrotask(paint)
      let seen = 0
      return {
        update(view) {
          if (view.composing) return
          const epoch = printHeadKey.getState(view.state)?.epoch ?? 0
          if (epoch === seen) return
          seen = epoch
          paint()
        },
      }
    },
  })
}
