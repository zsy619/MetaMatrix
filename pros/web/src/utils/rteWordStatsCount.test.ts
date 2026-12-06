import { describe, expect, it } from 'vitest'
import { countTextStats } from './rteWordStatsCount'
import { createWordStatsClient } from './rteWordStatsClient'

describe('字数统计纯计算', () => {
  it('空文本返回全 0', () => {
    expect(countTextStats('')).toEqual({ lines: 0, cjk: 0, asciiWords: 0 })
  })

  it('中文字数与西文单词分开统计', () => {
    const stats = countTextStats('知识库 hello world\n第二行')
    expect(stats.cjk).toBe(6)
    expect(stats.asciiWords).toBe(2)
    expect(stats.lines).toBe(2)
  })

  it('中文不算西文单词', () => {
    expect(countTextStats('知识库').asciiWords).toBe(0)
  })
})

describe('字数统计客户端（无 Worker 环境回落）', () => {
  it('Worker 不可用时同步算出同样的口径', async () => {
    const client = createWordStatsClient()
    const extra = await client.request('知识库 hello', 2, 1)
    expect(extra.paragraphs).toBe(2)
    expect(extra.headings).toBe(1)
    expect(extra.cjk).toBe(3)
    expect(extra.asciiWords).toBe(1)
    expect(extra.lines).toBe(1)
    client.dispose()
  })

  it('dispose 之后仍然给出可用结果', async () => {
    const client = createWordStatsClient()
    client.dispose()
    const extra = await client.request('abc', 1, 0)
    expect(extra.asciiWords).toBe(1)
  })
})
