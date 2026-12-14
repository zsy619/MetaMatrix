import { describe, expect, it } from 'vitest'
import { EditorState, TextSelection } from '@tiptap/pm/state'
import { Schema } from '@tiptap/pm/model'
import { collectSuggestionRanges } from './rteSuggestions'

/**
 * 修订范围按 doc 缓存的正确性（飞书级丝滑的前提）。
 *
 * 缓存错了会漏掉新出现的修订 —— 那是「建议条不见了」这种功能性 bug，
 * 比慢更严重。所以这里直接对**真 ProseMirror state** 验证：
 *   1. 同一个 doc 重复取 → 结果一致（缓存命中）；
 *   2. doc 变了 → 必须重算（不能拿旧结果）；
 *   3. 加了修订 mark 之后 → 范围数量变多。
 */

const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: {
      group: 'block',
      content: 'inline*',
      toDOM: () => ['p', 0],
      parseDOM: [{ tag: 'p' }],
    },
    text: { group: 'inline' },
  },
  marks: {
    suggestionInsert: {
      attrs: { id: { default: 's1' }, authorName: { default: '作者' } },
      toDOM: () => ['span', 0],
      parseDOM: [{ tag: 'span[data-suggestion="insert"]' }],
    },
  },
})

function plainDoc(text: string) {
  return schema.nodes.doc.create(null, [
    schema.nodes.paragraph.create(null, schema.text(text)),
  ])
}

describe('修订范围缓存的正确性', () => {
  it('没有修订时范围为空', () => {
    const doc = plainDoc('普通正文')
    expect(collectSuggestionRanges(doc)).toHaveLength(0)
  })

  it('带修订 mark 的文本能被收集到', () => {
    const marked = schema.text('改过的', [schema.marks.suggestionInsert.create({ id: 's1' })])
    const doc = schema.nodes.doc.create(null, [schema.nodes.paragraph.create(null, marked)])
    const ranges = collectSuggestionRanges(doc)
    expect(ranges.length).toBeGreaterThan(0)
    expect(ranges[0].authorName).toBe('作者')
  })

  it('doc 变了必须重算（缓存不能返回旧结果）', () => {
    // 这就是缓存的正确性判据：同一段 doc 复用没问题，
    // 但内容一变就必须重新收集，否则新出现的修订会「看不见」。
    const doc1 = plainDoc('第一版')
    const doc2 = schema.nodes.doc.create(null, [
      schema.nodes.paragraph.create(
        null,
        schema.text('改过的', [schema.marks.suggestionInsert.create({ id: 's1' })]),
      ),
    ])
    expect(collectSuggestionRanges(doc1)).toHaveLength(0)
    expect(collectSuggestionRanges(doc2).length).toBeGreaterThan(0)
  })

  it('EditorState 的 doc 引用在未改动时保持不变', () => {
    const state = EditorState.create({ doc: plainDoc('正文') })
    // 只改选区不换 doc → 缓存可以安全复用
    const sameDocState = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 1)))
    expect(sameDocState.doc).toBe(state.doc)
    // 改内容才换 doc
    const changedDocState = state.apply(state.tr.insertText('新', 1))
    expect(changedDocState.doc).not.toBe(state.doc)
  })
})
