/**
 * 前端运行时错误上报：同指纹合并计数、定时批量发送、发送失败不再制造新错误。
 * 只上报脚本错误和未处理的 Promise 拒绝；接口错误（ApiError）已有各自的提示，不重复上报。
 */

export type ReportedError = {
  message: string
  stack: string
  url: string
  source: string
  count: number
}

export type ErrorSender = (errors: ReportedError[]) => Promise<void>

export type ErrorReporterOptions = {
  send: ErrorSender
  /** 单个批次最多条数，与服务端上限保持一致。 */
  maxBatch?: number
  /** 收到第一条错误后等多久合并发送。 */
  flushMs?: number
  schedule?: (fn: () => void, ms: number) => () => void
  location?: () => string
  ignore?: (error: unknown) => boolean
}

export function fingerprint(message: string, stack: string): string {
  const firstFrame = stack.split('\n').find((line) => /\sat\s|@/.test(line)) || ''
  return `${message.slice(0, 120)}|${firstFrame.replace(/:\d+:\d+\)?$/, '').trim().slice(0, 160)}`
}

function describe(error: unknown): { message: string; stack: string } {
  if (error instanceof Error) return { message: error.message || error.name, stack: error.stack || '' }
  if (typeof error === 'string') return { message: error, stack: '' }
  try {
    return { message: JSON.stringify(error)?.slice(0, 300) ?? String(error), stack: '' }
  } catch {
    return { message: String(error), stack: '' }
  }
}

export function createErrorReporter(options: ErrorReporterOptions) {
  const maxBatch = options.maxBatch ?? 20
  const flushMs = options.flushMs ?? 5000
  const schedule =
    options.schedule ??
    ((fn: () => void, ms: number) => {
      const id = setTimeout(fn, ms)
      return () => clearTimeout(id)
    })
  const where = options.location ?? (() => (typeof location === 'undefined' ? '' : location.href))
  const pending = new Map<string, ReportedError>()
  let cancel: (() => void) | null = null
  let sending = false

  async function flush() {
    cancel?.()
    cancel = null
    if (sending || pending.size === 0) return
    const batch = [...pending.values()].slice(0, maxBatch)
    for (const item of batch) pending.delete(fingerprint(item.message, item.stack))
    sending = true
    try {
      await options.send(batch)
    } catch {
      /* 上报失败就丢掉，绝不能再抛错形成循环 */
    } finally {
      sending = false
      if (pending.size) cancel = schedule(() => void flush(), flushMs)
    }
  }

  function report(error: unknown, source: string) {
    if (options.ignore?.(error)) return
    const { message, stack } = describe(error)
    if (!message) return
    const key = fingerprint(message, stack)
    const hit = pending.get(key)
    if (hit) hit.count += 1
    else pending.set(key, { message, stack, url: where(), source, count: 1 })
    if (!cancel && !sending) cancel = schedule(() => void flush(), flushMs)
  }

  return { report, flush, pendingCount: () => pending.size }
}
