import type { Editor } from '@tiptap/core'
import type { Mark, Node as PmNode } from '@tiptap/pm/model'
import type { Transaction } from '@tiptap/pm/state'
import { TextSelection } from '@tiptap/pm/state'
import { scrollWithinContainer } from './rteScrollWithin'

export type RteFindMatch = { from: number; to: number; groups?: string[] }

/** 正则替换里的 $1、$2 和 $&。普通查找不展开。 */
export function expandFindReplacement(template: string, groups?: readonly string[]): string {
  if (!groups || !template.includes('$')) return template
  return template.replace(/\$\$|\$&|\$(\d{1,2})/g, (all, index: string | undefined) => {
    if (all === '$$') return '$'
    if (all === '$&') return groups[0] ?? ''
    return groups[Number(index)] ?? ''
  })
}

export type RteFindScope = 'all' | 'heading' | 'table' | 'code' | 'caption'

/** 把匹配限制在标题、表格或代码块里。 */
export function filterFindMatches(
  doc: PmNode,
  matches: readonly RteFindMatch[],
  scope: RteFindScope = 'all',
): RteFindMatch[] {
  if (scope === 'all') return [...matches]
  return matches.filter((match) => {
    const $pos = doc.resolve(Math.min(match.from, doc.content.size))
    for (let depth = $pos.depth; depth > 0; depth -= 1) {
      const name = $pos.node(depth).type.name
      if (scope === 'heading' && name === 'heading') return true
      if (scope === 'table' && (name === 'table' || name === 'tableCell' || name === 'tableHeader')) return true
      if (scope === 'code' && name === 'codeBlock') return true
    }
    if (scope === 'caption' && doc.nodeAt(match.from)?.type.name === 'image') return true
    return false
  })
}

/** 单词字符。用于「全字匹配」判断。 */
function isWordChar(ch: string | undefined): boolean {
  if (!ch) return false
  return /[0-9A-Za-z\u00C0-\u024F\u4e00-\u9fff]/.test(ch)
}

/** 查找选项。regex 为真时 query 按正则解释。 */
export type RteFindOptions = {
  caseSensitive?: boolean
  wholeWord?: boolean
  /** 按正则解释查询串 */
  regex?: boolean
  /** 正则的多行模式 */
  multiline?: boolean
  /** 全角和半角英数字视为相同。正则查找不用这一项。 */
  foldWidth?: boolean
}

function foldWidthChar(ch: string): string {
  if (ch === '\u3000') return ' '
  const code = ch.charCodeAt(0)
  if (code >= 0xff01 && code <= 0xff5e) return String.fromCharCode(code - 0xfee0)
  return ch
}

function foldWidthText(text: string): string {
  return Array.from(text, foldWidthChar).join('')
}

/**
 * 在文档文本节点内收集查询串的全部匹配（按节点内字面量搜索，不跨节点）。
 * opts.regex 为真时按正则匹配：先在每个块级容器（段落、标题、列表项、单元格）
 * 内把文本节点拼起来跑正则，因此 '标\s*题' 这类跨空白写法能命中。
 */
