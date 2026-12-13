import type { Editor } from '@tiptap/core'
import { Fragment, type Mark, type Node as PMNode } from '@tiptap/pm/model'
import { TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { ReplaceStep } from '@tiptap/pm/transform'
import { AddMarkStep, RemoveMarkStep } from '@tiptap/pm/transform'
import { isHistoryTransaction } from '@tiptap/pm/history'
import { authorColor } from './rteCommentThreads'
import { canEditRange } from '../extensions/blockPermissionGuard'
import {
  applyFormatTags,
  isSuggestionMarkName,
  markNameToTag,
  netFormatTags,
  parseTagList,
  suggestionGroupId,
  tagNameToMark,
} from './rteSuggestionFormat'

export type SuggestionAuthor = { id: string; name: string }

export type SuggestionKind = 'insert' | 'delete' | 'format'

export type SuggestionRange = {
  id: string
  kind: SuggestionKind
  from: number
  to: number
  authorId: string
  authorName: string
  createdAt: string
  /** 批处理分组：连续编辑合并成一条时同组。 */
  groupId?: string
  /** 格式变更接受后要加上的标签（逗号分隔），仅 kind==='format' 有值。 */
  tags?: string
  /** 题注和图片组布局存在节点属性里，接受或拒绝时改属性，不删节点。 */
  structural?: 'caption' | 'layout'
}

const SUGGESTION_META = 'suggestion-internal'

export function suggestionColor(authorId: string): string {
  return authorColor(authorId)
}

/** 新建一组修订的公共属性（带批处理分组）。 */
function newAttrs(
  author: SuggestionAuthor,
  reuse?: { id: string; createdAt: string },
  groupId?: string,
) {
  const createdAt = reuse?.createdAt || String(Date.now())
  return {
    id: reuse?.id || `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    authorId: author.id || 'local',
    authorName: author.name || '我',
    createdAt,
    groupId: groupId || suggestionGroupId(author.id || 'local', Number(createdAt) || Date.now()),
  }
}

function fragmentHasBlock(fragment: Fragment): boolean {
  let block = false
  fragment.forEach((node) => {
    if (block) return
    if (node.isBlock) block = true
    else if (node.content.size && fragmentHasBlock(node.content)) block = true
  })
  return block
}

function asReplaceStep(step: { jsonID?: string; from?: number; to?: number; slice?: ReplaceStep['slice'] } | null | undefined): ReplaceStep | null {
  if (!step || step.jsonID !== 'replace' || typeof step.from !== 'number' || typeof step.to !== 'number' || !step.slice) {
    return null
  }
  return step as ReplaceStep
}

function isInlineReplace(step: ReplaceStep, doc: PMNode): boolean {
  if (step.slice.openStart || step.slice.openEnd) return false
  if (step.from < 0 || step.to > doc.content.size || step.from > step.to) return false
  if (step.to > step.from) {
    let slice
    try {
      slice = doc.slice(step.from, step.to)
    } catch {
      return false
    }
    if (slice.openStart || slice.openEnd || fragmentHasBlock(slice.content)) return false
  }
  return !fragmentHasBlock(step.slice.content)
}

function markTextFragment(fragment: Fragment, mark: Mark): Fragment {
  const children: PMNode[] = []
  fragment.forEach((node) => {
    if (node.isText) children.push(node.mark(mark.addToSet(node.marks)))
    else children.push(node.copy(markTextFragment(node.content, mark)))
  })
  return Fragment.from(children) ?? fragment
}

function adjacentMark(
  doc: PMNode,
  pos: number,
  kind: SuggestionKind,
  authorId: string,
  side: 'before' | 'after',
): { id: string; createdAt: string } | null {
  const $pos = doc.resolve(Math.max(0, Math.min(pos, doc.content.size)))
  const node = side === 'before' ? $pos.nodeBefore : $pos.nodeAfter
  if (!node?.isText) return null
  const markName = kind === 'insert' ? 'suggestionInsert' : 'suggestionDelete'
  const mark = node.marks.find((item) => item.type.name === markName && item.attrs.authorId === authorId)
  if (!mark?.attrs.id) return null
  return { id: String(mark.attrs.id), createdAt: String(mark.attrs.createdAt || '') }
}

type Segment = { from: number; to: number; action: 'own-insert' | 'delete' | 'skip' }

function deletionSegments(doc: PMNode, from: number, to: number, authorId: string): Segment[] {
  const segments: Segment[] = []
  doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isText) return
    const start = Math.max(from, pos)
    const end = Math.min(to, pos + node.nodeSize)
    if (end <= start) return
    const own = node.marks.some(
      (mark) => mark.type.name === 'suggestionInsert' && String(mark.attrs.authorId) === authorId,
    )
    const already = node.marks.some((mark) => mark.type.name === 'suggestionDelete')
    segments.push({
      from: start,
      to: end,
      action: own ? 'own-insert' : already ? 'skip' : 'delete',
    })
  })
  return segments
}

function applyInlineSuggestion(tr: Transaction, step: ReplaceStep, author: SuggestionAuthor) {
  const schema = tr.doc.type.schema
  const insertType = schema.marks.suggestionInsert
  const deleteType = schema.marks.suggestionDelete
  if (!insertType || !deleteType) return
  const from = step.from
  const to = step.to
  const segments = to > from ? deletionSegments(tr.doc, from, to, author.id) : []
  let insertedSize = 0
  if (step.slice.content.size) {
    const reuse = adjacentMark(tr.doc, from, 'insert', author.id, 'before')
    const mark = insertType.create(newAttrs(author, reuse ?? undefined))
    const fragment = markTextFragment(step.slice.content, mark)
    tr.insert(from, fragment)
    insertedSize = fragment.size
  }
  for (let i = segments.length - 1; i >= 0; i -= 1) {
    const segment = segments[i]!
    const start = segment.from + insertedSize
    const end = segment.to + insertedSize
    if (segment.action === 'own-insert') {
      tr.delete(start, end)
      continue
    }
    if (segment.action === 'delete') {
      const reuse = adjacentMark(tr.doc, start, 'delete', author.id, 'before')
      tr.addMark(start, end, deleteType.create(newAttrs(author, reuse ?? undefined)))
    }
  }
  const caret = Math.max(1, Math.min(from + insertedSize, tr.doc.content.size))
  try {
    tr.setSelection(TextSelection.create(tr.doc, caret))
  } catch {
    /* 选区落在原子上时保留映射结果 */
  }
}

/** 把一次纯文本替换改写成插入/删除建议。结构步骤原样放过（返回 null）。 */
export function trackTransaction(
  state: EditorState,
  transaction: Transaction,
  author: SuggestionAuthor,
): Transaction | null {
  if (!transaction.docChanged || transaction.getMeta(SUGGESTION_META)) return null
  if (isHistoryTransaction(transaction)) return null
  if (!state.schema.marks.suggestionInsert || !state.schema.marks.suggestionDelete) return null
  const tr = state.tr
  try {
    for (const step of transaction.steps) {
      // 条 013：格式变更（加粗等）单独处理，走 AddMarkStep / RemoveMarkStep。
      if (step instanceof AddMarkStep || step instanceof RemoveMarkStep) {
        applyFormatStep(tr, step, author)
        continue
      }
      const mapped = asReplaceStep(step.map(tr.mapping) as ReplaceStep | null)
      if (!mapped || !isInlineReplace(mapped, tr.doc)) return null
      if (mapped.from === mapped.to && mapped.slice.content.size === 0) continue
      applyInlineSuggestion(tr, mapped, author)
    }
  } catch {
    return null
  }
  if (!tr.docChanged) return null
  tr.setMeta(SUGGESTION_META, true)
  if (transaction.storedMarks) tr.setStoredMarks(transaction.storedMarks)
  tr.scrollIntoView()
  return tr
}

/**
 * 条 013：把一次加粗 / 斜体之类的格式变更改写成格式建议。
 *
 * 做法是「先撤销原格式，再挂一个 suggestionFormat 标记」：
 * 正文回到变更前的状态，标记里记着「接受后要加上什么」。
 * 于是「拒绝」只需去掉标记，「接受」只需把标签补上，两边都简单。
 */
function applyFormatStep(tr: Transaction, step: AddMarkStep | RemoveMarkStep, author: SuggestionAuthor) {
  const schema = tr.doc.type.schema
  const formatType = schema.marks.suggestionFormat
  if (!formatType) return
  const mark = step.mark
  if (!isTrackableFormatMark(mark)) return
  const tag = markNameToTag(mark.type.name)
  if (!tag) return
  const from = Math.max(0, Math.min(step.from, tr.doc.content.size))
  const to = Math.max(from, Math.min(step.to, tr.doc.content.size))
  if (to <= from) return
  if (step instanceof AddMarkStep) {
    // 先撤销原格式：正文回到变更前的样子。
    tr.removeMark(from, to, mark.type)
    const groupId = suggestionGroupId(author.id || 'local', Date.now())
    tr.addMark(from, to, formatType.create({ ...newAttrs(author, undefined, groupId), tags: tag }))
    return
  }
  // RemoveMarkStep（取消格式）本轮不追踪：接受它需要把正文里已有的标签拆掉，
  // 而正文此时已经被 Edit 流程改过，硬拆容易拆错。详见清单 013「本条未做」。
}

/** 判断一个 mark 是否是「可以记成格式变更」的常见格式。 */
function isTrackableFormatMark(mark: Mark | undefined): boolean {
  if (!mark) return false
  if (isSuggestionMarkName(mark.type.name)) return false
  if (mark.type.name === 'link') return false
  return Boolean(markNameToTag(mark.type.name))
}

/** 一批格式变更的净结果：added 减去 removed。 */
export function netFormatChange(
  added: string[],
  removed: string[],
): { added: string[]; removed: string[] } {
  return netFormatTags(added, removed)
}

export function collectSuggestionRanges(doc: PMNode): SuggestionRange[] {
  const ranges: SuggestionRange[] = []
  doc.descendants((node, pos) => {
    if (node.type.name === 'image' && node.attrs.captionBefore != null && node.attrs.captionBefore !== node.attrs.caption) {
      ranges.push({
        id: `cap_${pos}`,
        kind: 'insert',
        structural: 'caption',
        from: pos,
        to: pos + node.nodeSize,
        authorId: 'optimize',
        authorName: `深度优化：题注改为 ${String(node.attrs.caption || '（空）')}`,
        createdAt: '',
      })
    }
    if (node.type.name === 'imageGroup' && node.attrs.layoutBefore) {
      ranges.push({
        id: `lay_${pos}`,
        kind: 'insert',
        structural: 'layout',
        from: pos,
        to: pos + node.nodeSize,
        authorId: 'optimize',
        authorName: `深度优化：图片组改为 ${String(node.attrs.layout || 'row')}`,
        createdAt: '',
      })
    }
    if (!node.isText) return
    for (const mark of node.marks) {
      const kind: SuggestionKind | null =
        mark.type.name === 'suggestionInsert'
          ? 'insert'
          : mark.type.name === 'suggestionDelete'
            ? 'delete'
            : mark.type.name === 'suggestionFormat'
              ? 'format'
              : null
      if (!kind) continue
      const next: SuggestionRange = {
        id: String(mark.attrs.id || ''),
        kind,
        from: pos,
        to: pos + node.nodeSize,
        authorId: String(mark.attrs.authorId || ''),
        authorName: String(mark.attrs.authorName || ''),
        createdAt: String(mark.attrs.createdAt || ''),
        groupId: String(mark.attrs.groupId || '') || undefined,
        tags: kind === 'format' ? String(mark.attrs.tags || '') : undefined,
      }
      const prev = ranges[ranges.length - 1]
      if (
        prev &&
        prev.id === next.id &&
        prev.kind === next.kind &&
        prev.to === next.from
      ) {
        prev.to = next.to
      } else {
        ranges.push(next)
      }
    }
  })
  return ranges
}

export function applySuggestionDecision(
  state: EditorState,
  mode: 'accept' | 'reject',
  id?: string,
  allowRange?: (from: number, to: number) => boolean,
): Transaction | null {
  const all = collectSuggestionRanges(state.doc)
  // id 可以是单条修订的 id，也可以是批处理分组 id（changeGroupId）。
  const targets = id ? all.filter((range) => range.id === id || range.groupId === id) : all
  const ranges = targets
    .filter((range) => (!allowRange || allowRange(range.from, range.to)))
    .sort((a, b) => b.from - a.from)
  if (!ranges.length) return null
  const tr = state.tr
  const insertType = state.schema.marks.suggestionInsert
  const deleteType = state.schema.marks.suggestionDelete
  const formatType = state.schema.marks.suggestionFormat
  for (const range of ranges) {
    if (range.structural) {
      const node = tr.doc.nodeAt(range.from)
      if (node?.type.name === 'image' && range.structural === 'caption') {
        const restored = node.attrs.captionBefore
        const alt =
          mode === 'accept' || node.attrs.altBefore == null
            ? node.attrs.alt
            : node.attrs.altBefore || null
        tr.setNodeMarkup(range.from, undefined, {
          ...node.attrs,
          caption: mode === 'accept' ? node.attrs.caption : restored || null,
          captionBefore: null,
          alt,
          altBefore: null,
        })
      } else if (node?.type.name === 'imageGroup' && range.structural === 'layout') {
        tr.setNodeMarkup(range.from, undefined, {
          ...node.attrs,
          layout: mode === 'accept' ? node.attrs.layout : node.attrs.layoutBefore || 'row',
          layoutBefore: null,
          ...(mode === 'reject' ? { ratios: null, ratioMode: null, stackAt: null } : {}),
        })
      }
      continue
    }
    if (range.kind === 'format') {
      // 拒绝：去掉格式建议标记，正文保持变更前的原样。
      // 接受：去掉标记并把对应的格式 mark 加回去。
      if (formatType) tr.removeMark(range.from, range.to, formatType)
      if (mode === 'accept') {
        for (const tag of parseTagList(range.tags)) {
          const markName = tagNameToMark(tag)
          const markType = markName ? state.schema.marks[markName] : undefined
          if (!markType) continue
          tr.addMark(range.from, range.to, markType.create())
        }
      }
      continue
    }
    const remove = mode === 'accept' ? range.kind === 'delete' : range.kind === 'insert'
    if (remove) tr.delete(range.from, range.to)
    else if (range.kind === 'insert' && insertType) tr.removeMark(range.from, range.to, insertType)
    else if (deleteType) tr.removeMark(range.from, range.to, deleteType)
  }
  if (!tr.docChanged) return null
  tr.setMeta(SUGGESTION_META, true)
  return tr
}

export function dispatchSuggestionDecision(editor: Editor, mode: 'accept' | 'reject', id?: string): boolean {
  const tr = applySuggestionDecision(editor.state, mode, id, (from, to) => canEditRange(editor, from, to))
  if (!tr) return false
  editor.view.dispatch(tr.scrollIntoView())
  return true
}

function spanEnd(html: string, from: number): number {
  const re = /<\/?span\b[^>]*>/gi
  re.lastIndex = from
  let depth = 1
  let match: RegExpExecArray | null
  while ((match = re.exec(html))) {
    depth += match[0].startsWith('</') ? -1 : 1
    if (depth === 0) return match.index + match[0].length
  }
  return -1
}

/** 接受后的正文：去掉删除建议，插入建议只留文字，格式建议补上标签。拒绝则相反。 */
export function htmlWithoutSuggestionMarks(html: string, mode: 'accept' | 'reject'): string {
  const re = /<span\b[^>]*\bdata-suggestion="(insert|delete|format)"[^>]*>/gi
  let cursor = 0
  let out = ''
  let match: RegExpExecArray | null
  while ((match = re.exec(html))) {
    const kind = match[1] === 'insert' ? 'insert' : match[1] === 'format' ? 'format' : 'delete'
    const end = spanEnd(html, match.index + match[0].length)
    if (end < 0) break
    const innerStart = match.index + match[0].length
    const innerEnd = html.lastIndexOf('</span>', end)
    const inner = innerEnd >= innerStart ? html.slice(innerStart, innerEnd) : ''
    out += html.slice(cursor, match.index)
    if (kind === 'format') {
      // 接受：去掉 span 并补上格式标签；拒绝：去掉 span，文字原样。
      const tags = formatTagsFromOpenTag(match[0])
      const innerNext = htmlWithoutSuggestionMarks(inner, mode)
      out += mode === 'accept' ? applyFormatTags(innerNext, tags) : innerNext
      cursor = end
      re.lastIndex = end
      continue
    }
    const keep = mode === 'accept' ? kind === 'insert' : kind === 'delete'
    if (keep) out += htmlWithoutSuggestionMarks(inner, mode)
    cursor = end
    re.lastIndex = end
  }
  out += html.slice(cursor)
  return out
}

/** 从 span 开标签里读 data-suggestion-tags。 */
function formatTagsFromOpenTag(openTag: string): string[] {
  const m = /data-suggestion-tags="([^"]*)"/i.exec(openTag)
  if (!m || !m[1]) return []
  return m[1]
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
}

export function htmlWithSuggestionsAccepted(html: string): string {
  return htmlWithoutSuggestionMarks(html || '', 'accept')
}
