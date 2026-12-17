import { describe, expect, it } from 'vitest'
import { Schema } from '@tiptap/pm/model'
import {
  buildDocLayerIndex,
  docLayerSignature,
  emptyDocLayerIndex,
  findDocLayerBlockPos,
} from './rteDocLayers'

const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: {
      group: 'block',
      content: 'inline*',
      attrs: { dataBlockId: { default: null } },
      parseDOM: [{ tag: 'p' }],
      toDOM: () => ['p', 0],
    },
    heading: {
      group: 'block',
      content: 'inline*',
      attrs: { level: { default: 1 }, id: { default: null } },
      parseDOM: [{ tag: 'h1' }, { tag: 'h2' }],
      toDOM: () => ['h1', 0],
    },
    text: { group: 'inline' },
  },
  marks: {
    annotation: {
      attrs: { note: { default: '' }, type: { default: '新注释' } },
      toDOM: () => ['span', 0],
      parseDOM: [{ tag: 'span[data-annotation]' }],
    },
  },
})

function docFrom(json: unknown) {
  return schema.nodeFromJSON(json)
}

const doc = docFrom({
  type: 'doc',
  content: [
    { type: 'heading', attrs: { level: 1, id: 'h1' }, content: [{ type: 'text', text: '标题一' }] },
    {
      type: 'paragraph',
      attrs: { dataBlockId: 'b-1' },
      content: [{ type: 'text', text: '正文', marks: [{ type: 'annotation', attrs: { note: '批注', type: '建议' } }] }],
    },
    { type: 'heading', attrs: { level: 2 }, content: [] },
  ],
})

describe('长文分层索引', () => {
  it('一次遍历产出标题 / 批注 / 块锚点三层', () => {
    const index = buildDocLayerIndex(doc)
    expect(index.headings).toHaveLength(2)
    expect(index.headings[0]!.text).toBe('标题一')
    expect(index.headings[0]!.level).toBe(1)
    expect(index.headings[1]!.empty).toBe(true)
    expect(index.notes).toHaveLength(1)
    expect(index.notes[0]!.note).toBe('批注')
    expect(index.notes[0]!.type).toBe('建议')
    expect(index.blocks).toHaveLength(1)
    expect(findDocLayerBlockPos(index, 'b-1')).toBeGreaterThanOrEqual(0)
    expect(findDocLayerBlockPos(index, 'nope')).toBe(-1)
  })

  it('空文档返回空索引', () => {
    const index = buildDocLayerIndex(null)
    expect(index.headings).toHaveLength(0)
    expect(index.blockPosById.size).toBe(0)
    expect(emptyDocLayerIndex().nodeCount).toBe(0)
  })

  it('正文没变时签名不变', () => {
    expect(docLayerSignature(doc)).toBe(docLayerSignature(doc))
    expect(docLayerSignature(null)).toBe('')
  })
})
