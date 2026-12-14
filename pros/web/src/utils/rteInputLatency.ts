/**
 * 输入延迟埋点（飞书级丝滑的度量）。
 *
 * ## 为什么需要它
 *
 * 之前的性能结论全部来自「浏览器外」的 CDP 往返测量：
 * 用 `page.keyboard.type()` 计时、再用 `waitForTimeout(10)` + `pm.innerText()`
 * 轮询正文长度。这套口径测到的 ~86ms 里，绝大部分是**测量脚本自己的开销**
 * （轮询一次 12 万字的 innerText 就要几十毫秒），不是用户真实的输入延迟。
 *
 * 结论：**没有页内埋点，就没有可信的输入延迟数据**。
 * 这个模块提供页内埋点：所有时间戳都在页面里用 `performance.now()` 取，
 * 外部只需要读 DOM 上的一个数字。
 *
 * ## 测的是什么
 *
 * 「按键 → 文字出现在 DOM 上」这一段，即用户能感知到的输入延迟：
 * - `keydown` 时刻记 `t0`；
 * - ProseMirror 完成 `updateStateInner`（DOM 已写入）后，在 `requestAnimationFrame`
 *   里记 `t1`；
 * - `latency = t1 - t0`。
 *
 * 用 rAF 而不是同步回调，是因为浏览器要把 DOM 改动真正**画出来**才算「用户看见」。
 * rAF 回调发生在绘制之前，所以这个口径略偏乐观，但不会偏悲观。
 *
 * ## 设计约束
 *
 * 1. 判定与驱动分离：判定部分（分位统计、超预算计数）是纯计算，可在 node 环境单测；
 *    驱动部分（rAF / 事件监听）只在浏览器里跑，且时钟可注入。
 * 2. 不碰业务逻辑，只观测；埋点出异常也不允许影响输入。
 */

export type InputLatencySnapshot = {
  /** 样本数 */
  count: number
  /** 最近一次延迟（毫秒），没有样本时为 null */
  lastMs: number | null
  /** 平均延迟（毫秒） */
  avgMs: number
  /** 中位延迟（毫秒） */
  p50Ms: number
  /** 95 分位延迟（毫秒） */
  p95Ms: number
  /** 最大延迟（毫秒） */
  maxMs: number
  /** 超过预算的样本数 */
  overBudgetCount: number
  /** 收到的按键次数（诊断用：与 count 对比可以看出样本在哪一步丢的） */
  keydownCount: number
  /** 收到的 DOM 更新次数（诊断用） */
  renderCount: number
}

/** 单次输入的样本。 */
export interface InputLatencySample {
  /** 按键到 DOM 落地的耗时（毫秒） */
  latencyMs: number
}

/** 单次输入的延迟预算（毫秒）。超过即视为「这一下卡了」。 */
export const DEFAULT_INPUT_LATENCY_BUDGET_MS = 50

/** 参与分位计算的样本上限（环形缓冲），避免长时间编辑后内存无限增长。 */
export const DEFAULT_LATENCY_SAMPLE_LIMIT = 200

/**
 * 待配对按键的过期时间（毫秒）。
 *
 * 有些按键**不会**产生文档变化：单独的 Shift / Ctrl / Meta、IME 的组合键、
 * 被快捷键拦下的键等等。如果一直留着它们的 `t0`，将来某次文档变化会跟一个
 * 很老的 `t0` 配对，算出一个几百秒的假延迟（实测踩过：max = 173411ms）。
 *
 * 超过这个时间还没等到 DOM 变化，就认为这次按键不会产生样本，直接丢掉。
 */
export const DEFAULT_KEYDOWN_TTL_MS = 1000

function round2(value: number): number {
  return Math.round(value * 100) / 100
}

function percentile(sorted: number[], ratio: number): number {
  if (!sorted.length) return 0
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(ratio * sorted.length) - 1))
  return round2(sorted[index])
}

export interface InputLatencyRecorder {
  /** 记录一次样本。 */
  record: (latencyMs: number) => void
  /** 记一次按键（诊断计数）。 */
  noteKeydown: () => void
  /** 记一次 DOM 更新（诊断计数）。 */
  noteRender: () => void
  /** 聚合读取。 */
  snapshot: () => InputLatencySnapshot
  /** 清空。 */
  reset: () => void
  /** 订阅样本变化（每次 record 后回调）。 */
  subscribe: (fn: () => void) => () => void
}

