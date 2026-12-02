/**
 * 097 · 前端错误自动上报（编辑器作用域）。
 *
 * 捕获 window 的 error 事件与未处理的 Promise 拒绝，附带**当前文档 id、页面路径、
 * 用户可见摘要**后批量上报到既有接口 POST /client-errors。
 *
 * 与既有 utils/errorReport.ts 的区别：
 * - errorReport.ts 是**全站级**通用上报（登录页也会装）；
 * - 本模块是**编辑器级**，额外带 docId / path / summary，且只关心编辑器相关的错误。
 * 两者可以共存，各自独立队列，不会互相抢批次。
 *
 * 后端现状（不改后端，仅记录需要补的东西）：
 * - POST /client-errors 已存在，body 形如 {"errors":[{message,stack,url,source,count}]}，
 *   服务端把每条写进日志。
 * - TODO(后端)：ClientError 结构体目前**没有** doc_id / path / summary 三个字段，
 *   这三个值虽然随请求发出，但服务端解析时会丢弃，只能落到日志里。
 *   需要后端给 ClientError 补上 doc_id、path、summary 字段并写进日志/审计表，
 *   才能真正按文档维度聚合错误。本模块不自行改后端。
 */

import { apiRequest } from '../api/http'

/** 一条上报的错误。 */
export interface RteReportedError {
  /** 错误摘要（面向排查） */
  message: string
  /** 堆栈 */
  stack: string
  /** 出错页面路径（带 docId 便于定位） */
  url: string
  /** 来源标识，如 rte:window / rte:promise */
  source: string
  /** 同指纹合并后的次数 */
  count: number
  /** TODO(后端)：当前文档 id，后端 ClientError 尚未接收该字段 */
  docId?: string
  /** TODO(后端)：页面路径，后端 ClientError 尚未接收该字段 */
  path?: string
  /** TODO(后端)：用户可见摘要，后端 ClientError 尚未接收该字段 */
  summary?: string
}

/** 错误上下文：由调用方提供，随每条错误一起上报。 */
export interface RteErrorContext {
  /** 当前文档 id */
  docId?: string | null
  /** 页面路径 */
  path?: string | null
}

/** 上报发送器。 */
export type RteErrorSender = (errors: RteReportedError[]) => Promise<void>

export interface RteErrorReporterOptions {
  /** 批量发送函数 */
  send: RteErrorSender
  /** 读取当前上下文 */
  getContext?: () => RteErrorContext
  /** 单批最多条数，默认 20（与服务端上限一致） */
  maxBatch?: number
  /** 收到第一条错误后多久合并发送，默认 5000ms */
  flushMs?: number
  /** 注入的调度器，便于测试 */
  schedule?: (fn: () => void, ms: number) => () => void
  /** 读取当前页面地址 */
  location?: () => string
  /** 忽略规则（如接口错误已有提示，不重复上报） */
  ignore?: (error: unknown) => boolean
}

export interface RteErrorReporter {
  /** 上报一条错误 */
  report(error: unknown, source: string): void
  /** 立即发送队列里的全部错误 */
  flush(): Promise<void>
  /** 队列里待发送的条数 */
  pendingCount(): number
}

/** 把任意异常整理成「消息 + 堆栈」。 */
function describe(error: unknown): { message: string; stack: string } {
  if (error instanceof Error) {
    return { message: error.message || error.name, stack: error.stack || '' }
  }
  if (typeof error === 'string') return { message: error, stack: '' }
  try {
    return { message: JSON.stringify(error)?.slice(0, 300) ?? String(error), stack: '' }
  } catch {
    return { message: String(error), stack: '' }
  }
}

/**
 * 生成「用户可见摘要」：给非前端同学看的一句话。
 *
 * 规则：优先用异常自身类型 + 消息，去掉堆栈细节与路径噪音，限制长度。
 */
export function summarizeError(error: unknown, maxLen = 120): string {
  if (error instanceof Error) {
    const name = error.name || 'Error'
    const message = (error.message || '').replace(/\s+/g, ' ').trim()
    const text = message ? `${name}: ${message}` : name
    return text.length > maxLen ? `${text.slice(0, maxLen)}…` : text
  }
  if (typeof error === 'string') {
    const text = error.replace(/\s+/g, ' ').trim()
    return text.length > maxLen ? `${text.slice(0, maxLen)}…` : text
  }
  const { message } = describe(error)
  const text = message.replace(/\s+/g, ' ').trim()
  return text.length > maxLen ? `${text.slice(0, maxLen)}…` : text
}

