import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { NARROW_LAYOUT_MEDIA_QUERY, resolveToolbarLayout } from '../../../utils/rteNarrowLayout'

/** 工具栏呈现形态：Telegram 紧凑图标条 / 完整功能区 */
export type ToolbarStyle = 'tg' | 'ribbon'

const TOOLBAR_STYLE_KEY = 'rte.toolbar.style'

/**
 * 工具栏形态状态：
 * - 窄屏（≤900px）自动切紧凑态（主栏 +「更多」），否则跟随 expanded；
 * - tg / ribbon 只改「呈现」，不改变功能区 / 紧凑主栏的布局；
 * - 呈现偏好存在 localStorage，读不到就用默认。
 */
export function useToolbarLayout(deps: { expanded: () => boolean }) {
  /** 窄屏判定。窄视口下最大化工具栏会横向撑破视口。 */
  const narrowViewport = ref(false)
  let narrowMediaQuery: MediaQueryList | null = null

  function onNarrowMediaChange(event: MediaQueryListEvent) {
    narrowViewport.value = event.matches
  }

  /** 实际生效的工具栏形态：窄屏一律紧凑，其余跟随 expanded。 */
  const effectiveExpanded = computed(
    () => resolveToolbarLayout(deps.expanded(), narrowViewport.value) === 'expanded',
  )

  /** 最大化时工具栏默认展开。收起后只留第一行，再次进入最大化会重新展开。 */
  const toolbarRowsOpen = ref(effectiveExpanded.value)
  watch(effectiveExpanded, (open) => {
    if (open) toolbarRowsOpen.value = true
  })
  function toggleToolbarRows() {
    toolbarRowsOpen.value = !toolbarRowsOpen.value
  }

  /** Telegram 式紧凑图标条。默认保持既有功能区工具栏，用户主动切换后才写入 localStorage。 */
  const tgStyle = ref(false)
  try {
    const saved = localStorage.getItem(TOOLBAR_STYLE_KEY)
    if (saved === 'ribbon' || saved === 'tg') tgStyle.value = saved === 'tg'
  } catch {
    /* 读不到偏好就用默认的 Telegram 风格 */
  }
  function setToolbarStyle(style: ToolbarStyle) {
    tgStyle.value = style === 'tg'
    try {
      localStorage.setItem(TOOLBAR_STYLE_KEY, style)
    } catch {
      /* 偏好写不进去也不影响使用 */
    }
  }
  function toggleTgStyle() {
    setToolbarStyle(tgStyle.value ? 'ribbon' : 'tg')
  }

  onMounted(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    narrowMediaQuery = window.matchMedia(NARROW_LAYOUT_MEDIA_QUERY)
    narrowViewport.value = narrowMediaQuery.matches
    narrowMediaQuery.addEventListener('change', onNarrowMediaChange)
  })

  onBeforeUnmount(() => {
    narrowMediaQuery?.removeEventListener('change', onNarrowMediaChange)
    narrowMediaQuery = null
  })

  return {
    effectiveExpanded,
    toolbarRowsOpen,
    toggleToolbarRows,
    tgStyle,
    setToolbarStyle,
    toggleTgStyle,
  }
}
