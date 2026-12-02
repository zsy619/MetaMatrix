import { describe, expect, it, vi } from 'vitest'
import {
  createFrameBudgetDetector,
  createFrameMonitor,
  createSaveMetrics,
  formatOpenTiming,
  measureOpen,
  normalizeSaveOutcome,
  recordSave,
  getSaveMetrics,
  resetSaveMetrics,
} from './rtePerfMetrics'

describe('rtePerfMetrics · 帧率预算', () => {
  it('连续 3 帧超 16ms 才判定为一次卡顿', () => {
    const detector = createFrameBudgetDetector({ budgetMs: 16, consecutiveLimit: 3 })
    expect(detector.feed(20)).toBeNull()
    expect(detector.feed(30)).toBeNull()
    const event = detector.feed(40)
    expect(event).not.toBeNull()
    expect(event?.frames).toBe(3)
    expect(event?.avgMs).toBe(30)
    expect(event?.maxMs).toBe(40)
    expect(event?.durationMs).toBe(90)
  })

  it('一帧回到预算内就中断连续区间，不补发事件', () => {
    const detector = createFrameBudgetDetector({ budgetMs: 16, consecutiveLimit: 3 })
    detector.feed(20)
    detector.feed(30)
    expect(detector.feed(5)).toBeNull()
    expect(detector.isExceeding()).toBe(false)
    // 之前的连续帧被丢弃，需要重新攒够 3 帧
    expect(detector.feed(20)).toBeNull()
    expect(detector.feed(20)).toBeNull()
    expect(detector.feed(20)).not.toBeNull()
  })

  it('onExceed 回调与返回值同时触发', () => {
    const onExceed = vi.fn()
    const detector = createFrameBudgetDetector({ budgetMs: 10, consecutiveLimit: 2, onExceed })
    detector.feed(20)
    detector.feed(20)
    expect(onExceed).toHaveBeenCalledTimes(1)
    expect(onExceed.mock.calls[0][0]).toMatchObject({ frames: 2 })
  })

  it('统计快照反映累计帧数与超预算帧数', () => {
    const detector = createFrameBudgetDetector({ budgetMs: 16, consecutiveLimit: 2 })
    detector.feed(10)
    detector.feed(20)
    detector.feed(30)
    const stats = detector.stats()
    expect(stats.frames).toBe(3)
    expect(stats.exceedFrames).toBe(2)
    expect(stats.maxFrameMs).toBe(30)
    expect(stats.avgFrameMs).toBe(20)
    expect(stats.exceedEvents).toBe(1)
  })

  it('非法帧耗时被忽略', () => {
    const detector = createFrameBudgetDetector()
    expect(detector.feed(Number.NaN)).toBeNull()
    expect(detector.feed(-1)).toBeNull()
    expect(detector.stats().frames).toBe(0)
  })
})

describe('rtePerfMetrics · 帧采集器', () => {
  it('用注入的 rAF 逐帧计算耗时并触发卡顿回调', () => {
    const callbacks: Array<(t: number) => void> = []
    let handle = 0
    const raf = (cb: (t: number) => void) => {
      callbacks.push(cb)
      return ++handle
    }
    const caf = () => {}
    let now = 0
    const onExceed = vi.fn()
    const monitor = createFrameMonitor({ budgetMs: 16, consecutiveLimit: 2, raf, caf, now: () => now, onExceed })

    monitor.start()
    expect(monitor.isRunning()).toBe(true)
    // 首帧没有上一帧时间，不计入耗时
    callbacks[0](0)
    now = 20
    callbacks[1](0)
    now = 45
    callbacks[2](0)
    expect(onExceed).toHaveBeenCalledTimes(1)
    expect(monitor.stats().frames).toBe(2)
    monitor.stop()
    expect(monitor.isRunning()).toBe(false)
  })

  it('重复 start 不会挂两套 rAF', () => {
    let count = 0
    const monitor = createFrameMonitor({ raf: () => ++count, caf: () => {} })
    monitor.start()
    monitor.start()
    expect(count).toBe(1)
  })
})

