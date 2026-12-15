import { TableCell } from '@tiptap/extension-table-cell'
import { TableHeader } from '@tiptap/extension-table-header'
import { mergeAttributes } from '@tiptap/core'
import { Plugin } from '@tiptap/pm/state'
import {
  compositionMutationBlocked,
  inlineEditHitsParent,
  transactionsAreInlineOnly,
} from './rteTypingFastPath'
import { editedRanges, formulaFollowTransaction, formulaRecalcTransaction, TABLE_FORMULA_RECALC, TABLE_STRUCTURE } from '../utils/rteTableFormulaOps'
import { createPrintTableHeadPlugin } from '../utils/rtePrintTableHead'
import { cellWidthStyle } from '../utils/rteTableWidth'
import { createTableCrosshairPlugin } from './rteTableCrosshair'

/** 引用格一改，已保存的公式立刻重算，不必再点「应用」。 */
export function createTableFormulaPlugin(): Plugin {
  return new Plugin({
    appendTransaction(transactions, oldState, state) {
      if (compositionMutationBlocked(state, transactions)) return null
      if (!transactions.some((tr) => tr.docChanged)) return null
      if (transactions.some((tr) => tr.getMeta(TABLE_FORMULA_RECALC))) return null
      // 撤销和重做会把公式原文一并还原，不能再按结构改一遍。
      if (transactions.some((tr) => tr.getMeta('history$'))) return null
      // 段落里打字不会改公式，不必把每张表都扫一遍。
      // 格子里打字只重算结果；插行、删列才让公式地址跟着走。
      if (transactionsAreInlineOnly(transactions)) {
        if (!inlineEditHitsParent(transactions, ['table'])) return null
        return formulaRecalcTransaction(state, editedRanges(transactions))
      }
      if (transactions.some((tr) => tr.getMeta(TABLE_STRUCTURE))) {
        return formulaRecalcTransaction(state, [])
      }
      return formulaFollowTransaction(oldState, state, transactions)
        ?? formulaRecalcTransaction(state, editedRanges(transactions))
    },
    view(editorView) {
      queueMicrotask(() => {
        if (editorView.isDestroyed) return
        const tr = formulaRecalcTransaction(editorView.state, [])
        if (tr) editorView.dispatch(tr)
      })
      return {}
    },
  })
}

function parseStyleColor(el: HTMLElement, prop: 'backgroundColor' | 'borderColor') {
  const inline = el.style?.[prop]
  if (inline) return inline
  if (prop === 'backgroundColor') {
    return el.getAttribute('data-bg') || el.getAttribute('bgcolor') || null
  }
  return el.getAttribute('data-border-color') || null
}

function buildCellStyle(attrs: {
  backgroundColor?: string | null
  borderColor?: string | null
  borderStyle?: string | null
  verticalAlign?: string | null
}) {
  const parts: string[] = []
  if (attrs.backgroundColor) parts.push(`background-color: ${attrs.backgroundColor}`)
  if (attrs.borderColor) parts.push(`border-color: ${attrs.borderColor}`)
  if (attrs.borderStyle) parts.push(`border-style: ${attrs.borderStyle}`)
  if (attrs.verticalAlign) parts.push(`vertical-align: ${attrs.verticalAlign}`)
  return parts.length ? parts.join('; ') : null
}

const extraCellAttrs = {
  backgroundColor: {
    default: null as string | null,
    parseHTML: (el: HTMLElement) => parseStyleColor(el, 'backgroundColor'),
    renderHTML: () => ({}),
  },
  borderColor: {
    default: null as string | null,
    parseHTML: (el: HTMLElement) => parseStyleColor(el, 'borderColor'),
    renderHTML: () => ({}),
  },
  borderStyle: {
    default: null as string | null,
    parseHTML: (el: HTMLElement) =>
      el.getAttribute('data-border-style') || el.style?.borderStyle || null,
    renderHTML: () => ({}),
  },
  verticalAlign: {
    default: null as string | null,
    parseHTML: (el: HTMLElement) =>
      el.getAttribute('data-valign') || el.style?.verticalAlign || null,
    renderHTML: () => ({}),
  },
  /** 单元格公式原文。算完后单元格显示结果，公式存在这里，可再次计算。 */
  formula: {
    default: null as string | null,
    parseHTML: (el: HTMLElement) => el.getAttribute('data-formula') || null,
    // 注意：属性的 renderHTML 决定该属性是否进入 HTMLAttributes；
    // 返回 {} 会让属性被丢弃（HTML 里就没有 data-formula 了）。
    renderHTML: (attrs: Record<string, any>) =>
      attrs.formula ? { 'data-formula': String(attrs.formula) } : {},
  },
}

