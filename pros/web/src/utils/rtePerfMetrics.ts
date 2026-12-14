/**
 * 编辑器性能指标采集：
 *
 * - 083 帧率预算：编辑期间统计帧耗时，连续 N 帧超 16ms 判定为一次卡顿并回调；
 * - 084 打开耗时：首屏 / 可编辑 / 协同就绪 三段计时，供「打开耗时看板」取数；
 * - 085 保存耗时与冲突率：统计每次保存耗时、失败次数、冲突次数并提供聚合读取。
 *
 * 设计约束：
 * 1. 判定逻辑与驱动逻辑分离。判定部分（预算检测、耗时聚合）是纯计算，可在 node 环境单测；
 *    驱动部分（requestAnimationFrame / setTimeout）只在浏览器里跑，并且都可注入替身。
 * 2. 不查 DOM、不碰鉴权、不直接写后端。采集到的数据由调用方决定去向。
 * 3. 所有时间都走可注入的 now，避免测试依赖真实计时。
 */

/* ------------------------------------------------------------------ *
 * 083 · 帧率预算
 * ------------------------------------------------------------------ */

/** 单帧耗时预算（毫秒）。16ms 约等于 60fps。 */
export const DEFAULT_FRAME_BUDGET_MS = 16

/**
 * 连续多少帧超预算才判定为一次「卡顿」。
 * 单帧超支很容易被 GC、首次布局、字体加载打断，3 帧连续超支更接近用户真实可感的卡顿。
 */
export const DEFAULT_FRAME_EXCEED_LIMIT = 3

/** 一次卡顿事件的描述。 */
export interface FrameExceedEvent {
  /** 本次连续超预算的帧数 */
  frames: number
  /** 本次连续区间的平均帧耗时（毫秒） */
  avgMs: number
  /** 本次连续区间的最大帧耗时（毫秒） */
  maxMs: number
  /** 本次连续区间的累计耗时（毫秒） */
  durationMs: number
}

/** 帧统计快照。 */
export interface FrameBudgetStats {
  /** 累计喂入的帧数 */
  frames: number
  /** 超预算的帧数 */
  exceedFrames: number
  /** 平均帧耗时（毫秒） */
  avgFrameMs: number
  /** 最大帧耗时（毫秒） */
  maxFrameMs: number
  /** 已触发的卡顿事件次数 */
  exceedEvents: number
}

export interface FrameBudgetDetectorOptions {
  /** 单帧预算（毫秒），默认 16 */
  budgetMs?: number
  /** 连续超预算多少帧判定为一次卡顿，默认 3 */
  consecutiveLimit?: number
  /** 卡顿触发回调（与 feed() 的返回值同时给出） */
  onExceed?: (event: FrameExceedEvent) => void
}

export interface FrameBudgetDetector {
  /**
   * 喂入一帧的耗时（毫秒）。
   * 连续超预算帧数达到阈值时返回事件，否则返回 null。
   */
  feed(deltaMs: number): FrameExceedEvent | null
  /** 是否正处于「连续超预算」区间中（已超但尚未达到阈值）。 */
  isExceeding(): boolean
  /** 清空连续计数与全部统计。 */
  reset(): void
  /** 统计快照。 */
  stats(): FrameBudgetStats
}

function round2(value: number): number {
  return Math.round(value * 100) / 100
}

/**
 * 帧预算判定器（纯计算，无 DOM 依赖）。
 *
 * 语义：一帧回到预算内即中断连续区间，未达到阈值的部分连续帧不计入一次事件；
 * 达到阈值后触发一次事件并重置连续计数。
 */