export function collectFindMatches(
  doc: PmNode,
  query: string,
  opts?: RteFindOptions,
): RteFindMatch[] {
  const qRaw = String(query ?? '')
  if (!qRaw) return []
  const caseSensitive = Boolean(opts?.caseSensitive)
  const wholeWord = Boolean(opts?.wholeWord)
  if (opts?.regex) {
    return collectRegexMatches(doc, qRaw, caseSensitive, wholeWord, Boolean(opts.multiline))
  }
  const foldWidth = Boolean(opts?.foldWidth)
  const qFolded = foldWidth ? foldWidthText(qRaw) : qRaw
  const q = caseSensitive ? qFolded : qFolded.toLowerCase()
  const matches: RteFindMatch[] = []
  doc.descendants((node, pos) => {
    if (!node.isText || !node.text) return
    const rawText = foldWidth ? foldWidthText(node.text) : node.text
    const text = caseSensitive ? rawText : rawText.toLowerCase()
    let idx = 0
    while (idx < text.length) {
      const found = text.indexOf(q, idx)
      if (found < 0) break
      const from = pos + found
      const to = pos + found + q.length
      if (wholeWord) {
        const before = found > 0 ? rawText[found - 1] : ''
        const after = found + q.length < rawText.length ? rawText[found + q.length] : ''
        if (isWordChar(before) || isWordChar(after)) {
          idx = found + Math.max(1, q.length)
          continue
        }
      }
      matches.push({ from, to })
      idx = found + Math.max(1, q.length)
    }
  })
  doc.descendants((node, pos) => {
    if (node.type.name !== 'image') return
    const caption = foldWidth ? foldWidthText(String(node.attrs.caption || '')) : String(node.attrs.caption || '')
    if (!caption) return
    const hay = caseSensitive ? caption : caption.toLowerCase()
    let at = 0
    while (at < hay.length) {
      const found = hay.indexOf(q, at)
      if (found < 0) break
      matches.push({ from: pos, to: pos + node.nodeSize })
      at = found + Math.max(1, q.length)
    }
  })
  return matches
}

/** 可以把文本拼起来的块级容器。 */
const BLOCK_CONTAINER_NAMES = new Set([
  'paragraph',
  'heading',
  'listItem',
  'tableCell',
  'tableHeader',
  'blockquote',
  'codeBlock',
  'taskItem',
])

/** 正则查找：在每个块级容器内拼接文本跑正则，再把命中映射回文档位置。 */
function collectRegexMatches(
  doc: PmNode,
  pattern: string,
  caseSensitive: boolean,
  wholeWord: boolean,
  multiline: boolean,
): RteFindMatch[] {
  let re: RegExp
  try {
    const flags = `g${caseSensitive ? '' : 'i'}${multiline ? 'm' : ''}`
    re = new RegExp(pattern, flags)
  } catch {
    // 非法正则不报错，直接没有匹配
    return []
  }
  const matches: RteFindMatch[] = []
  doc.descendants((container, containerPos) => {
    if (!BLOCK_CONTAINER_NAMES.has(container.type.name)) return
    // 收集容器内按顺序排列的文本节点，以及它们在文档中的绝对起点
    const parts: Array<{ text: string; start: number }> = []
    container.descendants((node, pos) => {
      if (!node.isText || !node.text) return
      // descendants 的 pos 相对容器内容起点，容器内容在文档中的起点是 containerPos + 1
      parts.push({ text: node.text, start: containerPos + 1 + pos })
    })
    if (!parts.length) return
    const joined = parts.map((p) => p.text).join('')
    if (!joined) return
    // 每个字符在拼接串里的偏移 -> 所属文本节点与节点内偏移
    const ownerOf = (offset: number): { part: (typeof parts)[number]; inner: number } | null => {
      let acc = 0
      for (const part of parts) {
        const end = acc + part.text.length
        if (offset >= acc && offset < end) return { part, inner: offset - acc }
        acc = end
      }
      return null
    }
    re.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = re.exec(joined)) !== null) {
      if (m[0].length === 0) {
        re.lastIndex += 1
        continue
      }
      const startOwner = ownerOf(m.index)
      const endOwner = ownerOf(m.index + m[0].length - 1)
      if (wholeWord) {
        const before = m.index > 0 ? joined[m.index - 1] : ''
        const after = joined[m.index + m[0].length] ?? ''
        if (isWordChar(before) || isWordChar(after)) {
          re.lastIndex = m.index + Math.max(1, m[0].length)
          continue
        }
      }
      // 只接受落在同一个文本节点内的匹配：替换时不会跨节点
      if (startOwner && endOwner && startOwner.part === endOwner.part) {
        const from = startOwner.part.start + startOwner.inner
        const to = from + m[0].length
        matches.push({ from, to, groups: [m[0], ...m.slice(1)] })
      }
      re.lastIndex = m.index + Math.max(1, m[0].length)
    }
  })
  matches.sort((a, b) => a.from - b.from)
  return matches
}

