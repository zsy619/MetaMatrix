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
  return { open: timer.snapshot(), save: getSaveMetrics() }
}

/** 订阅指标变化，返回取消订阅函数。 */
export function subscribePerfSession(fn: () => void): () => void {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}
