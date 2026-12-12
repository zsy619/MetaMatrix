/**
 * 把高频回调合并到下一帧执行（滚动 / 拖拽 / 浮层跟随）。
 *
 * 飞书文档类编辑器的跟手感：一帧最多算一次位置，滚动结束再补一帧，
 * 避免 setTimeout(60ms) 那种「跟着抖一下」或每事件同步量布局。
 */

export type RafScheduler = {
  /** 安排一次回调；同一调度器上多次调用会合并成下一帧一次。 */
  schedule: (fn: () => void) => void
  /** 取消尚未执行的回调。 */
  cancel: () => void
  /** 当前是否已挂起一帧。 */
  pending: () => boolean
}

export type RafScheduleOptions = {
  /** 注入的帧调度，默认 requestAnimationFrame；单测可替身。 */
  raf?: (cb: FrameRequestCallback) => number
  /** 注入的取消，默认 cancelAnimationFrame。 */
  caf?: (id: number) => void
}

/**
 * 创建一个可复用的 rAF 合并器。
 * 若当前环境没有 rAF（SSR / 部分测试），退化为同步立刻执行。
 */
export function createRafScheduler(options: RafScheduleOptions = {}): RafScheduler {
  const raf =
    options.raf ??
    (typeof requestAnimationFrame === 'function'
      ? (cb: FrameRequestCallback) => requestAnimationFrame(cb)
      : null)
  const caf =
    options.caf ??
    (typeof cancelAnimationFrame === 'function'
      ? (id: number) => cancelAnimationFrame(id)
      : null)

  let frameId: number | null = null
  let queued: (() => void) | null = null

  const cancel = () => {
    if (frameId != null && caf) caf(frameId)
    frameId = null
    queued = null
  }

  const schedule = (fn: () => void) => {
    queued = fn
    if (frameId != null) return
    if (!raf) {
      const run = queued
      queued = null
      run?.()
      return
    }
    frameId = raf(() => {
      frameId = null
      const run = queued
      queued = null
      run?.()
    })
  }

  return {
    schedule,
    cancel,
    pending: () => frameId != null || queued != null,
  }
}
