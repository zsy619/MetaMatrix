import { describe, expect, it } from 'vitest'
import {
  TREE_SORT_MODES,
  TREE_SORTERS,
  allowDropInSortMode,
  isTreeSortMode,
  sortModeDropHint,
  sortSiblings,
} from './treeSort'
import type { KnowledgeNode } from '../api/knowledge'

function node(over: Partial<KnowledgeNode> = {}): KnowledgeNode {
  return {
    id: 'n1',
    projectId: 'p1',
    spaceId: 's1',
    parentId: null,
    nodeType: 'doc',
    documentId: 'd1',
    title: '标题',
    sortOrder: 0,
    icon: '📄',
    alias: '',
    summary: '',
    pinyin: '',
    visibility: 'space',
    allowedUsers: '',
    favorite: false,
    locked: false,
    trashedAt: null,
    archivedAt: null,
    documentCanvasType: '',
    documentTemplateId: '',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    ...over,
  }
}

describe('isTreeSortMode', () => {
  it('认可五档', () => {
    for (const mode of TREE_SORT_MODES) {
      expect(isTreeSortMode(mode.value)).toBe(true)
    }
  })

  it('拒绝未知档位', () => {
    expect(isTreeSortMode('乱写')).toBe(false)
    expect(isTreeSortMode(undefined)).toBe(false)
  })
})

describe('TREE_SORTERS', () => {
  it('updated：新的在前', () => {
    const a = node({ id: 'a', updatedAt: '2026-02-01T00:00:00Z' })
    const b = node({ id: 'b', updatedAt: '2026-01-01T00:00:00Z' })
    expect([a, b].sort(TREE_SORTERS.updated).map((n) => n.id)).toEqual(['a', 'b'])
  })

  it('title：按标题排', () => {
    const a = node({ id: 'a', title: 'AAA' })
    const b = node({ id: 'b', title: 'BBB' })
    expect([b, a].sort(TREE_SORTERS.title).map((n) => n.id)).toEqual(['a', 'b'])
  })

  it('created：新的在前', () => {
    const a = node({ id: 'a', createdAt: '2026-03-01T00:00:00Z' })
    const b = node({ id: 'b', createdAt: '2026-01-01T00:00:00Z' })
    expect([b, a].sort(TREE_SORTERS.created).map((n) => n.id)).toEqual(['a', 'b'])
  })

  it('words：字多的在前，缺失当 0', () => {
    const a = node({ id: 'a', wordCount: 100 })
    const b = node({ id: 'b' })
    const c = node({ id: 'c', wordCount: 50 })
    expect([b, c, a].sort(TREE_SORTERS.words).map((n) => n.id)).toEqual(['a', 'c', 'b'])
  })

  it('同值时按 sortOrder 再按 id 稳定排序', () => {
    const a = node({ id: 'a', updatedAt: '2026-01-01T00:00:00Z', sortOrder: 2 })
    const b = node({ id: 'b', updatedAt: '2026-01-01T00:00:00Z', sortOrder: 1 })
    expect([a, b].sort(TREE_SORTERS.updated).map((n) => n.id)).toEqual(['b', 'a'])
  })
})

describe('拖拽落点与排序档位（清单 007）', () => {
  it('树结构档下三种落点都允许', () => {
    expect(allowDropInSortMode('tree', 'before')).toBe(true)
    expect(allowDropInSortMode('tree', 'after')).toBe(true)
    expect(allowDropInSortMode('tree', 'inner')).toBe(true)
  })

  it('非树结构档下只允许拖成子级', () => {
    for (const mode of ['updated', 'title', 'created', 'words'] as const) {
      expect(allowDropInSortMode(mode, 'before')).toBe(false)
      expect(allowDropInSortMode(mode, 'after')).toBe(false)
      expect(allowDropInSortMode(mode, 'inner')).toBe(true)
    }
  })

  it('提示文案只在非树结构档出现', () => {
    expect(sortModeDropHint('tree')).toBe('')
    expect(sortModeDropHint('words')).toContain('树结构')
  })
})

describe('sortSiblings', () => {
  it('默认按 sortOrder 排（文件夹与文档混排）', () => {
    const list = [
      node({ id: 'doc1', nodeType: 'doc', sortOrder: 1 }),
      node({ id: 'folder1', nodeType: 'folder', sortOrder: 2 }),
    ]
    expect(sortSiblings(list, false).map((n) => n.id)).toEqual(['doc1', 'folder1'])
  })

  it('文件夹优先时文件夹排前面', () => {
    const list = [
      node({ id: 'doc1', nodeType: 'doc', sortOrder: 1 }),
      node({ id: 'folder1', nodeType: 'folder', sortOrder: 2 }),
    ]
    expect(sortSiblings(list, true).map((n) => n.id)).toEqual(['folder1', 'doc1'])
  })

  it('文件夹优先时文件夹内部仍按 sortOrder', () => {
    const list = [
      node({ id: 'f2', nodeType: 'folder', sortOrder: 5 }),
      node({ id: 'f1', nodeType: 'folder', sortOrder: 3 }),
      node({ id: 'd1', nodeType: 'doc', sortOrder: 1 }),
    ]
    expect(sortSiblings(list, true).map((n) => n.id)).toEqual(['f1', 'f2', 'd1'])
  })

  it('不改原数组', () => {
    const list = [
      node({ id: 'doc1', nodeType: 'doc', sortOrder: 1 }),
      node({ id: 'folder1', nodeType: 'folder', sortOrder: 2 }),
    ]
    sortSiblings(list, true)
    expect(list.map((n) => n.id)).toEqual(['doc1', 'folder1'])
  })
})
