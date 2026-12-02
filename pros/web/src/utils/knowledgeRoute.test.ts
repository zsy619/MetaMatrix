import { describe, expect, it } from 'vitest'
import { keepKnowledgeSpace } from './knowledgeRoute'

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