/** 从当前选区附近选择下一个匹配（含循环） */
export function pickNextMatchIndex(
  matches: RteFindMatch[],
  fromPos: number,
  direction: 1 | -1 = 1,
): number {
  if (!matches.length) return -1
  if (direction === 1) {
    const i = matches.findIndex((m) => m.from >= fromPos)
    return i >= 0 ? i : 0
  }
  for (let i = matches.length - 1; i >= 0; i--) {
    if (matches[i].to <= fromPos) return i
  }
  return matches.length - 1
}


/** 查找框还开着、焦点也在框里时，不要把焦点抢回正文，否则下一键会打进文档。 */
function focusEditorUnlessFindDialog(view: Editor['view']) {
  const active = typeof document === 'undefined' ? null : document.activeElement
  if (active instanceof HTMLElement && active.closest('.rte-find-dialog')) return
  view.focus()
}


/** 只把查找命中滚进正文自己的滚动容器，避免带动外层页面。 */
function scrollFindPosIntoView(view: Editor['view'], pos: number) {
  try {
    const dom = view.domAtPos(pos).node
    const el = dom instanceof HTMLElement ? dom : dom.parentElement
    scrollWithinContainer(el, 'center', 'smooth')
  } catch {
    /* 位置失效时不滚动 */
  }
}

export function selectFindMatch(editor: Editor, match: RteFindMatch): boolean {
  const { state, view } = editor
  const $from = state.doc.resolve(match.from)
  const $to = state.doc.resolve(match.to)
  const tr = state.tr.setSelection(TextSelection.between($from, $to))
  view.dispatch(tr)
  scrollFindPosIntoView(view, match.from)
  focusEditorUnlessFindDialog(view)
  return true
}

function marksInRange(doc: PmNode, from: number, to: number): readonly Mark[] {
  let marks: readonly Mark[] = []
  doc.nodesBetween(from, to, (node) => {
    if (marks.length || !node.isText) return
    marks = node.marks
  })
  return marks
}

/** 替换这段文字，并留下原来的加粗、链接等标记。 */
function replaceKeepingMarks(
  tr: Transaction,
  from: number,
  to: number,
  replacement: string,
  groups?: readonly string[],
): Transaction {
  const text = expandFindReplacement(replacement, groups)
  const marks = marksInRange(tr.doc, from, to)
  if (!text) return tr.delete(from, to)
  return tr.replaceWith(from, to, tr.doc.type.schema.text(text, marks))
}

/** 替换当前选中匹配；若选区恰好等于该匹配则替换，否则先选中再替换 */
export function replaceFindMatch(
  editor: Editor,
  match: RteFindMatch,
  replacement: string,
): boolean {
  const { state, view } = editor
  const tr = replaceKeepingMarks(state.tr, match.from, match.to, replacement, match.groups)
  view.dispatch(tr)
  scrollFindPosIntoView(view, match.from)
  focusEditorUnlessFindDialog(view)
  return true
}

/** 自后向前全部替换，避免偏移错位 */
export function replaceAllFindMatches(
  editor: Editor,
  matches: RteFindMatch[],
  replacement: string,
): number {
  if (!matches.length) return 0
  const { state, view } = editor
  let tr = state.tr
  for (let i = matches.length - 1; i >= 0; i--) {
    const m = matches[i]
    if (!m) continue
    tr = replaceKeepingMarks(tr, m.from, m.to, replacement, m.groups)
  }
  view.dispatch(tr)
  const first = matches[0]
  if (first) scrollFindPosIntoView(view, Math.min(first.from, tr.doc.content.size))
  focusEditorUnlessFindDialog(view)
  return matches.length
}
