/**
 * 保存队列（在途合并）回归测试。
 *
 * 覆盖：合并窗口、在途挂起、失败重试、失败上报、flush 强制落盘、
 * dispose 释放、不同 key 隔离、同 key 复用、高频调用只发两笔。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  NonRetryableSaveError,
  createSaveQueue,
  disposeSaveQueue,
  flushSaveQueue,
  getSaveQueue,
  pendingCount,
  resetSaveQueues,
} from './rteSaveQueue'

interface Payload {
  body: string
}

/** 可控的发送器：手动 resolve/reject，模拟飞行中的请求。 */
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('保存请求在途合并队列', () => {
  beforeEach(() => {
    resetSaveQueues()
    vi.useFakeTimers()
  })

  afterEach(() => {
    resetSaveQueues()
    vi.useRealTimers()
  })

  it('首次排入立刻发出一次写入', async () => {
    const send = vi.fn(async () => undefined)
    const queue = createSaveQueue<Payload>({ key: 'doc-1', send })
    await queue.schedule({ body: 'a' })
    expect(send).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledWith({ body: 'a' })
  })

  it('等待方醒来时队列已空闲（isInFlight 为 false）', async () => {
    // 结算顺序回归：等待方必须在 flight 清空之后才被放行。
    // 否则调用方（如文档 store 的 saving 标志）在 await schedule() 醒来时
    // 仍看到「有在途写」，标志永远回不到 false，界面就一直卡在「保存中…」。
    const send = vi.fn(async () => undefined)
    const queue = createSaveQueue<Payload>({ key: 'doc-1', send })
    let inFlightWhenAwake: boolean | null = null
    await queue.schedule({ body: 'a' }).then(() => {
      inFlightWhenAwake = queue.isInFlight()
    })
    expect(inFlightWhenAwake).toBe(false)
    expect(queue.pendingCount()).toBe(0)
  })

  it('合并窗口内的多次排入只发一次，且发的是最新一版', async () => {
    const send = vi.fn(async () => undefined)
    const queue = createSaveQueue<Payload>({ key: 'doc-1', send, delayMs: 200 })
    const first = queue.schedule({ body: 'a' })
    const second = queue.schedule({ body: 'b' })
    const third = queue.schedule({ body: 'c' })
    expect(send).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(200)
    await Promise.all([first, second, third])
    expect(send).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledWith({ body: 'c' })
  })

  it('在途期间的新内容挂在尾巴上，等上一笔回来后合并成一次发出', async () => {
    const gates: ReturnType<typeof deferred<void>>[] = []
    let calls = 0
    const send = vi.fn(async () => {
      calls += 1
      // 只有首笔挂在闸门上，尾巴那一笔直接成功。
      if (calls === 1) {
        const gate = deferred<void>()
        gates.push(gate)
        await gate.promise
      }
    })
    const queue = createSaveQueue<Payload>({ key: 'doc-1', send })
    const first = queue.schedule({ body: 'a' })
    expect(send).toHaveBeenCalledTimes(1)
    // 上一笔还在飞：新的两次编辑都不再立刻发请求。
    const second = queue.schedule({ body: 'b' })
    const third = queue.schedule({ body: 'c' })
    expect(send).toHaveBeenCalledTimes(1)
    expect(queue.isInFlight()).toBe(true)
    gates[0].resolve()
    await vi.advanceTimersByTimeAsync(0)
    await Promise.all([first, second, third])
    // 尾巴只补发一笔，且是最新内容。
    expect(send).toHaveBeenCalledTimes(2)
    expect(send).toHaveBeenLastCalledWith({ body: 'c' })
  })

  it('同一时刻同一文档最多一笔在途写', async () => {
    const gate = deferred<void>()
    const send = vi.fn(async () => {
      await gate.promise
    })
    const queue = createSaveQueue<Payload>({ key: 'doc-1', send })
    void queue.schedule({ body: 'a' })
    void queue.schedule({ body: 'b' })
    void queue.schedule({ body: 'c' })
    await vi.advanceTimersByTimeAsync(0)
    expect(send).toHaveBeenCalledTimes(1)
    expect(queue.isInFlight()).toBe(true)
    gate.resolve()
    await vi.advanceTimersByTimeAsync(0)
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('失败时按策略重试一次', async () => {
    const send = vi
      .fn(async (_payload: Payload) => undefined)
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValueOnce(undefined)
    const onError = vi.fn()
    const queue = createSaveQueue<Payload>({ key: 'doc-1', send, retry: 1, onError })
    await queue.schedule({ body: 'a' })
    await vi.advanceTimersByTimeAsync(0)
    expect(send).toHaveBeenCalledTimes(2)
    expect(onError).not.toHaveBeenCalled()
  })

  it('重试用尽后报错给调用方、通知 onError，并把最新 payload 重新排队', async () => {
    const error = new Error('server error')
    const send = vi.fn(async () => {
      throw error
    })
    const onError = vi.fn()
    const queue = createSaveQueue<Payload>({ key: 'doc-1', send, retry: 1, onError })
    await expect(queue.schedule({ body: 'a' })).rejects.toThrow('server error')
    await vi.advanceTimersByTimeAsync(0)
    expect(send).toHaveBeenCalledTimes(2)
    expect(onError).toHaveBeenCalledWith(error, { body: 'a' })
    // 内容没有丢：仍挂在队列里等待下一次显式触发。
    expect(queue.pendingCount()).toBe(1)
    expect(pendingCount('doc-1')).toBe(1)
  })

  it('不可重试错误直接抛给调用方且不重试', async () => {
    const cause = new Error('内容已在其他地方更新')
    const send = vi.fn(async () => {
      throw new NonRetryableSaveError(cause)
    })
    const onError = vi.fn()
    const queue = createSaveQueue<Payload>({ key: 'doc-1', send, retry: 3, onError })
    await expect(queue.schedule({ body: 'a' })).rejects.toThrow('内容已在其他地方更新')
    await vi.advanceTimersByTimeAsync(0)
    expect(send).toHaveBeenCalledTimes(1)
    expect(onError).toHaveBeenCalledWith(cause, { body: 'a' })
  })

  it('flush 立刻发出挂起的内容并等待落库', async () => {
    const send = vi.fn(async () => undefined)
    const queue = createSaveQueue<Payload>({ key: 'doc-1', send, delayMs: 5000 })
    const pending = queue.schedule({ body: 'a' })
    expect(send).not.toHaveBeenCalled()
    await queue.flush()
    await pending
    expect(send).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledWith({ body: 'a' })
  })

  it('flush 会等在途写结束，并把期间新挂的内容也补发出去', async () => {
    const gate = deferred<void>()
    const send = vi.fn(async () => {
      await gate.promise
    })
    const queue = createSaveQueue<Payload>({ key: 'doc-1', send })
    void queue.schedule({ body: 'a' })
    const flushed = queue.flush()
    void queue.schedule({ body: 'b' })
    gate.resolve()
    await flushed
    await vi.advanceTimersByTimeAsync(0)
    expect(send).toHaveBeenCalledTimes(2)
    expect(send).toHaveBeenLastCalledWith({ body: 'b' })
  })

  it('dispose 后等待中的调用方收到失败，且不再补发', async () => {
    const send = vi.fn(async () => undefined)
    const queue = createSaveQueue<Payload>({ key: 'doc-1', send, delayMs: 100 })
    const pending = queue.schedule({ body: 'a' })
    queue.dispose()
    await expect(pending).rejects.toThrow('保存队列已释放')
    await vi.advanceTimersByTimeAsync(100)
    expect(send).not.toHaveBeenCalled()
  })

  it('同一个 key 复用同一队列，不同 key 互不阻塞', async () => {
    const sendA = vi.fn(async () => undefined)
    const sendB = vi.fn(async () => undefined)
    const first = createSaveQueue<Payload>({ key: 'doc-1', send: sendA })
    const again = createSaveQueue<Payload>({ key: 'doc-1', send: sendA })
    const other = getSaveQueue<Payload>('doc-2', { send: sendB })
    expect(again).toBe(first)
    expect(other).not.toBe(first)
    await first.schedule({ body: 'a' })
    await other.schedule({ body: 'b' })
    expect(sendA).toHaveBeenCalledTimes(1)
    expect(sendB).toHaveBeenCalledTimes(1)
  })

  it('并发 100 次排入只发两笔（首笔在途 + 尾巴合并一笔）', async () => {
    const gate = deferred<void>()
    const send = vi.fn(async () => {
      await gate.promise
    })
    const queue = createSaveQueue<Payload>({ key: 'doc-1', send })
    const promises: Promise<void>[] = []
    for (let i = 0; i < 100; i += 1) {
      promises.push(queue.schedule({ body: `v${i}` }))
    }
    await vi.advanceTimersByTimeAsync(0)
    expect(send).toHaveBeenCalledTimes(1)
    gate.resolve()
    await vi.advanceTimersByTimeAsync(0)
    await Promise.all(promises)
    expect(send).toHaveBeenCalledTimes(2)
    expect(send).toHaveBeenLastCalledWith({ body: 'v99' })
    expect(queue.pendingCount()).toBe(0)
    expect(queue.isInFlight()).toBe(false)
  })

  it('模块级 flushSaveQueue / disposeSaveQueue 作用于指定 key', async () => {
    const send = vi.fn(async () => undefined)
    const queue = createSaveQueue<Payload>({ key: 'doc-1', send, delayMs: 1000 })
    const pending = queue.schedule({ body: 'a' })
    await flushSaveQueue('doc-1')
    await pending
    expect(send).toHaveBeenCalledTimes(1)
    disposeSaveQueue('doc-1')
    expect(pendingCount('doc-1')).toBe(0)
  })
})
