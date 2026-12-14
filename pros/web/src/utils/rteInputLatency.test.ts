import { describe, expect, it } from 'vitest'
import {
  createInputLatencyProbe,
  createInputLatencyRecorder,
  DEFAULT_INPUT_LATENCY_BUDGET_MS,
  DEFAULT_KEYDOWN_TTL_MS,
  getInputLatencyMetrics,
  recordInputLatency,
  resetInputLatencyMetrics,
  subscribeInputLatency,
} from './rteInputLatency'

describe('rteInputLatency · 统计器', () => {
  it('记录样本后能读出中位 / 最差 / 超预算数', () => {
    const rec = createInputLatencyRecorder({ budgetMs: 50 })
    rec.record(10)
    rec.record(20)
    rec.record(30)
    const snap = rec.snapshot()
    expect(snap.count).toBe(3)
    expect(snap.p50Ms).toBe(20)
    expect(snap.maxMs).toBe(30)
    expect(snap.avgMs).toBe(20)
    expect(snap.overBudgetCount).toBe(0)
    expect(snap.lastMs).toBe(30)
  })

  it('超过预算的样本单独计数', () => {
    const rec = createInputLatencyRecorder({ budgetMs: 50 })
    rec.record(10)
    rec.record(51)
    rec.record(120)
    const snap = rec.snapshot()
    expect(snap.overBudgetCount).toBe(2)
    expect(snap.maxMs).toBe(120)
  })

  it('非法样本被忽略', () => {
    const rec = createInputLatencyRecorder()
    rec.record(Number.NaN)
    rec.record(-1)
    rec.record(Number.POSITIVE_INFINITY)
    expect(rec.snapshot().count).toBe(0)
  })

  it('样本上限是环形缓冲，不会无限增长', () => {
    const rec = createInputLatencyRecorder({ maxSamples: 3 })
    for (let i = 1; i <= 10; i += 1) rec.record(i)
    const snap = rec.snapshot()
    expect(snap.count).toBe(3)
    // 最近三个是 8/9/10
    expect(snap.p50Ms).toBe(9)
    expect(snap.maxMs).toBe(10)
  })

  it('reset 后归零', () => {
    const rec = createInputLatencyRecorder()
    rec.record(10)
    rec.reset()
    const snap = rec.snapshot()
    expect(snap.count).toBe(0)
    expect(snap.lastMs).toBeNull()
    expect(snap.maxMs).toBe(0)
  })

  it('默认预算是 50ms', () => {
    expect(DEFAULT_INPUT_LATENCY_BUDGET_MS).toBe(50)
  })

  it('订阅者在记录后收到通知，取消订阅后不再收到', () => {
    const rec = createInputLatencyRecorder()
    let hits = 0
    const off = rec.subscribe(() => {
      hits += 1
    })
    rec.record(10)
    expect(hits).toBeGreaterThan(0)
    const before = hits
    off()
    rec.record(20)
    expect(hits).toBe(before)
  })
})

/** 模拟一帧的间隔（毫秒）：rAF 回调发生在 DOM 写入之后约一帧。 */
const FRAME_DELAY = 16

/** 可控时钟 + 可控帧队列。 */
function makeHarness() {
  let clock = 0
  const frames: Array<(timestamp: number) => void> = []
  const recorded: number[] = []
  const probe = createInputLatencyProbe(
    {
      now: () => clock,
      raf: (cb) => {
        frames.push(cb)
        return frames.length
      },
      caf: () => undefined,
    },
    (ms) => recorded.push(ms),
  )
  return {
    probe,
    recorded,
    get clock() {
      return clock
    },
    set clock(v: number) {
      clock = v
    },
    /** 执行所有待跑的帧回调（并把时钟推进一帧）。 */
    runFrames() {
      const pending = frames.splice(0, frames.length)
      if (!pending.length) return
      clock += FRAME_DELAY
      pending.forEach((cb) => cb(clock))
    },
    get pendingFrames() {
      return frames.length
    },
  }
}

