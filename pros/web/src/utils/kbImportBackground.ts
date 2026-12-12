/**
 * 条 37：导入弹窗关闭后，进行中的导入仍可把结果回传给目录树。
 * 用模块级总线，避免 destroy-on-close 后 emit 丢失。
 */

export type KbImportBackgroundEvent =
  | { type: 'imported'; projectId: string; nodes: { id: string; title?: string; nodeType?: string }[]; message?: string }
  | { type: 'done'; projectId: string; message?: string }
  | { type: 'error'; projectId: string; message: string }

type Listener = (ev: KbImportBackgroundEvent) => void

const listeners = new Set<Listener>()
let inflight = 0

export function kbImportInflightCount(): number {
  return inflight
}

export function subscribeKbImportBackground(fn: Listener): () => void {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

export function notifyKbImportBackground(ev: KbImportBackgroundEvent): void {
  for (const fn of [...listeners]) {
    try {
      fn(ev)
    } catch {
      /* ignore listener errors */
    }
  }
}

/** 统计进行中导入；供弹窗 before-close 与测试使用。 */
export async function trackKbImport<T>(work: () => Promise<T>): Promise<T> {
  inflight += 1
  try {
    return await work()
  } finally {
    inflight = Math.max(0, inflight - 1)
  }
}
