/**
 * 编辑器关键路径指标会话（清单 v6 #86）。
 *
 * 采集能力在 `rtePerfMetrics.ts` 里已经有了（打开耗时三段计时、保存成功/失败/冲突计数），
 * 但没有「谁在什么时候打的点」这层会话封装，也没有展示出口。
 * 这里补上：一次文档打开 = 一个会话，打点后广播，看板按订阅刷新。
 */
import {
  getSaveMetrics,
  measureOpen,
  type OpenStage,
  type OpenTiming,
  type SaveMetricsSnapshot,
} from './rtePerfMetrics'

export interface PerfSessionSnapshot {
  open: OpenTiming
  save: SaveMetricsSnapshot
  hydration: HydrationSnapshot
}

let timer = measureOpen()
const listeners = new Set<() => void>()

function notify(): void {
  for (const fn of listeners) {
    try {
      fn()
    } catch {
      /* 看板自身出错不能影响被观测对象 */
    }
  }
}

/** 开始一次新的会话（打开文档时调用）。 */
export function startPerfSession(): void {
  timer = measureOpen()
  notify()
}

/** 打点：首屏可见 / 可编辑 / 协同就绪。重复打点以首次为准。 */
export function markPerfStage(stage: OpenStage): void {
  timer.mark(stage)
  notify()
}

export function perfSessionSnapshot(): PerfSessionSnapshot {
  return { open: timer.snapshot(), save: getSaveMetrics(), hydration: hydrationSnapshot() }
}

/** 订阅指标变化，返回取消订阅函数。 */
export function subscribePerfSession(fn: () => void): () => void {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

/* ------------------------------------------------------------------ *
 * 分片挂载观测
 *
 * 为什么需要：分片挂载是否真的生效，从外部看不出差别 ——
 * 效果只是「首屏先出前几片，其余在空闲时补上」，
 * 如果采样点太晚，看到的段落数永远是满的，无法判断优化有没有起作用。
 * 这里把「分了几片、追加到第几片」放进会话快照，看板与自动化脚本都能读。
 * ------------------------------------------------------------------ */

export interface HydrationSnapshot {
  /** 是否需要分片挂载。 */
  chunked: boolean
  /** 总片数（未分片时为 1）。 */
  total: number
  /** 已挂载片数。 */
  done: number
  /** 是否已挂载完成。 */
  finished: boolean
}

let hydrationState: HydrationSnapshot = { chunked: false, total: 1, done: 0, finished: false }

/** 更新分片挂载状态（由编辑器在规划 / 每片完成 / 挂载结束时调用）。 */
export function reportHydration(next: Partial<HydrationSnapshot>): void {
  hydrationState = { ...hydrationState, ...next }
  notify()
}

/** 读取当前分片挂载状态。 */
export function hydrationSnapshot(): HydrationSnapshot {
  return hydrationState
}

/** 清空分片状态（切文档时调用）。 */
export function resetHydrationSnapshot(): void {
  hydrationState = { chunked: false, total: 1, done: 0, finished: false }
  notify()
}
