import { describe, expect, it } from 'vitest'
import { createErrorReporter, fingerprint, type ReportedError } from './errorReport'

function setup(opts: { fail?: boolean; ignore?: (e: unknown) => boolean } = {}) {
  const sent: ReportedError[][] = []
  const timers: (() => void)[] = []
  const reporter = createErrorReporter({
    send: async (batch) => {
      if (opts.fail) throw new Error('offline')
      sent.push(batch)
    },
    schedule: (fn) => {
      timers.push(fn)
      return () => {
        const i = timers.indexOf(fn)
        if (i >= 0) timers.splice(i, 1)
      }
    },
    location: () => 'http://x/y',
    ignore: opts.ignore,
  })
  return { reporter, sent, timers }
}

describe('fingerprint', () => {
  it('忽略行列号差异', () => {
    expect(fingerprint('boom', 'Error: boom\n    at f (a.js:10:5)')).toBe(fingerprint('boom', 'Error: boom\n    at f (a.js:99:1)'))
  })
})

describe('createErrorReporter', () => {
  it('同指纹合并计数，只发一条', async () => {
    const { reporter, sent, timers } = setup()
    const err = new Error('boom')
    reporter.report(err, 'window')
    reporter.report(err, 'window')
    reporter.report(err, 'window')
    expect(timers).toHaveLength(1)
    await reporter.flush()
    expect(sent).toHaveLength(1)
    expect(sent[0]).toHaveLength(1)
    expect(sent[0]![0]).toMatchObject({ message: 'boom', count: 3, source: 'window', url: 'http://x/y' })
  })

  it('字符串与对象也能描述；空消息不上报', async () => {
    const { reporter, sent } = setup()
    reporter.report('纯字符串', 'promise')
    reporter.report({ code: 1 }, 'promise')
    reporter.report('', 'promise')
    await reporter.flush()
    expect(sent[0]!.map((e) => e.message)).toEqual(['纯字符串', '{"code":1}'])
  })

  it('ignore 命中的不上报', async () => {
    const { reporter, sent } = setup({ ignore: (e) => e instanceof TypeError })
    reporter.report(new TypeError('skip'), 'vue')
    await reporter.flush()
    expect(sent).toHaveLength(0)
    expect(reporter.pendingCount()).toBe(0)
  })

  it('发送失败不抛错也不重发同一批', async () => {
    const { reporter } = setup({ fail: true })
    reporter.report(new Error('x'), 'vue')
    await expect(reporter.flush()).resolves.toBeUndefined()
    expect(reporter.pendingCount()).toBe(0)
  })

  it('超过批量上限时分批发出', async () => {
    const { reporter, sent, timers } = setup()
    for (let i = 0; i < 25; i += 1) reporter.report(new Error(`e${i}`), 'vue')
    await reporter.flush()
    expect(sent[0]).toHaveLength(20)
    expect(reporter.pendingCount()).toBe(5)
    expect(timers.length).toBeGreaterThan(0)
  })
})