export function createFrameBudgetDetector(
  options: FrameBudgetDetectorOptions = {},
): FrameBudgetDetector {
  const budgetMs = options.budgetMs ?? DEFAULT_FRAME_BUDGET_MS
  const limit = Math.max(1, Math.floor(options.consecutiveLimit ?? DEFAULT_FRAME_EXCEED_LIMIT))

  let frames = 0
  let exceedFrames = 0
  let totalMs = 0
  let maxMs = 0
  let exceedEvents = 0
  let streak = 0
  let streakTotal = 0
  let streakMax = 0

  function feed(deltaMs: number): FrameExceedEvent | null {
    if (!Number.isFinite(deltaMs) || deltaMs < 0) return null
    frames += 1
    totalMs += deltaMs
    if (deltaMs > maxMs) maxMs = deltaMs

    if (deltaMs > budgetMs) {
      exceedFrames += 1
      streak += 1
      streakTotal += deltaMs
      if (deltaMs > streakMax) streakMax = deltaMs
      if (streak < limit) return null
      const event: FrameExceedEvent = {
        frames: streak,
        avgMs: round2(streakTotal / streak),
        maxMs: round2(streakMax),
        durationMs: round2(streakTotal),
      }
      exceedEvents += 1
      streak = 0
      streakTotal = 0
      streakMax = 0
      options.onExceed?.(event)
      return event
    }

    // 回到预算内：连续区间中断，之前不足阈值的帧不补发事件。
    streak = 0
    streakTotal = 0
    streakMax = 0
    return null
  }

  return {
    feed,
    isExceeding: () => streak > 0,
    reset() {
      frames = 0
      exceedFrames = 0
      totalMs = 0
      maxMs = 0
      exceedEvents = 0
      streak = 0
      streakTotal = 0
      streakMax = 0
    },
    stats() {
      return {
        frames,
        exceedFrames,
        avgFrameMs: frames ? round2(totalMs / frames) : 0,
        maxFrameMs: round2(maxMs),
        exceedEvents,
      }
    },
  }
}

export interface FrameMonitorOptions extends FrameBudgetDetectorOptions {
  /** 注入的时钟，默认 performance.now（不可用时退化为 Date.now） */
  now?: () => number
  /** 注入的帧调度器，默认 requestAnimationFrame */
  raf?: (callback: (timestamp: number) => void) => number
  /** 注入的帧取消器，默认 cancelAnimationFrame */
  caf?: (handle: number) => void
}

export interface FrameMonitor {
  /** 开始采集（重复调用无副作用） */
  start(): void
  /** 停止采集 */
  stop(): void
  /** 是否正在采集 */
  isRunning(): boolean
  /** 清空统计 */
  reset(): void
  /** 统计快照 */
  stats(): FrameBudgetStats
}

function defaultNow(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now()
  }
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
 * 帧率采集器：内部用 requestAnimationFrame 逐帧计算耗时，交给判定器判定是否卡顿。
 *
 * 在没有 rAF 的环境（node 单测、后台标签页降级）会退化为「不采集」，不会抛错。
 */
export function createFrameMonitor(options: FrameMonitorOptions = {}): FrameMonitor {
  const now = options.now ?? defaultNow
  const raf = options.raf ?? defaultRaf
  const caf = options.caf ?? defaultCaf
  const detector = createFrameBudgetDetector(options)

  let handle: number | null = null
  let last: number | null = null

  function loop(): void {
    handle = raf(loop)
    const timestamp = now()
    if (last !== null) detector.feed(timestamp - last)
    last = timestamp
  }

  return {
    start() {
      if (handle !== null) return
      last = null
      handle = raf(loop)
    },
    stop() {
      if (handle !== null) caf(handle)
      handle = null
      last = null
    },
    isRunning: () => handle !== null,
    reset() {
      detector.reset()
      last = null
    },
    stats: () => detector.stats(),
  }
}

/* ------------------------------------------------------------------ *
 * 084 · 打开耗时（三段计时）
 * ------------------------------------------------------------------ */

/**
 * 打开耗时的阶段。
 *
 * 前三个是「用户能感知」的里程碑；后三个是**定位瓶颈用的分段**，
 * 把「编辑器建起来」这一段拆开看，避免只能看到一个笼统的大数字。
 */
export type OpenStage =
  | 'firstPaint'
  | 'editable'
  | 'collabReady'
  /** 正文 HTML 拿到（宿主已拿到数据） */
  | 'contentReady'
  /** 扩展与 schema 就绪（构造完扩展数组 + 抽出 schema） */
  | 'extensionsBuilt'
  /** 编辑器实例创建完成（初始内容已解析） */
  | 'editorCreated'
  /** 块身份回填等收尾维护完成 */
  | 'editorSettled'

