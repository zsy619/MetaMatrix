import { describe, expect, it, vi } from 'vitest'
import {
  createRteErrorReporter,
  errorFingerprint,
  installRteErrorReporter,
  summarizeError,
  type RteReportedError,
} from './rteErrorReporter'

describe('rteErrorReporter · 错误摘要与指纹', () => {
  it('生成用户可见摘要', () => {
    expect(summarizeError(new TypeError('x is not a function'))).toBe('TypeError: x is not a function')
    expect(summarizeError('boom')).toBe('boom')
    expect(summarizeError({ a: 1 })).toBe('{"a":1}')
  })

  it('摘要限制长度', () => {
    const summary = summarizeError(new Error('x'.repeat(300)), 20)
    expect(summary.length).toBeLessThanOrEqual(21)
    expect(summary.endsWith('…')).toBe(true)
  })

  it('同消息同堆栈得到同一指纹', () => {
    const stack = 'Error: boom\n    at foo (a.js:1:2)'
    expect(errorFingerprint('boom', stack)).toBe(errorFingerprint('boom', stack))
    expect(errorFingerprint('boom', stack)).not.toBe(errorFingerprint('other', stack))
  })

  it('同指纹错误合并计数', async () => {
    const send = vi.fn(async (_errors: RteReportedError[]) => {})
    const reporter = createRteErrorReporter({
      send,
      flushMs: 100000,
      location: () => '/documents/doc-1',
      getContext: () => ({ docId: 'doc-1', path: '/documents/doc-1' }),
    })
    const error = new Error('boom')
    reporter.report(error, 'rte:window')
    reporter.report(error, 'rte:window')
    expect(reporter.pendingCount()).toBe(1)
    await reporter.flush()
    expect(send).toHaveBeenCalledTimes(1)
    const batch = send.mock.calls[0][0]
    expect(batch[0].count).toBe(2)
  })

  it('携带文档 id、页面路径与摘要', async () => {
    const send = vi.fn(async (_errors: RteReportedError[]) => {})
    const reporter = createRteErrorReporter({
      send,
      flushMs: 100000,
      location: () => '/documents/doc-1',
      getContext: () => ({ docId: 'doc-1', path: '/documents/doc-1' }),
    })
    reporter.report(new Error('boom'), 'rte:window')
    await reporter.flush()
    const batch = send.mock.calls[0][0]
    expect(batch[0].docId).toBe('doc-1')
    expect(batch[0].path).toBe('/documents/doc-1')
    expect(batch[0].summary).toBe('Error: boom')
    expect(batch[0].url).toContain('doc=doc-1')
    expect(batch[0].source).toBe('rte:window')
  })

  it('ignore 命中的错误不上报', () => {
    const send = vi.fn(async () => {})
    const reporter = createRteErrorReporter({
      send,
      flushMs: 100000,
      ignore: () => true,
    })
    reporter.report(new Error('boom'), 'rte:window')
    expect(reporter.pendingCount()).toBe(0)
  })

  it('发送失败不会抛错，也不会留下队列', async () => {
    const send = vi.fn(async () => {
      throw new Error('network down')
    })
    const reporter = createRteErrorReporter({ send, flushMs: 100000 })
    reporter.report(new Error('boom'), 'rte:window')
    await expect(reporter.flush()).resolves.toBeUndefined()
    expect(reporter.pendingCount()).toBe(0)
  })

  it('空队列时 flush 不发送', async () => {
    const send = vi.fn(async () => {})
    const reporter = createRteErrorReporter({ send, flushMs: 100000 })
    await reporter.flush()
    expect(send).not.toHaveBeenCalled()
  })
})

describe('rteErrorReporter · 全局安装', () => {
  it('node 环境（没有 window）安全返回空卸载函数', () => {
    const uninstall = installRteErrorReporter()
    expect(typeof uninstall).toBe('function')
    expect(() => uninstall()).not.toThrow()
  })
})
