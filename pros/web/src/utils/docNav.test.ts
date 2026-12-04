import { describe, expect, it } from 'vitest'
import { neighborsForSurface } from './docNav'

describe('文档相邻导航', () => {
  it('正文里保留上一篇和下一篇', () => {
    expect(neighborsForSurface('doc', 'prev', 'next')).toEqual({ prevId: 'prev', nextId: 'next' })
  })

  it('分享页不露出未分享的相邻文档', () => {
    expect(neighborsForSurface('share', 'prev', 'next')).toEqual({ prevId: '', nextId: '' })
  })
})
