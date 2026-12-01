import type { App } from 'vue'
import { ApiError, apiRequest, getToken } from '../api/http'
import { createErrorReporter } from './errorReport'

/** 把 window.onerror、未处理的 Promise 拒绝和 Vue 渲染错误接到上报器上。 */
export function installErrorReporting(app: App) {
  if (typeof window === 'undefined') return
  const reporter = createErrorReporter({
    // 未登录时服务端会拒收，直接丢弃，避免登录页出错时再触发一轮 401 处理。
    send: async (errors) => {
      if (!getToken()) return
      await apiRequest('/client-errors', { method: 'POST', body: { errors } })
    },
    ignore: (error) =>
      error instanceof ApiError || (typeof error === 'string' && /ResizeObserver loop/.test(error)),
  })
  const previous = app.config.errorHandler
  app.config.errorHandler = (err, instance, info) => {
    reporter.report(err, 'vue')
    if (previous) previous(err, instance, info)
    else console.error(err)
  }
  window.addEventListener('error', (ev) => reporter.report(ev.error ?? ev.message, 'window'))
  window.addEventListener('unhandledrejection', (ev) => reporter.report(ev.reason, 'promise'))
  window.addEventListener('pagehide', () => void reporter.flush())
}
