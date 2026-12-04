/**
 * 读屏播报器（aria-live）。
 *
 * 为什么需要：`ElMessage` 是**视觉**提示——保存失败、文档被冻结、协同降级这些
 * 状态变化，读屏用户完全感知不到。这里挂一个全局的 polite 区域，
 * 任何地方调 `announce('…')` 都会被读出来。
 *
 * 设计要点：
 * - 单例：全页面只有一个 live region，避免读屏被多个区域刷屏；
 * - 先清空再写入：同一句话连续两次也要播报第二次（否则读屏认为没变化）；
 * - 不依赖 Vue：纯 DOM，SSR / 无 document 环境直接静默返回。
 */

const REGION_ID = 'mm-a11y-announcer'

let region: HTMLElement | null = null
let clearTimer: ReturnType<typeof setTimeout> | null = null

function ensureRegion(): HTMLElement | null {
  if (typeof document === 'undefined') return null
  if (region && region.isConnected) return region
  const existing = document.getElementById(REGION_ID)
  if (existing) {
    region = existing
    return region
  }
  const el = document.createElement('div')
  el.id = REGION_ID
  el.setAttribute('role', 'status')
  el.setAttribute('aria-live', 'polite')
  el.setAttribute('aria-atomic', 'true')
  // 视觉隐藏但读屏可读：不能用 display:none / visibility:hidden。
  el.style.cssText =
    'position:fixed;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0;'
  document.body.appendChild(el)
  region = el
  return region
}

/**
 * 播报一句话。
 *
 * `assertive` 用于「操作被拒绝」这类必须立刻打断的场景（保存被冻结拒绝）；
 * 默认 polite，用于「已完成」这类可以等当前朗读结束的消息。
 */
export function announce(message: string, options?: { assertive?: boolean }): void {
  // 空消息不建区域：避免页面一加载就多一个空的 live region。
  if (!message) return
  const el = ensureRegion()
  if (!el) return
  el.setAttribute('aria-live', options?.assertive ? 'assertive' : 'polite')
  // 清空后延迟一帧再写：读屏需要先观察到「内容被清空」才会重播同一句。
  el.textContent = ''
  if (clearTimer) clearTimeout(clearTimer)
  clearTimer = setTimeout(() => {
    if (region) region.textContent = message
  }, 30)
}

/** 清空播报区（关闭弹窗、切换文档时用，避免上一条残留被重读）。 */
export function clearAnnouncement(): void {
  if (region) region.textContent = ''
}
