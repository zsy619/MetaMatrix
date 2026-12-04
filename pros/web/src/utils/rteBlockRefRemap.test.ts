import { describe, expect, it } from 'vitest'
import {
  collectBlockIdsFromHtml,
  collectReferenceTargets,
  remapAttrs,
  remapReferenceTargets,
} from './rteBlockRefRemap'

describe('块引用重映射纯函数', () => {
  it('remapAttrs：命中映射的属性被改写，未命中的保持原样', () => {
    const idMap = new Map([['old-1', 'new-1']])
    const next = remapAttrs({ targetId: 'old-1', kind: 'heading' }, idMap)
    expect(next).toEqual({ targetId: 'new-1', kind: 'heading' })
  })

  it('remapAttrs：没有命中时返回 null（调用方无需重建节点）', () => {
    const idMap = new Map([['old-1', 'new-1']])
    expect(remapAttrs({ targetId: 'other' }, idMap)).toBeNull()
    expect(remapAttrs({ kind: 'heading' }, idMap)).toBeNull()
    expect(remapAttrs({ targetId: '   ' }, idMap)).toBeNull()
  })

  it('remapAttrs：属性表不会被就地修改', () => {
    const idMap = new Map([['old-1', 'new-1']])
    const attrs = { targetId: 'old-1' }
    remapAttrs(attrs, idMap)
    expect(attrs.targetId).toBe('old-1')
  })

  it('collectReferenceTargets：节点属性与标记属性都能扫出来', () => {
    const found = collectReferenceTargets({
      type: { name: 'crossRef' },
      attrs: { targetId: 'a1' },
      marks: [{ type: { name: 'link' }, attrs: { targetBlockId: 'b2' } }],
    })
    expect(found).toEqual([
      { scope: 'node', name: 'targetId', value: 'a1' },
      { scope: 'mark', name: 'targetBlockId', value: 'b2' },
    ])
  })

  it('remapReferenceTargets：节点与标记一起改写', () => {
    const node = {
      type: { name: 'crossRef' },
      attrs: { targetId: 'a1' },
      marks: [{ type: { name: 'link' }, attrs: { targetBlockId: 'b2' } }],
    }
    const changed = remapReferenceTargets(node, new Map([['a1', 'a2'], ['b2', 'b3']]))
    expect(changed).toBe(true)
    expect(node.attrs.targetId).toBe('a2')
    expect(node.marks?.[0]?.attrs.targetBlockId).toBe('b3')
  })

  it('collectBlockIdsFromHtml：从 HTML 里取出去重后的块 id', () => {
    const html =
      '<p data-block-id="x1">一</p><p data-block-id="x2">二</p><p data-block-id="x1">重复</p>'
    expect(collectBlockIdsFromHtml(html)).toEqual(['x1', 'x2'])
  })
})
