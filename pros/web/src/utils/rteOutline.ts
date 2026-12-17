import { scrollWithinContainer } from './rteScrollWithin'
import type { Editor } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import { BLOCK_IDENTITY_ATTR } from '../extensions/blockIdentity'

export type OutlineHeading = {
  level: number
  text: string
  blockId?: string
  htmlId?: string
}

const HEADING_RE = /<h([1-6])([^>]*)>([\s\S]*?)<\/h\1>/gi

function attrValue(attrs: string, name: string): string {
  const match = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(attrs)
  return (match?.[1] || match?.[2] || match?.[3] || '').trim()
}

function stripTags(raw: string): string {
  return raw.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim()
}

/** 从 HTML 抽 h1–h6，带上 data-block-id / id，供大纲跳转。 */
export function outlineFromHTML(html: string): OutlineHeading[] {
  const out: OutlineHeading[] = []
  const source = String(html || '')
  HEADING_RE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = HEADING_RE.exec(source))) {
    const text = stripTags(match[3] || '')
    if (!text) continue
    const attrs = match[2] || ''
    const blockId = attrValue(attrs, 'data-block-id')
    const htmlId = attrValue(attrs, 'id')
    out.push({
      level: Number(match[1]) || 1,
      text,
      ...(blockId ? { blockId } : {}),
      ...(htmlId ? { htmlId } : {}),
    })
  }
  return out
}

/** 从 ProseMirror 文档抽标题（含块身份）。 */
export function outlineFromPmDoc(doc: PmNode): OutlineHeading[] {
  const out: OutlineHeading[] = []
  doc.descendants((node) => {
    if (node.type.name !== 'heading') return
    const text = node.textContent.trim()
    if (!text) return
    const blockId = String(node.attrs[BLOCK_IDENTITY_ATTR] || '').trim()
    const htmlId = String(node.attrs.id || '').trim()
    out.push({
      level: Number(node.attrs.level) || 1,
      text: text.slice(0, 200),
      ...(blockId ? { blockId } : {}),
      ...(htmlId ? { htmlId } : {}),
    })
  })
  return out
}

export function sameOutline(a: OutlineHeading[], b: OutlineHeading[]): boolean {
  return (
    a.length === b.length &&
    a.every(
      (item, index) =>
        item.level === b[index]?.level &&
        item.text === b[index]?.text &&
        (item.blockId || '') === (b[index]?.blockId || '') &&
        (item.htmlId || '') === (b[index]?.htmlId || ''),
    )
  )
}

/** 在已渲染的编辑器根节点里找到对应标题元素。优先块身份，其次 html id，再按层级+文本。 */
export function findOutlineElement(root: ParentNode, heading: OutlineHeading): HTMLElement | null {
  if (heading.blockId) {
    const el = root.querySelector(`[data-block-id="${cssAttr(heading.blockId)}"]`)
    if (el instanceof HTMLElement) return el
  }
  if (heading.htmlId) {
    const el = root.querySelector(`#${cssIdent(heading.htmlId)}`)
    if (el instanceof HTMLElement) return el
  }
  const all = root.querySelectorAll(`h${heading.level}`)
  for (const el of all) {
    if (el instanceof HTMLElement && el.textContent?.trim() === heading.text) return el
  }
  return null
}

function cssAttr(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}

function cssIdent(value: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') return CSS.escape(value)
  return value.replace(/[^a-zA-Z0-9_-]/g, '\\$&')
}

/**
 * 选出「光标当前所在章节」对应的大纲序号。
 *
 * 入参都是序号（不是 DOM），所以这段纯逻辑可以脱离浏览器做单测：
 *   - `headingIndexes`：每个标题在正文块序列中的位置（升序）；
 *   - `caretBlockIndex`：光标所在块在正文块序列中的位置。
 *
 * 规则：取**最后一个位置 ≤ 光标位置**的标题；
 * 光标在第一个标题之前时返回 -1（没有任何标题处于激活态）。
 */
export function activeOutlineIndex(headingIndexes: number[], caretBlockIndex: number): number {
  if (!headingIndexes.length || caretBlockIndex < 0) return -1
  let active = -1
  for (let index = 0; index < headingIndexes.length; index += 1) {
    const position = headingIndexes[index]!
    if (position <= caretBlockIndex) active = index
    else break
  }
  return active
}

/** 把光标移到标题并滚入视野。找不到时返回 false。 */
export function selectOutlineHeading(editor: Editor, heading: OutlineHeading): boolean {
  let found: number | null = null
  const wantHtmlId = String(heading.htmlId || '').trim()
  editor.state.doc.descendants((node, pos) => {
    if (found != null || node.type.name !== 'heading') return
    const blockId = String(node.attrs[BLOCK_IDENTITY_ATTR] || '').trim()
    if (heading.blockId && blockId && blockId === heading.blockId) {
      found = pos
      return false
    }
  })
  if (found == null && wantHtmlId) {
    editor.state.doc.descendants((node, pos) => {
      if (found != null || node.type.name !== 'heading') return
      const htmlId = String(node.attrs.id || '').trim()
      if (htmlId && htmlId === wantHtmlId) {
        found = pos
        return false
      }
    })
  }
  if (found == null) {
    editor.state.doc.descendants((node, pos) => {
      if (found != null || node.type.name !== 'heading') return
      const level = Number(node.attrs.level) || 1
      const text = node.textContent.trim()
      if (text === heading.text && level === heading.level) {
        found = pos
        return false
      }
    })
  }
  if (found == null) return false
  const ok = editor.chain().focus().setTextSelection(found + 1).run()
  const dom = editor.view.nodeDOM(found)
  const el = dom instanceof HTMLElement ? dom : dom instanceof Node ? dom.parentElement : null
  scrollWithinContainer(el, 'start', 'smooth')
  return ok
}

/** 大纲折叠只影响侧栏显示，不改正文。 */
export function outlineHasChildren(headings: Array<{ level: number }>, index: number): boolean {
  const current = headings[index]
  const next = headings[index + 1]
  return !!current && !!next && next.level > current.level
}

/** 返回当前仍可见的大纲下标。被折叠标题的下级（含更深层级）不出现。 */
export function visibleOutlineIndexes(
  headings: Array<{ level: number }>,
  collapsed: ReadonlySet<string>,
  keyOf: (index: number) => string,
): number[] {
  const visible: number[] = []
  const stack: Array<{ level: number; collapsed: boolean }> = []
  headings.forEach((heading, index) => {
    while (stack.length && stack[stack.length - 1]!.level >= heading.level) stack.pop()
    if (!stack.some((item) => item.collapsed)) visible.push(index)
    stack.push({ level: heading.level, collapsed: collapsed.has(keyOf(index)) })
  })
  return visible
}

/** 某个大纲标题的祖先下标，从近到远。用于当前章节被折叠时展开祖先。 */
export function outlineAncestorIndexes(headings: Array<{ level: number }>, index: number): number[] {
  const current = headings[index]
  if (!current) return []
  const ancestors: number[] = []
  let level = current.level
  for (let i = index - 1; i >= 0; i -= 1) {
    const heading = headings[i]!
    if (heading.level < level) {
      ancestors.push(i)
      level = heading.level
    }
  }
  return ancestors
}
