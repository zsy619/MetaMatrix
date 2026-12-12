import { describe, expect, it } from 'vitest'
import {
  buildGraphExportPayload,
  findGraphNodeByDocumentId,
  graphNodeDimmed,
  graphSelectionSearchTitle,
  matchGraphNodeIdsByQuery,
} from './kbGraphLoop'

const nodes = [
  { id: '1', title: '产品手册', nodeType: 'doc', documentId: 'd1' },
  { id: '2', title: '路线图画布', nodeType: 'canvas', documentId: 'd2' },
  { id: '3', title: '需求表', nodeType: 'sheet', documentId: null },
]
const edges = [
  { source: '1', target: '2' },
  { source: '2', target: '3' },
  { source: '1', target: '9' },
]

describe('kbGraphLoop', () => {
  it('filters by type and query', () => {
    const matched = matchGraphNodeIdsByQuery(nodes, '画布')
    expect([...matched!]).toEqual(['2'])
    expect(graphNodeDimmed(nodes[0], { typeFilter: 'canvas' })).toBe(true)
    expect(graphNodeDimmed(nodes[1], { typeFilter: 'canvas', matchedIds: matched })).toBe(false)
    expect(graphNodeDimmed(nodes[2], { matchedIds: matched })).toBe(true)
  })

  it('finds by documentId and builds export of visible subgraph', () => {
    expect(findGraphNodeByDocumentId(nodes, 'd2')?.id).toBe('2')
    const payload = buildGraphExportPayload(nodes, edges, (n) => n.nodeType === 'sheet', '2026-12-11T12:00:00.000Z')
    expect(payload.nodes.map((n) => n.id)).toEqual(['1', '2'])
    expect(payload.edges).toEqual([{ source: '1', target: '2' }])
    expect(payload.exportedAt).toBe('2026-12-11T12:00:00.000Z')
  })

  it('maps selection to search title', () => {
    expect(graphSelectionSearchTitle(nodes, '1')).toBe('产品手册')
    expect(graphSelectionSearchTitle(nodes, null)).toBeUndefined()
  })
})
