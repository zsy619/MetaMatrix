/**
 * 视图态的跨标签页隔离（清单 038）。
 *
 * 背景：
 *   tldraw 把快照分成两类 —— `document`（存服务端，跨设备同步）与
 *   `session`（相机 / 选区 / 当前页，按 tab 存本地）。
 *   元矩阵之前把「阅读位置」也当成文档态存在 localStorage 里，
 *   结果两个标签页打开同一篇文档会互相抢滚动位置：
 *   A 页滚到第 3 屏，B 页打开同一篇就被拽到第 3 屏。
 *
 * 这里提供按 tab 隔离的存储层：
 *   - **视图态**（滚动位置、当前页签、面板折叠等）走 sessionStorage ——
 *     sessionStorage 本身就是浏览器级的「每个标签页一份」，
 *     天然满足 tldraw 的 session 语义，不需要自己发明 tabId。
 *   - **文档态**（正文、折叠树的目录树状态等该跨标签页共享的）继续走 localStorage。
 *
 * 为什么不用自己造 tabId + localStorage 后缀：
 *   那样的键会越攒越多（每个 tab 一份，永不清理），
 *   而且用户关掉标签页后那份数据就成垃圾了。sessionStorage 随标签页关闭自动消失。
 */

/** 视图态存储的键前缀：与 localStorage 的 `rte:scroll:` 区分开。 */
export const VIEW_STATE_PREFIX = 'view:'

/**
 * 视图态存储的前缀化 key。
 *
 * 与滚动记忆模块的 `scrollMemoryKey` 分开：这里给的是
 * 「视图态」这一类的通用前缀，具体用途由调用方拼在后面。
 */
export function viewStateKey(name: string): string {
  return `${VIEW_STATE_PREFIX}${name}`
}

/**
 * 取视图态存储：sessionStorage（每个标签页独立）。
 *
 * 环境不支持时返回 null —— 调用方应当「没有记忆」而不是报错。
 */
export function viewStateStorage(): Storage | null {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return null
    return window.sessionStorage
  } catch {
    // Safari 无痕模式等场景访问 sessionStorage 会抛错。
    return null
  }
}

/**
 * 判断两个视图态是否属于同一个标签页。
 *
 * 用途：跨标签页广播收到变更时，判断「这个变更是不是我自己发出去的」。
 * 靠 sessionStorage 里存的本标签页 id 比对。
 */
const TAB_ID_KEY = viewStateKey('tab-id')

/** 取本标签页 id（没有就生成一个并记下）。 */
export function currentTabId(): string {
  const store = viewStateStorage()
  if (!store) return 'no-storage'
  try {
    const existing = store.getItem(TAB_ID_KEY)
    if (existing) return existing
    const id =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `tab_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
    store.setItem(TAB_ID_KEY, id)
    return id
  } catch {
    return 'no-storage'
  }
}
