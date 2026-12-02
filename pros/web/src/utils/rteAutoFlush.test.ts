import { describe, expect, it, vi } from 'vitest'
import { createAutoFlush, DEFAULT_AUTO_FLUSH_INTERVAL_MS } from './rteAutoFlush'

/** 可控的假定时器：记录排期任务，手动触发。 */
function createFakeScheduler() {
  const tasks: Array<{ fn: () => void; ms: number; id: number }> = []
  let nextId = 0
  return {
    schedule: (fn: () => void, ms: number) => {
      const id = ++nextId
      tasks.push({ fn, ms, id })
      return () => {
        const index = tasks.findIndex((task) => task.id === id)
        if (index >= 0) tasks.splice(index, 1)
      }
    },
    /** 触发当前排期任务 */
    tick() {
      const task = tasks.shift()
      task?.fn()
    },
    pending: () => tasks.length,
    lastDelay: () => tasks[tasks.length - 1]?.ms ?? 0,
  }
}

describe('rteAutoFlush · 长时编辑强制落盘', () => {
  it('默认间隔是 5 分钟', () => {
    expect(DEFAULT_AUTO_FLUSH_INTERVAL_MS).toBe(300000)
  })

  it('到点且存在未保存内容时触发一次落盘', async () => {
    const scheduler = createFakeScheduler()
    const flush = vi.fn()
    const autoFlush = createAutoFlush({
      intervalMs: 1000,
      hasUnsaved: () => true,
      flush,
      schedule: scheduler.schedule,
    })
    autoFlush.start()
    expect(scheduler.lastDelay()).toBe(1000)
    scheduler.tick()
    await Promise.resolve()
    expect(flush).toHaveBeenCalledTimes(1)
    expect(autoFlush.flushCount()).toBe(1)
    expect(autoFlush.lastFlushAt()).not.toBeNull()
  })

  it('没有未保存内容时跳过落盘', async () => {
    const scheduler = createFakeScheduler()
    const flush = vi.fn()
    const autoFlush = createAutoFlush({
      intervalMs: 1000,
      hasUnsaved: () => false,
      flush,
      schedule: scheduler.schedule,
    })
    autoFlush.start()
    scheduler.tick()
    await Promise.resolve()
    expect(flush).not.toHaveBeenCalled()
    expect(autoFlush.flushCount()).toBe(0)
  })

  it('落盘后自动排下一轮', async () => {
    const scheduler = createFakeScheduler()
    const autoFlush = createAutoFlush({
      intervalMs: 1000,
      hasUnsaved: () => true,
      flush: () => {},
      schedule: scheduler.schedule,
    })
    autoFlush.start()
    expect(scheduler.pending()).toBe(1)
    scheduler.tick()
    await Promise.resolve()
    expect(scheduler.pending()).toBe(1)
  })

  it('暂停后不再触发，恢复后重新计满一个间隔', async () => {
    const scheduler = createFakeScheduler()
    const flush = vi.fn()
    const autoFlush = createAutoFlush({
      intervalMs: 1000,
      hasUnsaved: () => true,
      flush,
      schedule: scheduler.schedule,
    })
    autoFlush.start()
    autoFlush.pause()
    expect(autoFlush.isPaused()).toBe(true)
    expect(scheduler.pending()).toBe(0)
    autoFlush.resume()
    expect(autoFlush.isPaused()).toBe(false)
    expect(scheduler.pending()).toBe(1)
    scheduler.tick()
    await Promise.resolve()
    expect(flush).toHaveBeenCalledTimes(1)
  })

  it('stop 后彻底停止调度', () => {
    const scheduler = createFakeScheduler()
    const autoFlush = createAutoFlush({
      intervalMs: 1000,
      hasUnsaved: () => true,
      flush: () => {},
      schedule: scheduler.schedule,
    })
    autoFlush.start()
    autoFlush.stop()
    expect(autoFlush.isRunning()).toBe(false)
    expect(scheduler.pending()).toBe(0)
  })

  it('落盘进行中不会并发重入', async () => {
    const scheduler = createFakeScheduler()
    const resolvers: Array<() => void> = []
    const flush = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolvers.push(resolve)
        }),
    )
    const autoFlush = createAutoFlush({
      intervalMs: 1000,
      hasUnsaved: () => true,
      flush,
      schedule: scheduler.schedule,
    })
    autoFlush.start()
    scheduler.tick()
    await Promise.resolve()
    expect(flush).toHaveBeenCalledTimes(1)
    // 落盘还没结束时再次触发，应被锁挡住
    const second = await autoFlush.flushNow()
    expect(second).toBe(false)
    expect(flush).toHaveBeenCalledTimes(1)
    for (const resolve of resolvers) resolve()
  })

  it('落盘失败会走 onError，不影响后续调度', async () => {
    const scheduler = createFakeScheduler()
    const onError = vi.fn()
    const autoFlush = createAutoFlush({
      intervalMs: 1000,
      hasUnsaved: () => true,
      flush: () => {
        throw new Error('save failed')
      },
      onError,
      schedule: scheduler.schedule,
    })
    autoFlush.start()
    scheduler.tick()
    await Promise.resolve()
    await Promise.resolve()
    expect(onError).toHaveBeenCalledTimes(1)
    expect(autoFlush.flushCount()).toBe(0)
    expect(scheduler.pending()).toBe(1)
  })

  it('手动 flushNow 走同一把锁', async () => {
    const flush = vi.fn()
    const autoFlush = createAutoFlush({
      intervalMs: 1000,
      hasUnsaved: () => true,
      flush,
      schedule: () => () => {},
    })
    const ok = await autoFlush.flushNow()
    expect(ok).toBe(true)
    expect(flush).toHaveBeenCalledTimes(1)
    expect(autoFlush.flushCount()).toBe(1)
  })
})