/**
 * 输入延迟统计器（纯计算，无 DOM 依赖）。
 *
 * 语义与 `rtePerfMetrics` 的保存统计一致：分位数只统计最近 N 个样本。
 */
export function createInputLatencyRecorder(options: {
  /** 预算（毫秒），默认 50 */
  budgetMs?: number
  /** 样本上限，默认 200 */
  maxSamples?: number
} = {}): InputLatencyRecorder {
  const budgetMs = options.budgetMs ?? DEFAULT_INPUT_LATENCY_BUDGET_MS
  const maxSamples = Math.max(1, options.maxSamples ?? DEFAULT_LATENCY_SAMPLE_LIMIT)
  const samples: number[] = []
  const listeners = new Set<() => void>()
  let totalMs = 0
  let maxMs = 0
  let overBudgetCount = 0
  let lastMs: number | null = null
  let keydownCount = 0
  let renderCount = 0

  function notify(): void {
    for (const fn of listeners) {
      try {
        fn()
      } catch {
        /* 订阅者自身出错不能影响观测 */
      }
    }
  }

  return {
    record(latencyMs: number) {
      if (!Number.isFinite(latencyMs) || latencyMs < 0) return
      samples.push(latencyMs)
      if (samples.length > maxSamples) samples.shift()
      totalMs += latencyMs
      if (latencyMs > maxMs) maxMs = latencyMs
      if (latencyMs > budgetMs) overBudgetCount += 1
      lastMs = latencyMs
      notify()
    },
    noteKeydown() {
      keydownCount += 1
    },
    noteRender() {
      renderCount += 1
    },
    snapshot() {
      const sorted = [...samples].sort((a, b) => a - b)
      return {
        count: samples.length,
        lastMs: lastMs === null ? null : round2(lastMs),
        avgMs: samples.length ? round2(totalMs / samples.length) : 0,
        p50Ms: percentile(sorted, 0.5),
        p95Ms: percentile(sorted, 0.95),
        maxMs: round2(maxMs),
        overBudgetCount,
        keydownCount,
        renderCount,
      }
    },
    reset() {
      samples.length = 0
      totalMs = 0
      maxMs = 0
      overBudgetCount = 0
      lastMs = null
      keydownCount = 0
      renderCount = 0
      notify()
    },
    subscribe(fn: () => void) {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
  }
}

/* ------------------------------------------------------------------ *
 * 页内埋点
 * ------------------------------------------------------------------ */

/** 模块级默认统计器：编辑器各处直接调用 recordInputLatency 即可。 */
const defaultRecorder = createInputLatencyRecorder()

/** 模块级默认探针：带诊断计数器，能看出样本是在哪一步丢的。 */
export const defaultInputLatencyProbe = createInputLatencyProbe(
  {},
  (ms) => defaultRecorder.record(ms),
  {
    noteKeydown: () => defaultRecorder.noteKeydown(),
    noteRender: () => defaultRecorder.noteRender(),
  },
)

/** 记录一次输入延迟（毫秒）。 */
export function recordInputLatency(latencyMs: number): void {
  defaultRecorder.record(latencyMs)
}

/** 读取模块级默认统计器的聚合指标。 */
export function getInputLatencyMetrics(): InputLatencySnapshot {
  return defaultRecorder.snapshot()
}

/** 清空模块级默认统计器（切文档时调用，避免跨文档串数据）。 */
export function resetInputLatencyMetrics(): void {
  defaultRecorder.reset()
}

/** 订阅模块级默认统计器的变化（面板用它实时刷新 DOM 上的数字）。 */
export function subscribeInputLatency(fn: () => void): () => void {
  return defaultRecorder.subscribe(fn)
}

export interface InputLatencyProbeOptions {
  /** 注入的时钟，默认 performance.now */
  now?: () => number
  /** 注入的帧调度器，默认 requestAnimationFrame */
  raf?: (callback: (timestamp: number) => void) => number
  /** 注入的帧取消器，默认 cancelAnimationFrame */
  caf?: (handle: number) => void
  /** 待配对按键的过期时间（毫秒），默认 1000 */
  keydownTtlMs?: number
}

function defaultNow(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') return performance.now()
  return Date.now()
}

function defaultRaf(callback: (timestamp: number) => void): number {
  if (typeof requestAnimationFrame === 'function') return requestAnimationFrame(callback)
  return 0
}

function defaultCaf(handle: number): void {
  if (handle && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(handle)
}

/**
 * 页内输入延迟探针。
 *
 * ## 配对规则
 *
 * 按键与 DOM 更新**不是一一对应**的：
 * - 一次 DOM 更新可能对应多个按键（浏览器把多次输入合并成一次 MutationObserver 回调）；
 * - 很多按键根本没有对应的 DOM 更新（单独的修饰键、被快捷键拦下的键）。
 *
 * 所以这里用**先进先出的待配对队列**：
 * - `markKeydown` 把 `t0` 压入队列；
 * - `markDomRendered` 取队列里**最早**的那个 `t0` 配对出一个样本；
 * - 队列里的 `t0` 超过 TTL（默认 1 秒）还没等到 DOM 更新就丢弃，
 *   避免很老的 `t0` 与很晚的 DOM 更新配出几百秒的假延迟。
 *
 * ## 一个容易踩的坑
 *
 * 早期版本每次 `markDomRendered` 都 `cancelAnimationFrame` 掉上一个待执行的帧，
 * 结果**连续按键时只有最后一个样本留下来**（实测 260 次按键只记到 3 个样本）。
 * 现在改成队列 + 单帧批量结算，既不丢样本，也不会重复记账。
 */
export interface InputLatencyProbe {
  /** 记一次按键开始。 */
  markKeydown: () => void
  /** 记一次「输入即将落到文档」的时刻（beforeinput）。 */
  markInput: () => void
  /** 记 DOM 已渲染，与队列里最早的按键配对出一个样本。 */
  markDomRendered: () => void
  /** 停止探针（解绑监听由调用方负责）。 */
  dispose: () => void
}

export function createInputLatencyProbe(
  options: InputLatencyProbeOptions = {},
  record: (latencyMs: number) => void = recordInputLatency,
  counters?: { noteKeydown: () => void; noteRender: () => void },
): InputLatencyProbe {
  const now = options.now ?? defaultNow
  const raf = options.raf ?? defaultRaf
  const caf = options.caf ?? defaultCaf
  const ttl = options.keydownTtlMs ?? DEFAULT_KEYDOWN_TTL_MS
  /** 待配对的按键时间戳，先进先出。 */
  const pending: number[] = []
  /** 已发生但还没配对的 DOM 更新时间戳，先进先出。 */
  const renders: number[] = []
  let frame: number | null = null

  function flush(): void {
    frame = null
    // 一次 DOM 更新只配一个样本（最早的按键）；
    // 多次 DOM 更新排队时，下一帧一次性结算完。
    while (renders.length) {
      const renderAt = renders.shift()!
      // 丢弃过期的按键：它们等了太久才等到 DOM 变化，
      // 说明它们本身不是这次变化的起因（比如单独的修饰键），
      // 配对只会得到一个假的长延迟（实测踩过：max = 173411ms）。
      while (pending.length && renderAt - pending[0]! > ttl) pending.shift()
      if (!pending.length) continue
      const t0 = pending.shift()!
      record(now() - t0)
    }
  }

  function schedule(): void {
    if (frame !== null) return
    frame = raf(() => {
      frame = null
      flush()
    })
  }

  return {
    markKeydown() {
      pending.push(now())
      counters?.noteKeydown()
    },
    markInput() {
      // beforeinput 是「输入即将落到文档」的信号。
      // 如果 keydown 没被采到（某些自动化工具直接派发 input，不派发 keydown），
      // 这里补一个起点，保证仍能测到「输入 → 画面」这段。
      if (!pending.length) {
        pending.push(now())
        counters?.noteKeydown()
      }
    },
    markDomRendered() {
      renders.push(now())
      counters?.noteRender()
      schedule()
    },
    dispose() {
      pending.length = 0
      if (frame !== null) {
        caf(frame)
        frame = null
      }
    },
  }
}
