import { describe, expect, it } from 'vitest'
import {
  DEFAULT_TREE_FILTERS,
  parseTreeFilters,
  serializeTreeFilters,
  treeFilterStorageKey,
} from './treeFilters'

describe('目录树筛选状态持久化', () => {
  it('按项目 + 知识库分桶', () => {
    expect(treeFilterStorageKey('p1', 's1')).toBe('mm-kb-tree-filters-p1-s1')
    expect(treeFilterStorageKey('p1')).toBe('mm-kb-tree-filters-p1')
    expect(treeFilterStorageKey('p1', null)).toBe('mm-kb-tree-filters-p1')
  })

  it('空值与非法 JSON 回落默认值', () => {
    expect(parseTreeFilters(null)).toEqual(DEFAULT_TREE_FILTERS)
    expect(parseTreeFilters('{oops')).toEqual(DEFAULT_TREE_FILTERS)
    expect(parseTreeFilters('[]')).toEqual(DEFAULT_TREE_FILTERS)
  })

  it('非法取值被纠正而不是整体丢弃', () => {
    const state = parseTreeFilters(
      JSON.stringify({
        typeFilter: 'unknown',
        sortMode: 'weird',
        mixedOrder: 'yes',
        onlyMissingSummary: true,
        onlyPinned: 'yes',
      }),
    )
    expect(state.typeFilter).toBe('all')
    expect(state.sortMode).toBe('tree')
    expect(state.mixedOrder).toBe(false)
    expect(state.onlyMissingSummary).toBe(true)
    expect(state.onlyPinned).toBe(false)
  })

  it('序列化后再解析保持一致', () => {
    const state = {
      typeFilter: 'doc' as const,
      sortMode: 'updated' as const,
      mixedOrder: true,
      onlyMissingSummary: true,
      onlyPinned: true,
    }
    expect(parseTreeFilters(serializeTreeFilters(state))).toEqual(state)
  })

  it('五档排序都认（清单 007）', () => {
    for (const mode of ['tree', 'updated', 'title', 'created', 'words'] as const) {
      const state = parseTreeFilters(JSON.stringify({ sortMode: mode }))
      expect(state.sortMode).toBe(mode)
    }
  })
})
