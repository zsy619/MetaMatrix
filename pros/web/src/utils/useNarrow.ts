/**
 * 窄屏判定（清单 008：移动端抽屉式树导航）。
 *
 * 为什么单独一个模块：
 *   响应式判定散落在各组件里就会各写一份 matchMedia，断点值对不上、
 *   SSR / 测试环境（无 window）还会抛错。这里收口一处：
 *   - 断点值统一；
 *   - 统一处理「环境没有 matchMedia」的情况（Node 环境、隐私模式）；
 *   - 统一在组件卸载时移除监听，避免内存泄漏。
 *
 * 用法：
 *   const narrow = useNarrow()
 *   if (narrow.value) { ... }
 */

import { onBeforeUnmount, onMounted, ref, type Ref } from 'vue'

/** 移动端断点：768px 以下视为窄屏（平板竖屏仍按桌面处理）。 */
export const NARROW_MQ = '(max-width: 768px)'

/** 平板断点：1024px 以下目录树改窄一点（还没到抽屉，但双栏太挤）。 */
export const TABLET_MQ = '(max-width: 1024px)'

/**
 * 判断当前环境是否支持 matchMedia。
 * Node（SSR / 单测）没有 window.matchMedia，要先判一次。
 */
export function canMatchMedia(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
}

/** 读取一次性断点值；环境不支持时返回 fallback。 */
export function readMediaQuery(query: string, fallback = false): boolean {
  if (!canMatchMedia()) return fallback
  try {
    return window.matchMedia(query).matches
  } catch {
    return fallback
  }
}

/**
 * 响应式地跟踪一个媒体查询。
 *
 * @param query 媒体查询字符串，默认窄屏断点
 * @param fallback 环境不支持 matchMedia 时的初值（单测里默认 false = 桌面）
 */
export function useNarrow(query: string = NARROW_MQ, fallback = false): Ref<boolean> {
  const matches = ref(readMediaQuery(query, fallback))
  let mql: MediaQueryList | null = null

  function onChange(event: MediaQueryListEvent | MediaQueryList) {
    matches.value = event.matches
  }

  /** 重新读一次断点值（resize 兜底用）。 */
  function recheck() {
    matches.value = readMediaQuery(query, matches.value)
  }

  onMounted(() => {
    if (!canMatchMedia()) return
    try {
      mql = window.matchMedia(query)
      matches.value = mql.matches
      mql.addEventListener('change', onChange)
    } catch {
      // 老浏览器只支持 addListener：退化成它，仍能工作。
      try {
        mql = window.matchMedia(query)
        matches.value = mql.matches
        mql.addListener?.(onChange)
      } catch {
        mql = null
      }
    }
    // 兜底：某些内嵌 WebView / 浏览器自动化环境里 matchMedia 的 change 事件
    // 会在导航后丢失，导致断点判定卡在旧值。resize 事件里重新读一次。
    window.addEventListener('resize', recheck)
  })

  onBeforeUnmount(() => {
    window.removeEventListener('resize', recheck)
    if (!mql) return
    try {
      mql.removeEventListener?.('change', onChange)
      mql.removeListener?.(onChange)
    } catch {
      /* 卸载期清理失败不影响功能 */
    }
    mql = null
  })

  return matches
}
