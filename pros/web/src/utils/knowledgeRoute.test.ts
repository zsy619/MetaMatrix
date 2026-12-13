import { describe, expect, it } from 'vitest'
import {
  KB_SPLIT_QUERY_KEY,
  buildCanvasOpenLocation,
  buildKnowledgeNodeOpenQuery,
  clearKnowledgeNodeOpenQuery,
  keepKnowledgeSpace,
  parseKbSplitQuery,
  parseKnowledgeNodeOpenQuery,
  resolveCanvasTemplateParam,
  withKbSplitQuery,
} from './knowledgeRoute'

describe('知识库路由', () => {
  it('点目录时保留当前知识库', () => {
    expect(keepKnowledgeSpace({ space: '研发笔记', q: '会议' }, '研发笔记')).toEqual({
      space: '研发笔记',
      q: '会议',
    })
  })

  it('没有选中知识库时不带 space', () => {
    expect(keepKnowledgeSpace({ q: '会议' }, '')).toEqual({ q: '会议' })
  })
})

describe('画布打开器路由', () => {
  it('把 canvas_type 下划线归一成模板 id，并带上 documentId', () => {
    expect(resolveCanvasTemplateParam({ documentCanvasType: 'dual_triangle' })).toBe('dual-triangle')
    expect(
      buildCanvasOpenLocation({
        documentId: 'doc-1',
        documentTemplateId: '',
        documentCanvasType: 'dual_triangle',
      }),
    ).toEqual({
      name: 'canvas',
      params: { templateId: 'dual-triangle' },
      query: { documentId: 'doc-1' },
    })
  })

  it('优先 documentTemplateId；缺模板或文档 id 时返回 null', () => {
    expect(
      buildCanvasOpenLocation({
        documentId: 'doc-2',
        documentTemplateId: 'lean-canvas',
        documentCanvasType: 'ignored',
      })?.params.templateId,
    ).toBe('lean-canvas')
    expect(buildCanvasOpenLocation({ documentId: 'doc-2' })).toBeNull()
    expect(buildCanvasOpenLocation({ documentTemplateId: 'lean-canvas' })).toBeNull()
  })
})

describe('结构化节点深链', () => {
  it('写入 node + nt，并保留 space', () => {
    expect(
      buildKnowledgeNodeOpenQuery({ space: 's1', q: 'x' }, 's1', { id: 'n-sheet', nodeType: 'sheet' }),
    ).toEqual({ space: 's1', q: 'x', node: 'n-sheet', nt: 'sheet' })
  })

  it('解析与清理', () => {
    expect(parseKnowledgeNodeOpenQuery({ node: 'n1', nt: 'mindmap' })).toEqual({
      nodeId: 'n1',
      nodeType: 'mindmap',
    })
    expect(parseKnowledgeNodeOpenQuery({ q: 'only' })).toBeNull()
    expect(clearKnowledgeNodeOpenQuery({ space: 's1', node: 'n1', nt: 'sheet' }, 's1')).toEqual({
      space: 's1',
    })
  })
})

describe('结构化节点深链 round-trip（条 98）', () => {
  it('sheet/mindmap/attachment/canvas 写入后再解析一致', () => {
    for (const nt of ['sheet', 'mindmap', 'attachment', 'canvas'] as const) {
      const q = buildKnowledgeNodeOpenQuery({ space: 's1' }, 's1', { id: 'n-' + nt, nodeType: nt })
      expect(q.node).toBe('n-' + nt)
      expect(q.nt).toBe(nt)
      expect(parseKnowledgeNodeOpenQuery(q)).toEqual({ nodeId: 'n-' + nt, nodeType: nt })
      expect(clearKnowledgeNodeOpenQuery(q, 's1')).toEqual({ space: 's1' })
    }
  })
})

describe('分屏深链（清单 004）', () => {
  it('参数 key 是 split', () => {
    expect(KB_SPLIT_QUERY_KEY).toBe('split')
  })

  it('解析出分屏文档 id', () => {
    expect(parseKbSplitQuery({ split: 'doc-1' })).toBe('doc-1')
    expect(parseKbSplitQuery({ split: ['doc-2', 'doc-3'] })).toBe('doc-2')
  })

  it('没有或空白时返回空串', () => {
    expect(parseKbSplitQuery({})).toBe('')
    expect(parseKbSplitQuery({ split: '  ' })).toBe('')
    expect(parseKbSplitQuery({ split: [] })).toBe('')
  })

  it('写入时保留其它参数与知识库', () => {
    const next = withKbSplitQuery({ space: 's1', node: 'n1' }, 's2', 'doc-1')
    expect(next.split).toBe('doc-1')
    expect(next.space).toBe('s2')
    expect(next.node).toBe('n1')
  })

  it('关闭时是删 key 而不是置空串（空串会被 vue-router 写进 URL）', () => {
    const next = withKbSplitQuery({ split: 'doc-1', space: 's1' }, 's1', '')
    expect('split' in next).toBe(false)
    expect(next.space).toBe('s1')
  })

  it('空值参数不会被带过去', () => {
    const next = withKbSplitQuery({ space: '', other: '' }, 's1', 'doc-1')
    expect(next.other).toBeUndefined()
    expect(next.space).toBe('s1')
  })
})
