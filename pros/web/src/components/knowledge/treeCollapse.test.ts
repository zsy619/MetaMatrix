import { describe, expect, it } from 'vitest'
import {
  adoptLegacyCollapsed,
  collapsedStorageKey,
  computeExpandedKeys,
  legacyCollapsedStorageKey,
  parseCollapsed,
  pruneCollapsed,
  serializeCollapsed,
} from './treeCollapse'

describe('目录树折叠状态持久化', () => {
  it('存储 key 按项目维度隔离', () => {
    expect(collapsedStorageKey('p1')).toBe('mm-kb-collapsed-p1')
    expect(collapsedStorageKey('p2')).not.toBe(collapsedStorageKey('p1'))
  })

  it('存储 key 按知识库（空间）分桶，不同空间互不覆盖', () => {
    expect(collapsedStorageKey('p1', 's1')).toBe('mm-kb-collapsed-p1-s1')
    expect(collapsedStorageKey('p1', 's2')).not.toBe(collapsedStorageKey('p1', 's1'))
    // 同项目不同空间必须是不同 key，否则切空间会把上一个空间的记录裁掉。
    expect(collapsedStorageKey('p1', 's1')).not.toBe(collapsedStorageKey('p1', 's2'))
    // 没有空间 id 时退回项目级 key（兼容旧调用）。
    expect(collapsedStorageKey('p1', null)).toBe('mm-kb-collapsed-p1')
  })

  it('旧版项目级 key 单独暴露，用于升级时继承已有折叠记录', () => {
    expect(legacyCollapsedStorageKey('p1')).toBe('mm-kb-collapsed-p1')
  })

  it('继承旧记录时只保留当前知识库确实存在的节点', () => {
    expect(adoptLegacyCollapsed(['a', 'other', 'b'], ['a', 'b'])).toEqual(['a', 'b'])
    expect(adoptLegacyCollapsed([], ['a'])).toEqual([])
  })

  it('解析非法内容时当作没有折叠记录', () => {
    expect(parseCollapsed(null)).toEqual([])
    expect(parseCollapsed('')).toEqual([])
    expect(parseCollapsed('not-json')).toEqual([])
    expect(parseCollapsed('{"a":1}')).toEqual([])
    expect(parseCollapsed('[1,2]')).toEqual([])
    expect(parseCollapsed('[null,"", "n1"]')).toEqual(['n1'])
  })

  it('序列化时去重', () => {
    expect(serializeCollapsed(['a', 'b', 'a'])).toBe('["a","b"]')
    expect(parseCollapsed(serializeCollapsed(['a', 'b', 'a']))).toEqual(['a', 'b'])
  })

  it('裁掉已经不存在的节点', () => {
    expect(pruneCollapsed(['a', 'gone', 'b'], ['a', 'b'])).toEqual(['a', 'b'])
    expect(pruneCollapsed([], ['a'])).toEqual([])
  })

  it('展开集合 = 有子节点且未折叠的节点', () => {
    const tree = [
      {
        id: 'a',
        children: [{ id: 'a1', children: [{ id: 'a1x', children: [] }] }],
      },
      { id: 'b', children: [] },
    ]
    expect(computeExpandedKeys(tree, [])).toEqual(['a', 'a1'])
    // a 被折叠后，其子孙也不再展开
    expect(computeExpandedKeys(tree, ['a'])).toEqual([])
    expect(computeExpandedKeys(tree, ['a', 'a1'])).toEqual([])
  })

  it('被折叠节点的子孙不再展开', () => {
    const tree = [{ id: 'a', children: [{ id: 'a1', children: [{ id: 'a1x' }] }] }]
    expect(computeExpandedKeys(tree, ['a'])).toEqual([])
  })
})