describe('rteInputLatency · 页内探针', () => {
  it('keydown 与 DOM 渲染配对后产出一个样本', () => {
    const h = makeHarness()
    h.clock = 1000
    h.probe.markKeydown()
    h.clock = 1012
    h.probe.markDomRendered()
    expect(h.recorded).toHaveLength(0)
    h.runFrames()
    expect(h.recorded).toEqual([12 + FRAME_DELAY])
  })

  it('没有 keydown 时 DOM 渲染不产出样本', () => {
    const h = makeHarness()
    h.probe.markDomRendered()
    h.runFrames()
    expect(h.recorded).toHaveLength(0)
  })

  it('连续按键不会互相取消帧 —— 每次 DOM 更新各记一个样本', () => {
    // 回归：早期版本每次都 cancelAnimationFrame，连续按键只剩最后一个样本。
    const h = makeHarness()
    for (let i = 0; i < 5; i += 1) {
      h.clock = i * 100
      h.probe.markKeydown()
      h.clock = i * 100 + 4
      h.probe.markDomRendered()
      h.runFrames() // 浏览器里 rAF 会在下一次按键前触发
    }
    expect(h.recorded).toEqual([4 + FRAME_DELAY, 4 + FRAME_DELAY, 4 + FRAME_DELAY, 4 + FRAME_DELAY, 4 + FRAME_DELAY])
  })

  it('一次 DOM 更新只配一个样本（先进先出）', () => {
    const h = makeHarness()
    h.clock = 0
    h.probe.markKeydown()
    h.clock = 2
    h.probe.markKeydown()
    h.clock = 5
    h.probe.markDomRendered()
    h.runFrames()
    // 取最早那个按键（t0=0）配对
    expect(h.recorded).toEqual([5 + FRAME_DELAY])
  })

  it('过期的按键被丢弃，不会配出假的长延迟', () => {
    // 回归：实测出现过 max = 173411ms 的假样本（很老的 t0 配上了很晚的 DOM 更新）。
    const h = makeHarness()
    h.clock = 0
    h.probe.markKeydown() // 一个不会产生 DOM 变化的按键
    h.clock = DEFAULT_KEYDOWN_TTL_MS * 10
    h.probe.markDomRendered()
    h.runFrames()
    expect(h.recorded).toHaveLength(0)
  })

  it('过期按键被丢弃后，新按键仍能正常配对', () => {
    const h = makeHarness()
    h.clock = 0
    h.probe.markKeydown()
    h.clock = DEFAULT_KEYDOWN_TTL_MS * 10
    h.probe.markKeydown()
    h.clock = DEFAULT_KEYDOWN_TTL_MS * 10 + 6
    h.probe.markDomRendered()
    h.runFrames()
    expect(h.recorded).toEqual([6 + FRAME_DELAY])
  })

  it('没有 keydown 时，beforeinput 能补一个起点', () => {
    // 回归：自动化工具可能只派发 input / beforeinput，不派发 keydown，
    // 实测踩过 keydowns 恒为 0、样本全丢。
    const h = makeHarness()
    h.clock = 100
    h.probe.markInput()
    h.clock = 108
    h.probe.markDomRendered()
    h.runFrames()
    expect(h.recorded).toEqual([8 + FRAME_DELAY])
  })

  it('keydown 已经记过起点时，beforeinput 不重复补', () => {
    const h = makeHarness()
    h.clock = 100
    h.probe.markKeydown()
    h.clock = 102
    h.probe.markInput()
    h.clock = 108
    h.probe.markDomRendered()
    h.runFrames()
    expect(h.recorded).toEqual([8 + FRAME_DELAY])
  })

  it('dispose 后不再产出样本', () => {
    const h = makeHarness()
    h.probe.markKeydown()
    h.probe.dispose()
    h.probe.markDomRendered()
    h.runFrames()
    expect(h.recorded).toHaveLength(0)
  })
})

describe('rteInputLatency · 模块级默认实例', () => {
  it('模块级记录与读取走同一份数据', () => {
    resetInputLatencyMetrics()
    recordInputLatency(12)
    recordInputLatency(18)
    const snap = getInputLatencyMetrics()
    expect(snap.count).toBe(2)
    // 分位取 ceil(0.5 * 2) - 1 = 0 → 排序后第一个样本
    expect(snap.p50Ms).toBe(12)
    expect(snap.maxMs).toBe(18)
    resetInputLatencyMetrics()
  })

  it('模块级订阅可用', () => {
    resetInputLatencyMetrics()
    let hits = 0
    const off = subscribeInputLatency(() => {
      hits += 1
    })
    recordInputLatency(5)
    expect(hits).toBeGreaterThan(0)
    off()
    resetInputLatencyMetrics()
  })
})