/** 打开耗时快照；未到达的阶段为 null。 */
export interface OpenTiming {
  /** 首屏可见耗时（毫秒） */
  firstPaintMs: number | null
  /** 编辑器可编辑耗时（毫秒） */
  editableMs: number | null
  /** 协同就绪耗时（毫秒） */
  collabReadyMs: number | null
  /** 正文 HTML 拿到（毫秒）。可选：老版本没有这几个分段。 */
  contentReadyMs?: number | null
  /** 编辑器实例创建完成（毫秒）。可选：老版本没有这几个分段。 */
  extensionsBuiltMs?: number | null
  editorCreatedMs?: number | null
  /** 块身份回填等收尾维护完成（毫秒）。可选：老版本没有这几个分段。 */
  editorSettledMs?: number | null
  /** 从计时开始到快照时刻的总耗时（毫秒） */
  totalMs: number
}

export interface OpenTimer {
  /** 标记某个阶段达成；重复标记以首次为准 */
  mark(stage: OpenStage): void
  /** 标记首屏可见 */
  markFirstPaint(): void
  /** 标记可编辑 */
  markEditable(): void
  /** 标记协同就绪 */
  markCollabReady(): void
  /** 快照 */
  snapshot(): OpenTiming
  /** 清空已打的点（不重置起点） */
  reset(): void
}

export interface OpenTimerOptions {
  /** 注入的时钟，默认 performance.now */
  now?: () => number
}

/**
 * 打开耗时计时器。
 *
 * 计时起点是创建时刻，调用方应在「开始加载文档」时创建它，
 * 之后分别在首屏渲染完成、编辑器可交互、协同连接就绪时打点。
 */
export function measureOpen(options: OpenTimerOptions = {}): OpenTimer {
  const now = options.now ?? defaultNow
  const start = now()
  const marks: Partial<Record<OpenStage, number>> = {}

  function mark(stage: OpenStage): void {
    // 首次标记为准：后到的重复打点不应把耗时推后。
    if (marks[stage] !== undefined) return
    marks[stage] = now() - start
  }

  return {
    mark,
    markFirstPaint: () => mark('firstPaint'),
    markEditable: () => mark('editable'),
    markCollabReady: () => mark('collabReady'),
    snapshot() {
      return {
        firstPaintMs: marks.firstPaint ?? null,
        editableMs: marks.editable ?? null,
        collabReadyMs: marks.collabReady ?? null,
        contentReadyMs: marks.contentReady ?? null,
        extensionsBuiltMs: marks.extensionsBuilt ?? null,
        editorCreatedMs: marks.editorCreated ?? null,
        editorSettledMs: marks.editorSettled ?? null,
        totalMs: round2(now() - start),
      }
    },
    reset() {
      for (const key of Object.keys(marks) as OpenStage[]) delete marks[key]
    },
  }
}

/** 把打开耗时格式化成一行可读文本，供看板直接展示。 */
export function formatOpenTiming(timing: OpenTiming): string {
  const parts: string[] = []
  if (timing.firstPaintMs !== null) parts.push(`首屏 ${Math.round(timing.firstPaintMs)}ms`)
  if (timing.editableMs !== null) parts.push(`可编辑 ${Math.round(timing.editableMs)}ms`)
  if (timing.collabReadyMs !== null) parts.push(`协同就绪 ${Math.round(timing.collabReadyMs)}ms`)
  if (!parts.length) return '无数据'
  return parts.join(' · ')
}

/* ------------------------------------------------------------------ *
 * 085 · 保存耗时与冲突率
 * ------------------------------------------------------------------ */

/** 保存结果分类。 */
export type SaveOutcome = 'success' | 'failure' | 'conflict'

/** 保存指标快照。 */
export interface SaveMetricsSnapshot {
  /** 保存总次数 */
  count: number
  /** 成功次数 */
  successCount: number
  /** 失败次数 */
  failureCount: number
  /** 冲突次数（HTTP 409 / 版本不一致） */
  conflictCount: number
  /** 失败率（0~1） */
  failureRate: number
  /** 冲突率（0~1） */
  conflictRate: number
  /** 累计耗时（毫秒） */
  totalMs: number
  /** 平均耗时（毫秒） */
  avgMs: number
  /** 中位耗时（毫秒） */
  p50Ms: number
  /** 95 分位耗时（毫秒） */
  p95Ms: number
  /** 最大耗时（毫秒） */
  maxMs: number
  /** 最小耗时（毫秒） */
  minMs: number
  /** 最近一次耗时（毫秒） */
  lastMs: number | null
  /** 最近一次记录时间戳 */
  lastAt: number | null
}

