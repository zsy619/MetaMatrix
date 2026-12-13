import { describe, expect, it } from 'vitest'
import { mergeTreeChanges, mergeTreePages } from './kbTreeIncremental'

type N = { id: string; parentId?: string | null; title?: string }

function n(id: string, parentId: string | null = null, title = ''): N {
  return { id, parentId, title }
}

describe('增量合并：新增', () => {
  it('把不存在的节点追加到末尾', () => {
    const cur = [n('a'), n('b')]
    const out = mergeTreeChanges(cur, { added: [n('c')], updated: [], removed: [] })
    expect(out.nodes.map((x) => x.id)).toEqual(['a', 'b', 'c'])
    expect(out.applied).toBe(1)
  })

  it('新增节点已存在时按覆盖处理，不重复', () => {
    const cur = [n('a'), n('b')]
    const out = mergeTreeChanges(cur, { added: [n('b', null, '新标题')], updated: [], removed: [] })
    expect(out.nodes.filter((x) => x.id === 'b')).toHaveLength(1)
    expect(out.nodes.find((x) => x.id === 'b')?.title).toBe('新标题')
  })
})

describe('增量合并：更新', () => {
  it('按 id 覆盖整条节点', () => {
    const cur = [n('a', null, '旧')]
    const out = mergeTreeChanges(cur, { added: [], updated: [n('a', null, '新')], removed: [] })
    expect(out.nodes).toHaveLength(1)
    expect(out.nodes[0]!.title).toBe('新')
    expect(out.applied).toBe(1)
  })

  it('更新不存在的节点会新增一条', () => {
    const cur: N[] = []
    const out = mergeTreeChanges(cur, { added: [], updated: [n('x')], removed: [] })
    expect(out.nodes.map((x) => x.id)).toEqual(['x'])
  })
})

describe('增量合并：删除', () => {
  it('删掉指定节点', () => {
    const cur = [n('a'), n('b')]
    const out = mergeTreeChanges(cur, { added: [], updated: [], removed: [n('b')] })
    expect(out.nodes.map((x) => x.id)).toEqual(['a'])
    expect(out.applied).toBe(1)
  })

  it('删父节点会连带删掉子孙（避免孤儿节点显示错位）', () => {
    const cur = [n('p'), n('c1', 'p'), n('c2', 'c1'), n('other')]
    const out = mergeTreeChanges(cur, { added: [], updated: [], removed: [n('p')] })
    expect(out.nodes.map((x) => x.id)).toEqual(['other'])
    expect(out.applied).toBe(3)
  })

  it('删中间层节点，其下子孙也一起没', () => {
    const cur = [n('p'), n('c1', 'p'), n('g1', 'c1'), n('g2', 'c1')]
    const out = mergeTreeChanges(cur, { added: [], updated: [], removed: [n('c1')] })
    expect(out.nodes.map((x) => x.id)).toEqual(['p'])
  })

  it('删不存在的节点不算变更', () => {
    const cur = [n('a')]
    const out = mergeTreeChanges(cur, { added: [], updated: [], removed: [n('zzz')] })
    expect(out.nodes.map((x) => x.id)).toEqual(['a'])
    expect(out.applied).toBe(0)
  })
})

describe('增量合并：顺序', () => {
  it('保持原有顺序，新节点追加在末尾', () => {
    const cur = [n('a'), n('b'), n('c')]
    const out = mergeTreeChanges(cur, { added: [n('d'), n('e')], updated: [], removed: [] })
    expect(out.nodes.map((x) => x.id)).toEqual(['a', 'b', 'c', 'd', 'e'])
  })

  it('删除后剩余节点相对顺序不变', () => {
    const cur = [n('a'), n('b'), n('c')]
    const out = mergeTreeChanges(cur, { added: [], updated: [], removed: [n('b')] })
    expect(out.nodes.map((x) => x.id)).toEqual(['a', 'c'])
  })
})

describe('增量合并：removed 与 added 交叉', () => {
  it('同一个 id 同时在 removed 和 added 里时以 removed 为准', () => {
    const cur = [n('a')]
    const out = mergeTreeChanges(cur, { added: [n('a')], updated: [], removed: [n('a')] })
    expect(out.nodes.map((x) => x.id)).toEqual([])
  })

  it('被删节点的子孙即使出现在 added 里也不该复活', () => {
    const cur = [n('p'), n('c', 'p')]
    const out = mergeTreeChanges(cur, { added: [n('c', 'p')], updated: [], removed: [n('p')] })
    expect(out.nodes.map((x) => x.id)).toEqual([])
  })
})

describe('分页结果合并', () => {
  it('按 id 去重，后来的覆盖先来的', () => {
    const cur = [n('a', null, '旧')]
    const out = mergeTreePages(cur, [[n('a', null, '新'), n('b')], [n('b', null, '更新')]])
    expect(out).toHaveLength(2)
    expect(out.find((x) => x.id === 'a')?.title).toBe('新')
    expect(out.find((x) => x.id === 'b')?.title).toBe('更新')
  })

  it('空分页不影响原数组', () => {
    const cur = [n('a')]
    const out = mergeTreePages(cur, [])
    expect(out.map((x) => x.id)).toEqual(['a'])
  })
})
