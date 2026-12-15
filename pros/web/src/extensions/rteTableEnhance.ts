/**
 * 表格增强：列宽持久化、排序、筛选、数据校验、单元格多段落。
 *
 * 一条原则：**排序和筛选是「视图态」，不写文档**。
 * 条件与方向都存在插件 state 里，文档保存出去仍然是作者排好的顺序；
 * 否则一次临时排序就会污染协同、导出和版本对比。
 *
 * 行重排需要动 DOM 行顺序（ProseMirror 的装饰做不到换序），
 * 所以这里自带一个表格节点视图：它认得自己排过的顺序，
 * 并把这类 DOM 变动从 PM 的变更侦测里摘掉，免得被当成外部改动读回文档。
 */

import { Extension, type Editor } from '@tiptap/core'
import { Plugin, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { EditorView } from '@tiptap/pm/view'
import type { Node as PmNode } from '@tiptap/pm/model'
import { nodeAtSafe } from '../utils/rtePmSafe'
import {
  cellAtColumn,
  collectCells,
  collectTables,
  emptyEnhanceState,
  headerRowCount,
  isCellNode,
  tableEnhanceKey,
  type TableEnhanceMeta,
  type TableEnhanceState,
  type TableEntry,
  type TableSortState,
} from '../utils/rteTableCore'
import { rowMatchesFilter } from '../utils/rteTableFilter'
import { sortedRowOrder } from '../utils/rteTableSort'
import { validateRows } from '../utils/rteTableValidate'
import { RteTableView } from './rteTableView'

const ENHANCE_MARK = 'data-rte-table-enhance'

function mapTablePositions<T>(record: Record<number, T>, tr: Transaction, doc: PmNode): Record<number, T> {
  const next: Record<number, T> = {}
  Object.keys(record).forEach((key) => {
    const pos = Number(key)
    const mapped = tr.mapping.map(pos)
    // 表格可能被删掉，映射后的位置不再是表格就丢掉这份状态。
    const node = nodeAtSafe(doc, mapped)
    if (!node || node.type.name !== 'table') return
    next[mapped] = record[pos]!
  })
  return next
}

function applyMeta(state: TableEnhanceState, meta: TableEnhanceMeta | undefined): void {
  if (!meta) return
  if (meta.type === 'sort') {
    if (meta.dir) state.sort[meta.pos] = { colIndex: meta.colIndex, dir: meta.dir }
    else delete state.sort[meta.pos]
    return
  }
  if (meta.type === 'filter') {
    if (meta.conditions.length) state.filter[meta.pos] = meta.conditions
    else delete state.filter[meta.pos]
    return
  }
  if (meta.type === 'rules') {
    if (meta.rules.length) state.rules[meta.pos] = meta.rules
    else delete state.rules[meta.pos]
    return
  }
  delete state.sort[meta.pos]
  delete state.filter[meta.pos]
  delete state.rules[meta.pos]
}

function createSortIndicator(dir: 'asc' | 'desc'): HTMLElement {
  const el = document.createElement('span')
  el.setAttribute('contenteditable', 'false')
  el.style.cssText =
    'display:inline-block;margin-left:4px;font-size:10px;line-height:1;color:var(--tg-blue);pointer-events:none;vertical-align:middle;'
  el.textContent = dir === 'asc' ? '▲' : '▼'
  return el
}

function createFilterBar(shown: number, total: number, onClear: () => void): HTMLElement {
  const bar = document.createElement('div')
  bar.setAttribute('contenteditable', 'false')
  bar.style.cssText =
    'display:flex;align-items:center;gap:8px;margin:0 0 8px;padding:6px 12px;border-radius:12px;' +
    'background:var(--tg-blue-soft);color:var(--tg-text);font-size:13px;line-height:20px;'
  const text = document.createElement('span')
  text.textContent = `已筛选 ${shown} / ${total} 行`
  const clear = document.createElement('button')
  clear.type = 'button'
  clear.textContent = '清除筛选'
  clear.style.cssText =
    'border:0;background:transparent;color:var(--tg-blue);font-size:13px;cursor:pointer;' +
    'padding:2px 8px;border-radius:8px;transition:background-color var(--tg-dur) var(--tg-ease);'
  clear.addEventListener('mousedown', (event) => {
    // 不让这个按钮抢走编辑器的选区，否则点一下表格里的光标就跳了。
    event.preventDefault()
    onClear()
  })
  bar.appendChild(text)
  bar.appendChild(clear)
  return bar
}

function buildDecorations(state: EditorState, onClear: (pos: number) => void): DecorationSet {
  const enhance = tableEnhanceKey.getState(state)
  if (!enhance) return DecorationSet.empty
  const doc = state.doc
  const decorations: Decoration[] = []
  collectTables(doc).forEach((entry) => {
    const sort = enhance.sort[entry.pos]
    const conditions = enhance.filter[entry.pos]
    const rules = enhance.rules[entry.pos]
    const headerCount = headerRowCount(entry.rows.map((row) => row.node))
    const cells = collectCells(entry)

    if (conditions?.length) {
      entry.rows.forEach((row, index) => {
        if (index < headerCount) return
        if (rowMatchesFilter(row.node, conditions)) return
        decorations.push(
          Decoration.node(row.pos, row.pos + row.node.nodeSize, {
            style: 'display:none',
          }),
        )
      })
      const total = Math.max(0, entry.rows.length - headerCount)
      const shown = entry.rows.reduce((count, row, index) => {
        if (index < headerCount) return count
        return rowMatchesFilter(row.node, conditions) ? count + 1 : count
      }, 0)
      decorations.push(
        Decoration.widget(
          entry.pos,
          () => createFilterBar(shown, total, () => onClear(entry.pos)),
          // key 里带上计数：方向/数字变了必须重建，否则会留着上一次的 DOM。
          { side: -1, key: `table-filter-bar-${entry.pos}-${shown}-${total}` },
        ),
      )
    }

    if (rules?.length) {
      const rows = entry.rows.map((row) => row.node)
      const issues = validateRows(rows, rules, headerCount)
      issues.forEach((issue) => {
        const cell = cells.find(
          (item) => item.rowIndex === issue.row + headerCount && item.colIndex === issue.col,
        )
        if (!cell) return
        decorations.push(
          Decoration.node(cell.pos, cell.pos + cell.node.nodeSize, {
            style:
              'border-bottom:2px solid var(--tg-red);' +
              'background-color:color-mix(in srgb, var(--tg-red) 10%, var(--tg-surface));',
            title: issue.message,
          }),
        )
      })
    }

    if (sort?.dir) {
      const headerRow = entry.rows[0]
      if (headerRow) {
        const cell = cellAtColumn(headerRow.node, sort.colIndex)
        const target = cells.find(
          (item) => item.rowIndex === 0 && item.colIndex === sort.colIndex,
        )
        if (cell && target) {
          decorations.push(
            // 指示器放在表头格子的末尾：放在开头会把表头文字顶走，读起来别扭。
            Decoration.widget(target.pos + target.node.nodeSize - 1, () => createSortIndicator(sort.dir as 'asc' | 'desc'), {
              side: 1,
              // key 里带上方向：升序改降序时指示器要换成另一个箭头。
              key: `table-sort-${entry.pos}-${sort.colIndex}-${sort.dir}`,
            }),
          )
        }
      }
    }
  })
  return DecorationSet.create(doc, decorations)
}

/** 找到表格渲染出来的 tbody；没挂增强节点视图时返回 null（此时不做任何 DOM 改动）。 */
function findTableBody(view: EditorView, entry: TableEntry): HTMLElement | null {
  const dom = view.nodeDOM(entry.pos)
  if (!dom) return null
  let current: HTMLElement | null = dom instanceof HTMLElement ? dom : dom.parentElement
  const candidates: HTMLElement[] = []
  while (current) {
    if (current.getAttribute(ENHANCE_MARK) === '1') candidates.push(current)
    current = current.parentElement
  }
  const expected = entry.rows.length
  for (const candidate of candidates) {
    const body = candidate.querySelector(':scope > table > tbody')
    if (!body) continue
    if (body.children.length === expected) return body as HTMLElement
  }
  return null
}

function rowElementOf(node: Node | null): HTMLElement | null {
  let current: Node | null = node
  while (current) {
    if (current instanceof HTMLElement && current.tagName === 'TR') return current
    current = current.parentNode
  }
  return null
}

function reorderRows(body: HTMLElement, entry: TableEntry, sort: TableSortState): void {
  const selection = typeof document === 'undefined' ? null : document.getSelection()
  const caretRow = rowElementOf(selection?.anchorNode ?? null)
  const elements = new Map<PmNode, HTMLElement>()
  Array.from(body.children).forEach((child) => {
    const element = child as HTMLElement & { pmViewDesc?: { node?: PmNode } }
    const node = element.pmViewDesc?.node
    if (node) elements.set(node, element)
  })
  if (elements.size !== entry.rows.length) return
  const order = sortedRowOrder(entry.table, sort.colIndex, sort.dir)
  order.forEach((row) => {
    const element = elements.get(row)
    if (element) body.appendChild(element)
  })
  // 行节点没换，只是 DOM 顺序变了。光标若被浏览器带到另一行，拉回原来那一行。
  if (!caretRow || !selection || !caretRow.isConnected || caretRow.contains(selection.anchorNode)) return
  const range = document.createRange()
  range.selectNodeContents(caretRow)
  range.collapse(true)
  selection.removeAllRanges()
  selection.addRange(range)
}

/** 把视图态排序落到 DOM 行顺序上。文档不动。 */
export function applyTableSortToDom(view: EditorView): void {
  const enhance = tableEnhanceKey.getState(view.state)
  if (!enhance) return
  // 没开排序时不必把每张表都找出来。正文打字不会改变行序。
  if (!Object.keys(enhance.sort).length) return
  collectTables(view.state.doc).forEach((entry) => {
    const sort = enhance.sort[entry.pos]
    if (!sort?.dir) return
    const body = findTableBody(view, entry)
    if (!body) return
    reorderRows(body, entry, sort)
  })
}

/**
 * 表格节点视图：认下「这一行的 DOM 顺序是我排的」。
 *
 * PM 的变更侦测会把 tbody 下的行增删当成外部改动读回文档，
 * 而排序正是我们自己动的 DOM，所以这里把这类变动摘掉。
 */
export class RteTableEnhanceView extends RteTableView {
  constructor(
    node: PmNode,
    cellMinWidth: number,
    view?: EditorView,
    HTMLAttributes: Record<string, unknown> = {},
  ) {
    super(node, cellMinWidth, view, HTMLAttributes)
    this.dom.setAttribute(ENHANCE_MARK, '1')
  }

  ignoreMutation(mutation: MutationRecord | { type: 'selection' }): boolean {
    if (mutation.type === 'childList' && mutation.target === this.contentDOM) return true
    return super.ignoreMutation(mutation as never)
  }
}

export function createTableEnhancePlugin(editor: Editor): Plugin<TableEnhanceState> {
  // 只清筛选，不动排序和校验：这两个是各自独立的视图态。
  const clearFilter = (pos: number) => {
    editor.view.dispatch(
      editor.view.state.tr.setMeta(tableEnhanceKey, { type: 'filter', pos, conditions: [] }),
    )
  }
  return new Plugin<TableEnhanceState>({
    key: tableEnhanceKey,
    state: {
      init: () => emptyEnhanceState(),
      apply: (tr, prev, _oldState, newState) => {
        const next: TableEnhanceState = {
          sort: mapTablePositions(prev.sort, tr, newState.doc),
          filter: mapTablePositions(prev.filter, tr, newState.doc),
          rules: mapTablePositions(prev.rules, tr, newState.doc),
        }
        applyMeta(next, tr.getMeta(tableEnhanceKey) as TableEnhanceMeta | undefined)
        return next
      },
    },
    props: {
      decorations: (state) => {
        // 没有启用表格增强（排序 / 筛选 / 校验都没开）时不扫全篇。
        //
        // 早前这里每次 state 变化都 collectTables(doc) 全篇 descendants 一遍，
        // 而绝大多数文档根本没开表格增强——等于每次按键白扫一遍全文。
        const enhance = tableEnhanceKey.getState(state)
        if (!enhance) return DecorationSet.empty
        const active = Object.keys(enhance.sort || {}).length > 0
          || Object.keys(enhance.filter || {}).length > 0
          || Object.keys(enhance.rules || {}).length > 0
        if (!active) return DecorationSet.empty
        return buildDecorations(state, clearFilter)
      },
      handleKeyDown: (view, event) => {
        // 单元格里按回车要换段落，不能把表格行拆了。
        if (event.key !== 'Enter') return false
        if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return false
        const { $from } = view.state.selection
        let inCell = false
        for (let depth = $from.depth; depth > 0; depth -= 1) {
          if (isCellNode($from.node(depth))) {
            inCell = true
            break
          }
        }
        if (!inCell) return false
        if ($from.parent.type.name !== 'paragraph') return false
        event.preventDefault()
        const tr = view.state.tr.split($from.pos)
        const $after = tr.doc.resolve(Math.min($from.pos + 1, tr.doc.content.size))
        tr.setSelection(TextSelection.near($after))
        view.dispatch(tr)
        return true
      },
    },
    view: () => ({
      update: (view) => {
        applyTableSortToDom(view)
      },
    }),
  })
}

export const RteTableEnhance = Extension.create({
  name: 'rteTableEnhance',
  // 排序/筛选/校验要抢在表格自己的键盘处理之前，所以优先级抬高。
  priority: 500,
  addProseMirrorPlugins() {
    return [createTableEnhancePlugin(this.editor)]
  },
})