function renderCellHTML(
  tag: 'td' | 'th',
  HTMLAttributes: Record<string, unknown>,
  optionsHTMLAttributes: Record<string, unknown>,
) {
  const backgroundColor = (HTMLAttributes.backgroundColor as string) || null
  const borderColor = (HTMLAttributes.borderColor as string) || null
  const borderStyle = (HTMLAttributes.borderStyle as string) || null
  const verticalAlign = (HTMLAttributes.verticalAlign as string) || null
  const formula = (HTMLAttributes.formula as string) || null
  const colwidth = HTMLAttributes.colwidth
  const {
    backgroundColor: _bg,
    borderColor: _bc,
    borderStyle: _bs,
    verticalAlign: _va,
    formula: _formula,
    colwidth: _cw,
    style: prevStyle,
    ...rest
  } = HTMLAttributes as Record<string, unknown> & {
    backgroundColor?: string
    borderColor?: string
    borderStyle?: string
    verticalAlign?: string
    formula?: string
    colwidth?: unknown
    style?: string
  }
  const style = buildCellStyle({ backgroundColor, borderColor, borderStyle, verticalAlign })
  const attrs: Record<string, unknown> = { ...rest }
  if (Array.isArray(colwidth) && colwidth.length) attrs.colwidth = colwidth.join(',')
  else if (typeof colwidth === 'string' && colwidth) attrs.colwidth = colwidth
  if (backgroundColor) attrs['data-bg'] = backgroundColor
  if (borderColor) attrs['data-border-color'] = borderColor
  if (borderStyle) attrs['data-border-style'] = borderStyle
  if (verticalAlign) attrs['data-valign'] = verticalAlign
  if (formula) attrs['data-formula'] = formula
  // 列宽要跟着 HTML 一起走：只存 colwidth 属性的话，换个阅读器打开就丢宽度了。
  const widthStyle = cellWidthStyle(colwidth)
  const mergedStyle = [prevStyle, style, widthStyle].filter(Boolean).join('; ')
  if (mergedStyle) attrs.style = mergedStyle
  return [tag, mergeAttributes(optionsHTMLAttributes, attrs), 0] as const
}

/** 表格单元格：背景色 / 边框色 / 边框样式 / 垂直对齐 */
export const RteTableCell = TableCell.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      ...extraCellAttrs,
    }
  },
  renderHTML({ HTMLAttributes, node }) {
    return renderCellHTML(
      'td',
      { ...HTMLAttributes, ...(node?.attrs as Record<string, unknown> | undefined) },
      this.options.HTMLAttributes,
    ) as any
  },
  addProseMirrorPlugins() {
    return [...(this.parent?.() || []), createTableFormulaPlugin(), createPrintTableHeadPlugin(), createTableCrosshairPlugin()]
  },
})

export const RteTableHeader = TableHeader.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      ...extraCellAttrs,
    }
  },
  renderHTML({ HTMLAttributes, node }) {
    return renderCellHTML(
      'th',
      { ...HTMLAttributes, ...(node?.attrs as Record<string, unknown> | undefined) },
      this.options.HTMLAttributes,
    ) as any
  },
})

export const TABLE_CELL_BG_PRESETS = [
  { label: '无', value: '' },
  { label: '浅灰', value: '#f3f4f6' },
  { label: '浅蓝', value: '#eff6ff' },
  { label: '浅绿', value: '#ecfdf5' },
  { label: '浅黄', value: '#fefce8' },
  { label: '浅橙', value: '#fff7ed' },
  { label: '浅红', value: '#fef2f2' },
  { label: '白', value: '#ffffff' },
]

export const TABLE_BORDER_STYLE_PRESETS = [
  { label: '实线', value: 'solid' },
  { label: '虚线', value: 'dashed' },
  { label: '点线', value: 'dotted' },
  { label: '双线', value: 'double' },
  { label: '无边框', value: 'none' },
]