/** 同指纹合并：同一条错误的首次堆栈帧 + 消息。 */
export function errorFingerprint(message: string, stack: string): string {
  const firstFrame = stack.split('\n').find((line) => /\sat\s|@/.test(line)) || ''
  return `${message.slice(0, 120)}|${firstFrame.replace(/:\d+:\d+\)?$/, '').trim().slice(0, 160)}`
}

/**
 * 创建上报器：同指纹合并计数、定时批量发送、发送失败不再制造新错误。
 */
export function createRteErrorReporter(
  options: RteErrorReporterOptions,
): RteErrorReporter {
  const maxBatch = options.maxBatch ?? 20
  const flushMs = options.flushMs ?? 5000
  const schedule =
    options.schedule ??
    ((fn: () => void, ms: number) => {
      const id = setTimeout(fn, ms)
      return () => clearTimeout(id)
    })
  const where =
    options.location ??
    (() => (typeof location === 'undefined' ? '' : location.pathname + location.search))
  const getContext = options.getContext ?? (() => ({}) as RteErrorContext)

  const pending = new Map<string, RteReportedError>()
  let cancel: (() => void) | null = null
  let sending = false

  async function flush(): Promise<void> {
    cancel?.()
    cancel = null
    if (sending || pending.size === 0) return
    const batch = [...pending.values()].slice(0, maxBatch)
    for (const item of batch) pending.delete(errorFingerprint(item.message, item.stack))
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

  function report(error: unknown, source: string): void {
    if (options.ignore?.(error)) return
    const { message, stack } = describe(error)
    if (!message) return
    const context = getContext()
    const docId = context.docId ?? ''
    const path = context.path ?? where()
    const key = errorFingerprint(message, stack)
    const hit = pending.get(key)
    if (hit) {
      hit.count += 1
      // 上下文可能随时间变化（切了文档），以最新为准。
      hit.docId = docId || hit.docId
      hit.path = path || hit.path
      return
    }
    pending.set(key, {
      message,
      stack,
      url: docId ? `${path}?doc=${docId}` : path,
      source,
      count: 1,
      docId: docId || undefined,
      path: path || undefined,
      summary: summarizeError(error),
    })
    if (!cancel && !sending) cancel = schedule(() => void flush(), flushMs)
  }

  return { report, flush, pendingCount: () => pending.size }
}

/**
 * 默认发送器：打到既有接口 POST /client-errors。
 *
 * 令牌由 apiRequest 内部统一注入（与全站其它请求同一条管线），本模块不自己读令牌。
 * 未登录时服务端会拒收，这里直接丢弃，避免登录页报错再触发一轮 401 处理。
 */
export async function sendRteErrors(errors: RteReportedError[]): Promise<void> {
  if (!errors.length) return
  await apiRequest('/client-errors', { method: 'POST', body: { errors } })
}

export interface InstallRteErrorReporterOptions {
  /** 读取当前文档 id / 页面路径 */
  getContext?: () => RteErrorContext
  /** 自定义发送器，默认 sendRteErrors */
  send?: RteErrorSender
  /** 忽略规则 */
  ignore?: (error: unknown) => boolean
  /** 合并发送间隔（毫秒） */
  flushMs?: number
}

/**
 * 装上全局监听（window error / unhandledrejection）。
 *
 * @returns 卸载函数
 */
export function installRteErrorReporter(
  options: InstallRteErrorReporterOptions = {},
): () => void {
  if (typeof window === 'undefined') return () => {}
  const reporter = createRteErrorReporter({
    send: options.send ?? sendRteErrors,
    getContext: options.getContext,
    flushMs: options.flushMs,
    ignore: options.ignore,
  })

  const onError = (event: ErrorEvent) => {
    reporter.report(event.error ?? event.message, 'rte:window')
  }
  const onRejection = (event: PromiseRejectionEvent) => {
    reporter.report(event.reason, 'rte:promise')
  }
  const onPageHide = () => {
    void reporter.flush()
  }

  window.addEventListener('error', onError)
  window.addEventListener('unhandledrejection', onRejection)
  window.addEventListener('pagehide', onPageHide)

  return () => {
    window.removeEventListener('error', onError)
    window.removeEventListener('unhandledrejection', onRejection)
    window.removeEventListener('pagehide', onPageHide)
  }
}
