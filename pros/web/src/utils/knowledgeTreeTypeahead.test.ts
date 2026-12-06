import { describe, expect, it } from 'vitest'
import {
  ancestorIdsOf,
  matchTypeaheadNodes,
  moveTypeaheadIndex,
  type TypeaheadNode,
} from './knowledgeTreeTypeahead'

const nodes: TypeaheadNode[] = [
  { id: 'a', title: '产品手册', parentId: null },
  { id: 'b', title: '冰火一课', parentId: 'a', alias: 'binghuo' },
  { id: 'c', title: '故障复盘', parentId: 'b' },
  { id: 'd', title: '回收站里的文档', parentId: null, trashedAt: '2026-01-01' },
]

describe('knowledgeTreeTypeahead', () => {
  it('按标题匹配（忽略大小写）', () => {
    const hits = matchTypeaheadNodes(nodes, '手册')
    expect(hits.map((h) => h.id)).toEqual(['a'])
    expect(hits[0]!.field).toBe('title')
  })

  it('匹配别名与拼音', () => {
    expect(matchTypeaheadNodes(nodes, 'binghuo')[0]!.field).toBe('alias')
    const pinyinNode = [{ id: 'x', title: '测试', parentId: null, pinyin: 'ceshi' }]
    expect(matchTypeaheadNodes(pinyinNode, 'ceshi')[0]!.field).toBe('pinyin')
  })

  it('回收站节点不参与定位，空查询无命中', () => {
    expect(matchTypeaheadNodes(nodes, '回收站')).toHaveLength(0)
    expect(matchTypeaheadNodes(nodes, '  ')).toHaveLength(0)
  })

  it('祖先链自根到父', () => {
    expect(ancestorIdsOf(nodes, 'c')).toEqual(['a', 'b'])
    expect(ancestorIdsOf(nodes, 'a')).toEqual([])
    // 父级不在集合里时返回空，不抛错
    expect(ancestorIdsOf([{ id: 'z', title: '孤儿', parentId: 'missing' }], 'z')).toEqual([])
  })

  it('上下键循环移动下标', () => {
    expect(moveTypeaheadIndex(0, 1, 3)).toBe(1)
    expect(moveTypeaheadIndex(2, 1, 3)).toBe(0)
    expect(moveTypeaheadIndex(0, -1, 3)).toBe(2)
    expect(moveTypeaheadIndex(0, 1, 0)).toBe(0)
  })
})