describe('rtePerfMetrics · 打开耗时', () => {
  it('分别记录首屏 / 可编辑 / 协同就绪三段耗时', () => {
    let now = 1000
    const timer = measureOpen({ now: () => now })
    now = 1050
    timer.markFirstPaint()
    now = 1200
    timer.markEditable()
    now = 1800
    timer.markCollabReady()
    const timing = timer.snapshot()
    expect(timing.firstPaintMs).toBe(50)
    expect(timing.editableMs).toBe(200)
    expect(timing.collabReadyMs).toBe(800)
    expect(timing.totalMs).toBe(800)
  })

  it('未到达的阶段是 null，重复打点以首次为准', () => {
    let now = 0
    const timer = measureOpen({ now: () => now })
    now = 30
    timer.markEditable()
    now = 90
    timer.markEditable()
    const timing = timer.snapshot()
    expect(timing.editableMs).toBe(30)
    expect(timing.firstPaintMs).toBeNull()
    expect(timing.collabReadyMs).toBeNull()
  })

  it('格式化输出可读文本', () => {
    expect(formatOpenTiming({ firstPaintMs: 50, editableMs: 200, collabReadyMs: null, totalMs: 200 })).toBe(
      '首屏 50ms · 可编辑 200ms',
    )
    expect(formatOpenTiming({ firstPaintMs: null, editableMs: null, collabReadyMs: null, totalMs: 0 })).toBe('无数据')
  })
})

describe('rtePerfMetrics · 保存指标', () => {
  it('归一化各种形态的保存结果', () => {
    expect(normalizeSaveOutcome('success')).toBe('success')
    expect(normalizeSaveOutcome(200)).toBe('success')
    expect(normalizeSaveOutcome(409)).toBe('conflict')
    expect(normalizeSaveOutcome({ status: 409 })).toBe('conflict')
    expect(normalizeSaveOutcome(new Error('boom'))).toBe('failure')
    expect(normalizeSaveOutcome(500)).toBe('failure')
  })

  it('统计成功 / 失败 / 冲突次数与耗时分布', () => {
    const metrics = createSaveMetrics({ now: () => 1000 })
    metrics.record('success', 100)
    metrics.record('success', 200)
    metrics.record('conflict', 300)
    metrics.record('failure', 400)
    const snapshot = metrics.snapshot()
    expect(snapshot.count).toBe(4)
    expect(snapshot.successCount).toBe(2)
    expect(snapshot.conflictCount).toBe(1)
    expect(snapshot.failureCount).toBe(1)
    expect(snapshot.failureRate).toBe(0.25)
    expect(snapshot.conflictRate).toBe(0.25)
    expect(snapshot.avgMs).toBe(250)
    expect(snapshot.maxMs).toBe(400)
    expect(snapshot.minMs).toBe(100)
    expect(snapshot.p95Ms).toBe(400)
    expect(snapshot.lastMs).toBe(400)
    expect(snapshot.lastAt).toBe(1000)
  })

  it('样本上限内计算分位数，超出后只保留最近的样本', () => {
    const metrics = createSaveMetrics({ maxSamples: 10 })
    for (let index = 0; index < 20; index += 1) metrics.record('success', index)
    const snapshot = metrics.snapshot()
    // count 统计全部 20 次，min/max 反映全量，p50 反映最近 10 个样本（10~19）
    expect(snapshot.count).toBe(20)
    expect(snapshot.minMs).toBe(0)
    expect(snapshot.maxMs).toBe(19)
    expect(snapshot.p50Ms).toBe(14)
  })

  it('模块级默认实例可记录与读取', () => {
    resetSaveMetrics()
    recordSave('success', 12)
    recordSave(409, 34)
    const snapshot = getSaveMetrics()
    expect(snapshot.count).toBe(2)
    expect(snapshot.conflictCount).toBe(1)
    resetSaveMetrics()
    expect(getSaveMetrics().count).toBe(0)
  })
})
