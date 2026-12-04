import { describe, expect, it } from 'vitest'
import {
  TREE_TYPE_FILTERS,
  filterTreeByType,
  keepMissingSummary,
  isTreeTypeFilter,
  matchesTypeFilter,
  splitHighlight,
  titleHasMatch,
  treeTypeFilterOption,
} from './knowledgeTreeFilter'

type Node = {
  id: string
  node: { nodeType: 'folder' | 'doc' | 'note' | 'canvas' | 'sheet' | 'mindmap' | 'attachment' }
  children?: Node[]
}

function tree(): Node[] {
  return [
    {
      id: 'f1',
      node: { nodeType: 'folder' },
      children: [
        { id: 'd1', node: { nodeType: 'doc' } },
        { id: 'c1', node: { nodeType: 'canvas' } },
      ],
    },
    {
      id: 'f2',
      node: { nodeType: 'folder' },
      children: [{ id: 's1', node: { nodeType: 'sheet' } }],
    },
    { id: 'd2', node: { nodeType: 'doc' } },
  ]
}

describe('knowledgeTreeFilter · 类型过滤器', () => {
  it('全部过滤不改动树', () => {
    const input = tree()
    expect(filterTreeByType(input, 'all')).toBe(input)
  })

  it('按类型过滤只保留命中节点，命中的父级作为容器保留', () => {
    const out = filterTreeByType(tree(), 'sheet')
    expect(out.map((n) => n.id)).toEqual(['f2'])
    expect(out[0].children?.map((n) => n.id)).toEqual(['s1'])
  })

  it('文档过滤把 note 也算作文档', () => {
    const input: Node[] = [
      { id: 'n1', node: { nodeType: 'note' } },
      { id: 'c1', node: { nodeType: 'canvas' } },
    ]
    expect(filterTreeByType(input, 'doc').map((n) => n.id)).toEqual(['n1'])
  })

  it('没有任何命中时返回空数组', () => {
    const input: Node[] = [{ id: 'd1', node: { nodeType: 'doc' } }]
    expect(filterTreeByType(input, 'mindmap')).toEqual([])
  })

  it('不过滤时保留没有 children 字段的节点形状', () => {
    const input: Node[] = [{ id: 'c1', node: { nodeType: 'canvas' } }]
    const out = filterTreeByType(input, 'canvas')
    expect(out[0].children).toBeUndefined()
  })
})

describe('knowledgeTreeFilter · 匹配判定', () => {
  it('all 命中一切', () => {
    expect(matchesTypeFilter('attachment', 'all')).toBe(true)
  })

  it('按类型判定', () => {
    expect(matchesTypeFilter('canvas', 'canvas')).toBe(true)
    expect(matchesTypeFilter('doc', 'canvas')).toBe(false)
    expect(matchesTypeFilter('mindmap', 'mindmap')).toBe(true)
  })

  it('选项表覆盖全部 5 个过滤器，顺序固定', () => {
    expect(TREE_TYPE_FILTERS.map((o) => o.value)).toEqual([
      'all',
      'doc',
      'canvas',
      'sheet',
      'mindmap',
    ])
    expect(TREE_TYPE_FILTERS.map((o) => o.label)).toEqual(['全部', '文档', '画布', '表格', '脑图'])
  })

  it('未知过滤器回退到「全部」', () => {
    expect(treeTypeFilterOption('nope' as never).value).toBe('all')
    expect(isTreeTypeFilter('nope')).toBe(false)
    expect(isTreeTypeFilter('sheet')).toBe(true)
  })
})

describe('keepMissingSummary', () => {
  it('留下无摘要的内容，并带上父文件夹', () => {
    const nodes = [
      { id: 'f', parentId: null, nodeType: 'folder', summary: '' },
      { id: 'a', parentId: 'f', nodeType: 'doc', summary: '' },
      { id: 'b', parentId: 'f', nodeType: 'doc', summary: '有摘要' },
    ]
    expect(keepMissingSummary(nodes).map((node) => node.id)).toEqual(['f', 'a'])
  })
})

describe('knowledgeTreeFilter · 行内高亮', () => {
  it('无关键词时整段返回且不命中', () => {
    expect(splitHighlight('需求文档', '')).toEqual([{ text: '需求文档', hit: false }])
  })

  it('命中片段单独成段', () => {
    expect(splitHighlight('需求文档', '文档')).toEqual([
      { text: '需求', hit: false },
      { text: '文档', hit: true },
    ])
  })

  it('大小写不敏感', () => {
    expect(splitHighlight('API 文档', 'api')).toEqual([
      { text: 'API', hit: true },
      { text: ' 文档', hit: false },
    ])
  })

  it('多次命中全部标出', () => {
    const segs = splitHighlight('文档A文档B', '文档')
    expect(segs.filter((s) => s.hit).length).toBe(2)
    expect(segs.map((s) => s.text).join('')).toBe('文档A文档B')
  })

  it('特殊字符按字面量处理，不当作正则', () => {
    expect(splitHighlight('a+b', 'a+b')).toEqual([{ text: 'a+b', hit: true }])
  })

  it('titleHasMatch 判定命中', () => {
    expect(titleHasMatch('需求文档', '文档')).toBe(true)
    expect(titleHasMatch('需求文档', '画布')).toBe(false)
    expect(titleHasMatch('', '文档')).toBe(false)
  })
})
