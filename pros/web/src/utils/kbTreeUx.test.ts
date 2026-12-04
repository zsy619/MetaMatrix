import { describe, expect, it } from 'vitest'
import {
  nodePathLabel,
  omitArchivedOnlyDocuments,
  quickCreateIndexFromDigit,
} from './kbTreeUx'

describe('nodePathLabel', () => {
  const nodes = [
    { id: 'a', parentId: null, title: '画布' },
    { id: 'b', parentId: 'a', title: 'STAR' },
  ]

  it('从根拼到当前节点', () => {
    expect(nodePathLabel(nodes, 'b')).toBe('画布 / STAR')
  })

  it('父级缺失时停在能走到的地方', () => {
    expect(nodePathLabel([{ id: 'b', parentId: 'gone', title: 'STAR' }], 'b')).toBe('STAR')
  })
})

describe('quickCreateIndexFromDigit', () => {
  it('1 是第一张卡片，0 和字母无效', () => {
    expect(quickCreateIndexFromDigit('1')).toBe(0)
    expect(quickCreateIndexFromDigit('9')).toBe(8)
    expect(quickCreateIndexFromDigit('0')).toBeNull()
    expect(quickCreateIndexFromDigit('a')).toBeNull()
  })
})

describe('omitArchivedOnlyDocuments', () => {
  const hits = [{ documentId: 'live' }, { documentId: 'archived' }, { documentId: 'loose' }]

  it('默认丢掉只有归档节点的文档', () => {
    const kept = omitArchivedOnlyDocuments(
      hits,
      new Set(['live']),
      new Set(['archived', 'live']),
      false,
    )
    expect(kept.map((hit) => hit.documentId)).toEqual(['live', 'loose'])
  })

  it('打开包含归档后原样返回', () => {
    expect(omitArchivedOnlyDocuments(hits, new Set(), new Set(['archived']), true)).toEqual(hits)
  })
})
