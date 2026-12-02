/**
 * 087 · 长时编辑强制落盘。
 *
 * 背景：既有的防抖自动保存是「停止输入 1.2s 后保存」，每次按键都会重置这个定时器。
 * 用户持续打字（连续输入）时定时器永远等不到触发，于是**长时间编辑的内容一直不落盘**，
 * 遇到刷新 / 崩溃 / 断网就丢稿。
 *
 * 本模块提供一条与防抖保存**并行**的兜底通道：到点检查一次，
 * 若确实存在未保存内容就强制落盘一次。
 *
 * 与防抖保存如何不打架（重要）：
 * - 落盘回调应当调用**同一个** save 入口。该入口自身会清掉待触发的防抖定时器，
 *   所以不会出现「防抖 + 强制」两次并发写入；
 * - 本模块内部还有一把锁：落盘进行中不会再次触发，避免异步保存重入。
 */

/** 默认强制落盘间隔：5 分钟。 */
export const DEFAULT_AUTO_FLUSH_INTERVAL_MS = 5 * 60 * 1000

export interface AutoFlushOptions {
  /** 到点检查的间隔（毫秒），默认 5 分钟 */
  intervalMs?: number
  /** 当前是否存在未保存内容；返回 false 时跳过本次落盘 */
  hasUnsaved: () => boolean
  /** 强制落盘动作；可以是同步或异步 */
  flush: () => void | Promise<void>
  /** 注入的调度器，便于测试 */
  schedule?: (fn: () => void, ms: number) => () => void
  /** 注入的时钟，默认 Date.now */
  now?: () => number
  /** 落盘失败时的回调（不影响后续调度） */
  onError?: (error: unknown) => void
  /** 落盘成功后的回调（便于埋点） */
  onFlushed?: (info: { at: number; ms: number }) => void
}

export interface AutoFlush {
  /** 启动调度（重复调用无副作用） */
  start(): void
  /** 停止调度 */
  stop(): void
  /** 暂停（保留配置，可 resume） */
  pause(): void
  /** 恢复；恢复后重新计满一个间隔，不会立刻触发 */
  resume(): void
  /** 是否处于运行状态（含暂停） */
  isRunning(): boolean
  /** 是否处于暂停状态 */
  isPaused(): boolean
  /** 手动触发一次落盘检查（与定时器共用同一把锁） */
  flushNow(): Promise<boolean>
  /** 最近一次落盘时间戳，未落盘过为 null */
  lastFlushAt(): number | null
  /** 累计落盘次数 */
  flushCount(): number
}

function defaultSchedule(fn: () => void, ms: number): () => void {
  const id = setTimeout(fn, ms)
  return () => clearTimeout(id)
}

/**
 * 创建强制落盘调度器。
 *
 * 触发条件：到点 → `hasUnsaved()` 为真 → 执行 `flush()`。
 * `hasUnsaved()` 为假说明要么已保存、要么没有编辑内容，本次跳过，等下一个间隔。
 */
export function createAutoFlush(options: AutoFlushOptions): AutoFlush {
  const intervalMs = Math.max(1, options.intervalMs ?? DEFAULT_AUTO_FLUSH_INTERVAL_MS)
  const schedule = options.schedule ?? defaultSchedule
  const now = options.now ?? (() => Date.now())

  let cancel: (() => void) | null = null
  let running = false
  let paused = false
  let flushing = false
  let lastFlush: number | null = null
  let flushCount = 0

  function arm(): void {
    if (!running || paused) return
    cancel?.()
    cancel = schedule(() => {
      cancel = null
      void tick()
    }, intervalMs)
  }

  async function tick(): Promise<boolean> {
    // 到点了，重新排下一轮（无论这次有没有落盘）。
    arm()
    return await flushNow()
  }

  async function flushNow(): Promise<boolean> {
    if (flushing) return false
    if (!options.hasUnsaved()) return false
    flushing = true
    const startedAt = now()
    try {
      await options.flush()
      flushCount += 1
      lastFlush = startedAt
      options.onFlushed?.({ at: startedAt, ms: now() - startedAt })
      return true
    } catch (error) {
      options.onError?.(error)
      return false
    } finally {
      flushing = false
    }
  }

  return {
    start() {
      if (running) return
      running = true
      paused = false
      arm()
    },
    stop() {
      running = false
      paused = false
      cancel?.()
      cancel = null
    },
    pause() {
      if (!running || paused) return
      paused = true
      cancel?.()
      cancel = null
    },
    resume() {
      if (!running || !paused) return
      paused = false
      // 重新计满一个间隔：恢复瞬间不立刻落盘，避免把暂停期间的编辑一次性写出去。
      arm()
    },
    isRunning: () => running,
    isPaused: () => paused,
    flushNow,
    lastFlushAt: () => lastFlush,
    flushCount: () => flushCount,
  }
}