export interface SaveMetricsRecorder {
  /**
   * 记录一次保存。
   *
   * @param result 结果：success / failure / conflict，或 HTTP 状态码，或带 status 的错误对象
   * @param ms 本次保存耗时（毫秒）
   * @returns 归一化后的结果分类
   */
  record(result: SaveOutcome | number | { status?: number } | unknown, ms: number): SaveOutcome
  /** 聚合读取 */
  snapshot(): SaveMetricsSnapshot
  /** 清空 */
  reset(): void
}

export interface SaveMetricsOptions {
  /** 参与分位计算的样本上限（环形缓冲），默认 200 */
  maxSamples?: number
  /** 注入的时钟，默认 Date.now */
  now?: () => number
}

/** 把各种形态的保存结果归一化成三类。 */
export function normalizeSaveOutcome(result: unknown): SaveOutcome {
  if (result === 'success' || result === 'ok' || result === true) return 'success'
  if (result === 'conflict') return 'conflict'
  if (result === 'failure' || result === 'error' || result === false) return 'failure'
  if (typeof result === 'number') {
    if (result === 409) return 'conflict'
    return result >= 200 && result < 400 ? 'success' : 'failure'
  }
  if (result && typeof result === 'object') {
    const status = (result as { status?: unknown }).status
    if (typeof status === 'number') return normalizeSaveOutcome(status)
  }
  return 'failure'
}

function percentile(sorted: number[], ratio: number): number {
  if (!sorted.length) return 0
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(ratio * sorted.length) - 1))
  return round2(sorted[index])
}

/**
 * 保存指标记录器。
 * 分位数只统计最近 maxSamples 次保存，避免长时间编辑后内存无限增长。
 */
export function createSaveMetrics(options: SaveMetricsOptions = {}): SaveMetricsRecorder {
  const maxSamples = Math.max(1, options.maxSamples ?? 200)
  const now = options.now ?? (() => Date.now())

  let count = 0
  let successCount = 0
  let failureCount = 0
  let conflictCount = 0
  let totalMs = 0
  let maxMs = 0
  let minMs = Number.POSITIVE_INFINITY
  let lastMs: number | null = null
  let lastAt: number | null = null
  const samples: number[] = []

  function record(result: unknown, ms: number): SaveOutcome {
    const outcome = normalizeSaveOutcome(result)
    const duration = Number.isFinite(ms) && ms >= 0 ? ms : 0
    count += 1
    if (outcome === 'success') successCount += 1
    else if (outcome === 'failure') failureCount += 1
    else conflictCount += 1
    totalMs += duration
    if (duration > maxMs) maxMs = duration
    if (duration < minMs) minMs = duration
    lastMs = duration
    lastAt = now()
    samples.push(duration)
    if (samples.length > maxSamples) samples.shift()
    return outcome
  }

  return {
    record,
    snapshot() {
      const sorted = [...samples].sort((a, b) => a - b)
      return {
        count,
        successCount,
        failureCount,
        conflictCount,
        failureRate: count ? round2(failureCount / count) : 0,
        conflictRate: count ? round2(conflictCount / count) : 0,
        totalMs: round2(totalMs),
        avgMs: count ? round2(totalMs / count) : 0,
        p50Ms: percentile(sorted, 0.5),
        p95Ms: percentile(sorted, 0.95),
        maxMs: round2(maxMs),
        minMs: count ? round2(minMs) : 0,
        lastMs,
        lastAt,
      }
    },
    reset() {
      count = 0
      successCount = 0
      failureCount = 0
      conflictCount = 0
      totalMs = 0
      maxMs = 0
      minMs = Number.POSITIVE_INFINITY
      lastMs = null
      lastAt = null
      samples.length = 0
    },
  }
}

/** 模块级默认记录器：页面里各处保存直接调用 recordSave 即可。 */
const defaultSaveMetrics = createSaveMetrics()

/** 记录一次保存结果与耗时（模块级默认实例）。 */
export function recordSave(result: unknown, ms: number): SaveOutcome {
  return defaultSaveMetrics.record(result, ms)
}

/** 读取模块级默认实例的聚合指标。 */
export function getSaveMetrics(): SaveMetricsSnapshot {
  return defaultSaveMetrics.snapshot()
}

/** 清空模块级默认实例（切文档 / 登出时调用，避免跨文档串数据）。 */
export function resetSaveMetrics(): void {
  defaultSaveMetrics.reset()
}
