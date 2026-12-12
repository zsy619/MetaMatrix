import { describe, expect, it } from 'vitest'
import {
  DEFAULT_ATTACHMENT_SEARCH_LIMIT,
  DEFAULT_KNOWLEDGE_SPACE_SEARCH_LIMIT,
  buildKnowledgeSpaceSearchParams,
  mergeAttachmentSearchHits,
  sameKnowledgeSpaceSearchParams,
} from './knowledgeSpaceSearch'

describe('knowledgeSpaceSearch (条 71)', () => {
  it('树内搜索与高级检索对同一筛选归一化结果一致', () => {
    const treeLike = buildKnowledgeSpaceSearchParams({
      q: ' 预算 ',
      spaceId: 'space-1',
      nodeType: 'all',
      authorId: '',
      sort: 'updated',
      limit: 30,
      includeArchived: false,
    })
    const panelLike = buildKnowledgeSpaceSearchParams({
      q: '预算',
      spaceId: 'space-1',
      limit: 30,
      includeArchived: false,
    })
    expect(sameKnowledgeSpaceSearchParams(treeLike, panelLike)).toBe(true)
    expect(treeLike).toEqual({
      q: '预算',
      spaceId: 'space-1',
      limit: 30,
      includeArchived: false,
    })
  })

  it('带类型/作者/排序时字段保留且等价', () => {
    const a = buildKnowledgeSpaceSearchParams({
      q: 'x',
      spaceId: 's',
      nodeType: 'doc',
      authorId: 'u1',
      sort: 'title',
      limit: 20,
      includeArchived: true,
    })
    const b = buildKnowledgeSpaceSearchParams({
      q: 'x',
      spaceId: 's',
      nodeType: 'doc',
      authorId: 'u1',
      sort: 'title',
      limit: 20,
      includeArchived: true,
    })
    expect(sameKnowledgeSpaceSearchParams(a, b)).toBe(true)
    expect(a.nodeType).toBe('doc')
    expect(a.sort).toBe('title')
  })

  it('默认 limit 与常量一致，供树与面板共用', () => {
    const a = buildKnowledgeSpaceSearchParams({ q: 'a' })
    const b = buildKnowledgeSpaceSearchParams({ q: 'a', limit: DEFAULT_KNOWLEDGE_SPACE_SEARCH_LIMIT })
    expect(a.limit).toBe(DEFAULT_KNOWLEDGE_SPACE_SEARCH_LIMIT)
    expect(sameKnowledgeSpaceSearchParams(a, b)).toBe(true)
  })

  it('附件命中按 nodeId 去重合并', () => {
    const base = [
      {
        nodeId: 'n1',
        documentId: 'd1',
        title: 'doc',
        summary: '',
        snippet: '',
        nodeType: 'doc',
        author: '',
        authorId: '',
        tags: '',
        updatedAt: '',
        words: 1,
      },
    ]
    const out = mergeAttachmentSearchHits(base, [
      { nodeId: 'n1', originalName: 'dup.pdf', mimeType: 'application/pdf' },
      { nodeId: 'n2', originalName: 'a.pdf', mimeType: 'application/pdf' },
    ], 'sp')
    expect(out).toHaveLength(2)
    expect(out[1].nodeType).toBe('attachment')
    expect(out[1].title).toBe('a.pdf')
  })
})

describe('附件检索默认 limit', () => {
  it('与主检索默认一致为 30', () => {
    expect(DEFAULT_ATTACHMENT_SEARCH_LIMIT).toBe(DEFAULT_KNOWLEDGE_SPACE_SEARCH_LIMIT)
    expect(DEFAULT_ATTACHMENT_SEARCH_LIMIT).toBe(30)
  })
})

