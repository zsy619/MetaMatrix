<script setup lang="ts">
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RTE_BINDINGS } from './bindings'
import { alignToolTitle, blockMenuTitle, clampToolbarQuery, codeLangTitle, cycleSearchIndex, disabledToolTitle, EMPTY_GROUP_NOTE, FOCUS_MODE_NOTE, fontFamilyCaption, groupHandleTitle, LAST_TOOLBAR_QUERY_KEY, lineHeightCaption, listToolLabel, menuFocusStep, menuToolNeedsCaret, pageSizeTitle, moreToolsCaption, moreToolsTitle, ribbonSearchLabel, ribbonTabForDigit, ribbonTabHintParts, ribbonTabShort, ribbonTabTabIndex, ribbonTypeaheadQuery, SEARCH_INPUT_HINT, searchEnterActivates, searchGroupCaption, shortcutFromTitle, stepRibbonTab, stepRibbonTabBy, tableToolLabel, toolbarActionTitle, toolbarGroupReorderAllowed, toolbarMenuItemTitle, toolbarSearchStatus, toolIsUnavailable, zoomToolLabel, zoomToolTitle } from '../../utils/rteToolbarOptimize'
import { useParentScopeStamp } from './inheritScope'
import { buildChartGroups } from '../../utils/echarts/chartGroups'
import { TABLE_MENU_ICONS } from './tableMenuIcons'
import { TABLE_MENU_GROUPS, placeMenuFlyout } from './tableMenuGroups'
import RteMenuGlyph from './RteMenuGlyph.vue'
import RteChartGroupMenu from './RteChartGroupMenu.vue'
import RteColorBoard from './RteColorBoard.vue'
import RteSpacingFields from './RteSpacingFields.vue'
import RteTemplatePicker from './RteTemplatePicker.vue'
import RteWordStatsPanel from './RteWordStatsPanel.vue'
import RteEmojiPicker from './RteEmojiPicker.vue'
import RteSpecialCharsPicker from './RteSpecialCharsPicker.vue'
import { buildWordStatsPanelData } from '../../utils/rteWordStats'
import { formatExportStats } from '../../utils/rteExportStats'
import IconGlyph from '../common/IconGlyph.vue'
import { EXPORT_MENU_ICONS, IMPORT_MENU_ICONS } from '../../utils/rteExportMenuIcons'
import { EXPORT_IMAGE_MARGIN_PRESETS } from '../../utils/rteExportImageMargin'

const injected = inject(RTE_BINDINGS)
if (!injected) throw new Error('RteToolbar 必须放在 RichTextEditor 里')
// 判空后单独取常量别名：闭包里 TS 不会保留对可空变量的收窄。
const rte = injected
/* —— 个性化设置面板：组内按钮的显隐与顺序 —— */
type GroupButtonEntry = {
  key: string
  label: string
  hidden: boolean
  canMoveUp: boolean
  canMoveDown: boolean
}
// 用一个已判空的别名，避免闭包里 rte 的可选类型报错（与文件内既有写法保持一致）
const bindings = rte!
const groupButtonEntries = computed<GroupButtonEntry[]>(() =>
  bindings.toolbarGroupButtonEntries(bindings.toolbarGroupButtonsGroupId) as GroupButtonEntry[],
)
const groupButtonLabel = computed(() => {
  const found = bindings.visibleToolbarGroups.find(
    (group: { id: string; label: string }) => group.id === bindings.toolbarGroupButtonsGroupId,
  )
  return found?.label || '本分组'
})
const groupButtonVisibleCount = computed(
  () => groupButtonEntries.value.filter((entry) => !entry.hidden).length,
)
/** 上移 / 下移一位。 */
function moveGroupButtonBy(entry: GroupButtonEntry, dir: -1 | 1) {
  bindings.moveToolbarGroupButton(bindings.toolbarGroupButtonsGroupId, entry.key, dir)
}
/** 置顶 / 置底。 */
function moveGroupButtonToEdge(entry: GroupButtonEntry, edge: 'top' | 'bottom') {
  bindings.moveToolbarGroupButtonToEdge(bindings.toolbarGroupButtonsGroupId, entry.key, edge)
}
/** Alt + ↑ / ↓ 也可以调顺序（键盘可达）。 */
function onGroupButtonKeydown(event: KeyboardEvent, entry: GroupButtonEntry) {
  if (!event.altKey) return
  if (event.key === 'ArrowUp') {
    event.preventDefault()
    moveGroupButtonBy(entry, -1)
  } else if (event.key === 'ArrowDown') {
    event.preventDefault()
    moveGroupButtonBy(entry, 1)
  }
}
const tableMenuGroup = ref('')
const lastToolbarQuery = ref('')
const tableMenuFlyout = ref({ top: 0, left: 0 })
function openTableMenuGroup(id: string, event: MouseEvent) {
  tableMenuGroup.value = id
  const el = event.currentTarget as HTMLElement | null
  if (!el) return
  tableMenuFlyout.value = placeMenuFlyout(el)
}
function tableMenuOps(keys: readonly string[]) {
  const items = rte.tableOpItems as Array<{
    key: string
    label: string
    title?: string
    run: () => void
    insertCount?: boolean
    danger?: boolean
    disabled?: () => boolean
    sepBefore?: boolean
    active?: () => boolean
  }>
  return keys.map((key) => items.find((op) => op.key === key)).filter((op): op is NonNullable<typeof op> => !!op)
}
/** Ribbon 标签页列表：显式类型，避免模板里 map/filter 的参数退化成隐式 any。 */
const ribbonTabs = computed<Array<{ id: string; label: string }>>(
  () => (rte.ribbonTabs || []) as Array<{ id: string; label: string }>,
)

/** 把导出内部阶段转换为可理解的中文状态，不向用户暴露英文实现标识。 */
function exportPhaseLabel() {
  const labels: Record<string, string> = {
    prepare: '准备导出',
    rasterize: '生成高清图像',
    paginate: '规划分页',
    render: '渲染页面',
    finalize: '生成文件',
  }
  return labels[rte.exportPhase] || '正在导出'
}

const rteBindings = rte
const vRteFloat = rteBindings.vRteFloat
useParentScopeStamp()

/** 字数面板的入参（面板组件自己管排版，这里只做数据汇总）。 */
const wordStatsPanelProps = computed(() => buildWordStatsPanelData(rte))

/** 导出菜单顶部的篇幅预估（字数 / 图 / 表 / 约几页）。 */
const exportStatsText = computed(() => formatExportStats(rte.exportStats ?? { chars: 0, images: 0, tables: 0, paragraphs: 0, pages: 1 }))

/**
 * 编辑 / 预览 / 源码 三个模式按钮。
 * 只读态只留「预览」：源码面板能直接改写正文，「编辑」在只读态也是空承诺。
 */
const viewModeOptions = computed(() =>
  (rte.VIEW_MODE_OPTIONS as ReadonlyArray<{ id: string; label: string; icon: string; title: string }>)
    .filter((opt) => (rte.readOnly?.() === true ? opt.id === 'preview' : true)),
)

/**
 * 图表一级分类（基础 / 统计 / 关系 / 层级 / 地理 / 金融 / 坐标系 / 组件 / 3D·GL）。
 * 每个分类在工具栏上是独立的下拉按钮，下拉里只列该分类下的具体图表类型。
 */
const echartsGroups = buildChartGroups()
const chartGroupById = new Map(echartsGroups.map((item) => [item.group.id, item]))

/** 工具 key（chart:basic）→ 一级分类 id（basic）。 */
function chartGroupIdOfTool(key: string): string {
  return key.startsWith('chart:') ? key.slice('chart:'.length) : ''
}

/** 某个一级分类下的具体图表类型（类别 + 模板）。 */
function chartCategoriesOf(groupId: string) {
  return chartGroupById.get(groupId)?.categories || []
}

/** 下拉面板标题：如「基础图表」。 */
function chartGroupTitle(key: string): string {
  const group = chartGroupById.get(chartGroupIdOfTool(key))
  return group ? `${group.group.label}图表` : '图表'
}

/** 下拉面板副标题：一级分类的说明（折线 / 柱状 / 饼图 / 散点）。 */
function chartGroupHint(key: string): string {
  return chartGroupById.get(chartGroupIdOfTool(key))?.group.hint || ''
}


/** 只滚动工具栏自己的横向或纵向容器，避免 scrollIntoView 把正文或整页一起带走。 */
function scrollToolbarItemIntoView(el: Element | null | undefined) {
  if (!(el instanceof HTMLElement)) return
  let parent = el.parentElement
  while (parent) {
    const style = getComputedStyle(parent)
    const canX = /(auto|scroll)/.test(style.overflowX) && parent.scrollWidth > parent.clientWidth + 1
    const canY = /(auto|scroll)/.test(style.overflowY) && parent.scrollHeight > parent.clientHeight + 1
    if (canX || canY) {
      const pr = parent.getBoundingClientRect()
      const er = el.getBoundingClientRect()
      if (canX) {
        if (er.left < pr.left) parent.scrollLeft -= pr.left - er.left
        else if (er.right > pr.right) parent.scrollLeft += er.right - pr.right
      }
      if (canY) {
        if (er.top < pr.top) parent.scrollTop -= pr.top - er.top
        else if (er.bottom > pr.bottom) parent.scrollTop += er.bottom - pr.bottom
      }
      return
    }
    parent = parent.parentElement
  }
}

function onRibbonTab(id: string, event: MouseEvent) {
  clearToolbarQuery()
  rteBindings.setRibbonTab(id)
  const toolbar = (event.currentTarget as HTMLElement | null)?.closest('.rte-toolbar')
  scrollToolbarItemIntoView(toolbar?.querySelector(`[data-ribbon-tab="${id}"]`))
  scrollToolbarItemIntoView(toolbar?.querySelector(`[data-group-id="${id}"]`))
}

function onRibbonTabsKeydown(event: KeyboardEvent) {
  const ids = (rteBindings.ribbonTabs || []).map((tab: { id: string }) => tab.id)
  if (event.key === 'PageDown' || event.key === 'PageUp') {
    event.preventDefault()
    clearToolbarQuery()
    rteBindings.setRibbonTab(stepRibbonTabBy(ids, rteBindings.ribbonTab, event.key === 'PageDown' ? 3 : -3))
    return
  }
  if (event.altKey && /^[1-9]$/.test(event.key)) {
    const picked = ribbonTabForDigit(ids, Number(event.key))
    if (!picked) return
    event.preventDefault()
    clearToolbarQuery()
    rteBindings.setRibbonTab(picked)
    return
  }
  if (!event.metaKey && !event.ctrlKey && !event.altKey) {
    const typed = ribbonTypeaheadQuery(event.key, rteBindings.toolbarQuery || '')
    if (typed != null) {
      event.preventDefault()
      rteBindings.toolbarQuery = typed
      const input = document.querySelector('.rte-toolbar-search input')
      if (input instanceof HTMLInputElement) input.focus()
      return
    }
  }
  const move = event.key === 'ArrowRight' ? 'next' : event.key === 'ArrowLeft' ? 'prev' : event.key === 'Home' ? 'home' : event.key === 'End' ? 'end' : ''
  if (!move) return
  const next = stepRibbonTab(ids, rteBindings.ribbonTab, move)
  event.preventDefault()
  rteBindings.setRibbonTab(next)
  const tabs = (event.currentTarget as HTMLElement | null)?.querySelector(`[data-ribbon-tab="${next}"]`)
  if (tabs instanceof HTMLElement) {
    tabs.focus()
    scrollToolbarItemIntoView(tabs)
  }
}

function toolbarSearchCount(): number {
  const groups = rteBindings.visibleToolbarGroups || []
  return groups.reduce((sum: number, group: { tools?: unknown[] }) => sum + (group.tools?.length || 0), 0)
}
function toolbarSearchMessage(): string {
  const groups = rteBindings.visibleToolbarGroups || []
  const bestTool = groups[0]?.tools?.[0]
  const best = bestTool?.label || ''
  const place = groups[0]?.label || ''
  return toolbarSearchStatus(
    rteBindings.toolbarQuery || '',
    toolbarSearchCount(),
    best,
    toolbarSearchCount() >= 24,
    place,
    toolIsUnavailable(bestTool),
  )
}
/** 栏目悬停提示：显示完整栏目名 + 里面有哪些命令。 */
const ribbonHint = ref<{ title: string; desc: string; left: number; top: number } | null>(null)

function showRibbonHint(tab: { id: string; label: string }, event: Event) {
  const el = event.currentTarget as HTMLElement | null
  if (!el) return
  const rect = el.getBoundingClientRect()
  const parts = ribbonTabHintParts(tab.id, tab.label)
  ribbonHint.value = {
    title: parts.title,
    desc: parts.desc,
    left: Math.round(rect.left + rect.width / 2),
    top: Math.round(rect.bottom + 6),
  }
}

function hideRibbonHint() {
  ribbonHint.value = null
}

function ribbonHitCount(id: string): number {
  if (!rteBindings.toolbarQuery) return 0
  const group = (rteBindings.visibleToolbarGroups || []).find((item: { id: string; tools?: unknown[] }) => item.id === id)
  return group?.tools?.length || 0
}
function imageLayoutSelected(opt: { align: string; layout: string }): boolean {
  const attrs = rteBindings.editor?.getAttributes?.('image')
  return !!attrs && attrs.align === opt.align && attrs.layout === opt.layout
}
function currentAlignName(): string {
  if (rteBindings.isActive?.({ textAlign: 'center' })) return 'center'
  if (rteBindings.isActive?.({ textAlign: 'right' })) return 'right'
  if (rteBindings.isActive?.({ textAlign: 'justify' })) return 'justify'
  if (rteBindings.isActive?.({ textAlign: 'left' })) return 'left'
  return ''
}
function rememberToolbarQuery() {
  const query = clampToolbarQuery(String(rteBindings.toolbarQuery || '').trim())
  if (!query) return
  lastToolbarQuery.value = query
  try {
    sessionStorage.setItem(LAST_TOOLBAR_QUERY_KEY, query)
  } catch {
    /* 无存储时仍保留本次会话里的上次搜索 */
  }
}
function onToolbarQueryInput() {
  const next = clampToolbarQuery(String(rteBindings.toolbarQuery || ''))
  if (next !== rteBindings.toolbarQuery) rteBindings.toolbarQuery = next
  rememberToolbarQuery()
}
function clearToolbarQuery(focusInput = false) {
  rememberToolbarQuery()
  rteBindings.toolbarQuery = ''
  if (focusInput !== true) return
  void nextTick(() => {
    const input = document.querySelector('.rte-toolbar-search input')
    if (input instanceof HTMLInputElement) input.focus()
  })
}
function onGroupPointerDown(id: string, event: PointerEvent) {
  if (!toolbarGroupReorderAllowed(rteBindings.toolbarQuery || '')) return
  rteBindings.onToolbarHandlePointerDown(id, event)
}
function onGroupRestore(id: string) {
  if (!toolbarGroupReorderAllowed(rteBindings.toolbarQuery || '')) return
  rteBindings.restoreToolbarGroupButtons(id)
}
function onGroupContextMenu(id: string, event: MouseEvent) {
  if (!toolbarGroupReorderAllowed(rteBindings.toolbarQuery || '')) return
  rteBindings.onToolbarGroupContextMenu(id, event)
}
function moreMenuButtons(): HTMLElement[] {
  const root = document.querySelector('.rte-more-menu')
  if (!root) return []
  return [...root.querySelectorAll('button')].filter(
    (el): el is HTMLButtonElement => el instanceof HTMLElement && !el.hasAttribute('disabled'),
  )
}
function onMoreMenuKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    rteBindings.closeMore()
    const opener = document.querySelector('[data-rte-anchor="more"]')
    if (opener instanceof HTMLElement) opener.focus()
    return
  }
  const target = event.target
  if (target instanceof HTMLElement && target.closest('input, textarea, [contenteditable="true"]')) return
  const buttons = moreMenuButtons()
  const current = target instanceof HTMLElement ? target.closest('button') : null
  const index = current instanceof HTMLElement ? buttons.indexOf(current) : -1
  const next = menuFocusStep(index, buttons.length, event.key)
  if (next == null) return
  event.preventDefault()
  buttons[next]?.focus()
}
function onMoreButtonKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && rteBindings.moreOpen) {
    event.preventDefault()
    rteBindings.closeMore()
    return
  }
  if (event.key !== 'ArrowDown') return
  event.preventDefault()
  if (!rteBindings.moreOpen) {
    rteBindings.markToolbarMenuOpening()
    rteBindings.moreOpen = true
    return
  }
  moreMenuButtons()[0]?.focus()
}
function onToolbarSearchKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.stopPropagation()
    clearToolbarQuery()
    return
  }
  if (event.key === 'Enter' || event.key === 'ArrowDown') {
    event.preventDefault()
    focusFirstMatchedTool()
    return
  }
  if (event.altKey && event.key === 'ArrowUp' && !String(rteBindings.toolbarQuery || '').trim() && lastToolbarQuery.value) {
    event.preventDefault()
    rteBindings.toolbarQuery = lastToolbarQuery.value
  }
}
function focusFirstMatchedTool() {
  const best = rteBindings.visibleToolbarGroups?.[0]?.tools?.[0]
  const button = document.querySelector('[data-search-best] button.rte-tool:not([disabled])')
    || document.querySelector('.rte-toolbar-tools button.rte-tool:not([disabled])')
  if (!(button instanceof HTMLElement)) return
  if (searchEnterActivates(toolbarSearchCount(), toolIsUnavailable(best))) {
    button.click()
    clearToolbarQuery()
    return
  }
  button.focus()
}
function onMatchedToolKeydown(event: KeyboardEvent) {
  if (!String(rteBindings.toolbarQuery || '').trim()) return
  if (event.altKey || event.metaKey || event.ctrlKey) return
  if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
  const target = event.target
  if (!(target instanceof HTMLElement)) return
  if (target.closest('input, textarea, [contenteditable="true"]')) return
  const current = target.closest('button.rte-tool')
  if (!(current instanceof HTMLElement) || current.hasAttribute('disabled')) return
  const buttons = [...document.querySelectorAll('.rte-toolbar-tools button.rte-tool:not([disabled])')].filter(
    (el): el is HTMLElement => el instanceof HTMLElement,
  )
  const index = buttons.indexOf(current)
  if (index < 0) return
  event.preventDefault()
  buttons[cycleSearchIndex(index, buttons.length, event.key === 'ArrowRight' ? 1 : -1)]?.focus()
}
onMounted(() => {
  const tab = document.querySelector(`[data-ribbon-tab="${rteBindings.ribbonTab}"]`)
  scrollToolbarItemIntoView(tab)
  try {
    const saved = sessionStorage.getItem(LAST_TOOLBAR_QUERY_KEY)
    if (saved) lastToolbarQuery.value = clampToolbarQuery(saved)
  } catch {
    /* 读不到上次搜索时，Alt+上 只在本次会话里生效 */
  }
  // 任何一次按下（打开颜色面板、点击按钮…）都立刻收起气泡，
 // 不给提示任何压在面板上的机会。
  document.addEventListener('mousedown', hideAllHints, true)
  document.addEventListener('touchstart', hideAllHints, true)
  // 键盘聚焦时把原生 title 还原，键盘用户仍能拿到提示文本。
  document.addEventListener('focusin', restoreNativeTitle, true)
  document.addEventListener('focusout', stripNativeTitle, true)
})
onBeforeUnmount(() => {
  document.removeEventListener('mousedown', hideAllHints, true)
  document.removeEventListener('touchstart', hideAllHints, true)
  document.removeEventListener('focusin', restoreNativeTitle, true)
  document.removeEventListener('focusout', stripNativeTitle, true)
})
watch(() => rteBindings.moreOpen, (open) => {
  if (!open) return
  void nextTick(() => moreMenuButtons()[0]?.focus())
})
watch(() => rteBindings.toolbarQuery, () => {
  requestAnimationFrame(() => {
    scrollToolbarItemIntoView(document.querySelector('[data-search-best]'))
  })
})

/** 「更多」面板里的工具栏设置分组清单（勾选显隐 / 调整顺序）。 */
const showToolbarSettings = ref(false)

/** Telegram 风格的悬停气泡提示：跟随按钮定位，Teleport 到 body，避免被横向滚动容器裁剪。 */
const tgTip = ref<{ text: string; x: number; y: number; align: 'center' | 'right' } | null>(null)
let tgTipTimer: number | null = null
function clearTgTipTimer() {
  if (tgTipTimer != null) {
    window.clearTimeout(tgTipTimer)
    tgTipTimer = null
  }
}

/**
 * 这个按钮下面是否已经展开了浮层面板（注音 / 大小写 / 字号 …）。
 * 展开时不能再冒气泡：气泡正好落在面板上方，会把第一项盖住。
 */
function hasOpenFloatPanel(host: HTMLElement): boolean {
  if (host.getAttribute('aria-expanded') === 'true') return true
  const anchor = host.closest('[data-rte-anchor]') as HTMLElement | null
  const key = anchor?.getAttribute('data-rte-anchor')
  if (!key) return false
  return !!document.querySelector(`[data-rte-float-key="${key}"]`)
}

/**
 * 常驻气泡提示（Telegram 式）：两种工具栏风格都生效。
 * - 文本取 data-tip，其次取原生 title（因此禁用原因「（当前不可用）」也能提示）；
 * - 悬停 320ms 后才出现，移开即消失（Telegram 的延迟提示手感）；
 * - 永久摘掉原生 title：浏览器自带气泡会压在刚打开的颜色/高亮面板上，
 *   而且移开按钮后它还会补回来继续挡着；这里只保留 Telegram 风格的自定义气泡。
 */
function onToolbarMouseover(event: MouseEvent) {
  const target = event.target as HTMLElement | null
  const host = target?.closest?.('[data-tip], [title]') as HTMLElement | null
  if (!host) return
  const text = host.getAttribute('data-tip') || host.getAttribute('title') || ''
  if (!text) return
  // 已经展开下拉面板（悬停即展开的那一类）：不冒气泡，避免压住面板第一项。
  if (hasOpenFloatPanel(host)) {
    clearTgTipTimer()
    tgTip.value = null
    return
  }
  if (host.hasAttribute('title')) {
    // 文本转存到 data-tip：自定义气泡继续可用，原生气泡不再出现。
    host.setAttribute('data-tip', text)
    host.removeAttribute('title')
  }
  const rect = host.getBoundingClientRect()
  clearTgTipTimer()
  tgTipTimer = window.setTimeout(() => {
    // 面板可能在 320ms 等待期间才展开（悬停展开），这时不再弹气泡。
    if (hasOpenFloatPanel(host)) {
      tgTipTimer = null
      return
    }
    // 偏右的按钮：气泡右对齐到按钮右边缘，
    // 否则居中后会被裁成竖排、还压住右侧面板。
    const nearRightEdge = rect.right > window.innerWidth * 0.6
    const x = nearRightEdge ? rect.right : rect.left + rect.width / 2
    tgTip.value = {
      text,
      x: Math.min(Math.max(x, 90), window.innerWidth - 12),
      y: rect.bottom + 8,
      align: nearRightEdge ? 'right' : 'center',
    }
    tgTipTimer = null
  }, 320)
}
function onToolbarMouseout(event: MouseEvent) {
  const target = event.target as HTMLElement | null
  const host = target?.closest?.('[data-tip], [title]') as HTMLElement | null
  if (!host) return
  const to = event.relatedTarget as HTMLElement | null
  if (to && host.contains(to)) return
  clearTgTipTimer()
  tgTipTimer = window.setTimeout(() => {
    tgTip.value = null
    tgTipTimer = null
  }, 80)
}

/** 立刻收起所有提示气泡（点击 / 打开面板时用）。 */
function hideAllHints() {
  clearTgTipTimer()
  tgTip.value = null
  ribbonHint.value = null
}

/** 键盘聚焦：把 data-tip 还原成原生 title，键盘用户仍能拿到提示。 */
function restoreNativeTitle(event: FocusEvent) {
  const host = (event.target as HTMLElement | null)?.closest?.('[data-tip]') as HTMLElement | null
  if (!host) return
  // 只在键盘聚焦时还原；鼠标点击也会聚焦按钮，还原 title 会让浏览器气泡重新冒出来。
  try {
    if (!host.matches(':focus-visible')) return
  } catch {
    return
  }
  const text = host.getAttribute('data-tip')
  if (text && !host.hasAttribute('title')) host.setAttribute('title', text)
}

/** 失焦后继续摘掉原生 title，避免鼠标移回时又冒出浏览器气泡。 */
function stripNativeTitle(event: FocusEvent) {
  const host = (event.target as HTMLElement | null)?.closest?.('[data-tip]') as HTMLElement | null
  if (!host) return
  const text = host.getAttribute('data-tip')
  if (text && host.hasAttribute('title')) host.removeAttribute('title')
}

function toggleChartGroupMenu(key: string) {
  const wasOpen = rteBindings.echartsGroupMenuKey === key
  rteBindings.echartsGroupMenuKey = wasOpen ? null : key
  if (!wasOpen && rteBindings.echartsOpenCategory !== undefined) {
    rteBindings.echartsOpenCategory = null
  }
}
</script>

<template>
    <div data-rte-own
      class="rte-toolbar"
      :class="{ 'is-one-row': rte.expanded && !rte.toolbarRowsOpen }"
      role="toolbar"
      aria-label="编辑工具栏"
      @mouseover="onToolbarMouseover"
      @mouseout="onToolbarMouseout"
    >
      <div data-rte-own class="rte-sr-only" role="status" aria-live="polite" aria-atomic="true">
        {{ rte.rteAriaStatus }}
      </div>
      <div data-rte-own v-if="rte.expanded" class="rte-ribbon-bar">
        <div data-rte-own class="rte-ribbon-tabs" role="tablist" aria-label="功能区，左右方向键切换栏目" @keydown="onRibbonTabsKeydown">
          <button data-rte-own
            v-for="tab in rte.ribbonTabs"
            :key="'ribbon-' + tab.id"
            type="button"
            role="tab"
            class="rte-ribbon-tab"
            :data-ribbon-tab="tab.id"
            :data-ribbon-label="tab.label"
            :class="{ active: rte.ribbonTab === tab.id, 'is-search-miss': !!rte.toolbarQuery && !ribbonHitCount(tab.id), 'is-search-best': !!rte.toolbarQuery && rte.visibleToolbarGroups[0]?.id === tab.id }"
            :aria-selected="rte.ribbonTab === tab.id"
            :tabindex="ribbonTabTabIndex(rte.ribbonTab === tab.id)"
            @mouseenter="showRibbonHint(tab, $event)"
            @mouseleave="hideRibbonHint"
            :aria-label="ribbonSearchLabel(tab.label, ribbonHitCount(tab.id))"
            :aria-keyshortcuts="ribbonTabForDigit(ribbonTabs.map((item) => item.id), ribbonTabs.findIndex((item) => item.id === tab.id) + 1) ? 'Alt+' + (ribbonTabs.findIndex((item) => item.id === tab.id) + 1) : undefined"
            :aria-controls="'rte-group-' + tab.id"
            @click="onRibbonTab(tab.id, $event)"
          >
            {{ ribbonTabShort(tab.id, tab.label) }}
            <span v-if="ribbonHitCount(tab.id)" data-rte-own class="rte-ribbon-hit">{{ ribbonHitCount(tab.id) }}</span>
          </button>
        </div>
        <label v-if="rte.viewMode === 'edit' && !rte.focusMode" data-rte-own class="rte-toolbar-search">
          <input
            data-rte-own
            v-model="rte.toolbarQuery"
            type="search"
            autocomplete="off"
            spellcheck="false"
            placeholder="找按钮，如拼音、饼图"
            aria-label="在工具栏里找按钮"
            :title="SEARCH_INPUT_HINT"
            maxlength="32"
            :aria-describedby="rte.toolbarQuery ? 'rte-toolbar-search-status' : undefined"
            @focus="($event.target as HTMLInputElement).select()"
            @input="onToolbarQueryInput"
            @keydown="onToolbarSearchKeydown"
          />
          <button data-rte-own v-if="rte.toolbarQuery" type="button" class="rte-toolbar-search-clear" :title="toolbarActionTitle('search-clear')" :aria-label="toolbarActionTitle('search-clear')" @click="clearToolbarQuery(true)">×</button>
        </label>
        <span v-if="rte.focusMode && rte.viewMode === 'edit'" data-rte-own class="rte-toolbar-mode-note">{{ FOCUS_MODE_NOTE }}</span>
        <span v-if="rte.viewMode !== 'edit'" data-rte-own class="rte-toolbar-mode-note">
          {{ rte.viewMode === 'preview' ? '预览中，编辑工具已收起' : '源码中，编辑工具已收起' }}
        </span>
        <div data-rte-own class="rte-mode-bar">
          <button data-rte-own
            v-for="opt in viewModeOptions"
            :key="'vm-' + opt.id"
            type="button"
            role="tab"
            class="rte-tool rte-view-mode-tool"
            :class="{ active: rte.viewMode === opt.id }"
            :title="opt.title"
            :aria-selected="rte.viewMode === opt.id"
            @click="rte.setViewMode(opt.id)"
          >
            <span data-rte-own class="rte-tool-icon rte-view-mode-glyph" aria-hidden="true">{{
              opt.icon
            }}</span>
            <span data-rte-own class="rte-tool-label">{{ opt.label }}</span>
          </button>
          <button data-rte-own
            v-if="rte.viewMode === 'source' && rte.sourceDirty"
            type="button"
            class="rte-tool rte-view-mode-tool rte-view-mode-apply"
            :title="toolbarActionTitle('source-apply')"
            @click="rte.applySourceNow"
          >
            <span data-rte-own class="rte-tool-icon rte-view-mode-glyph" aria-hidden="true">↑</span>
            <span data-rte-own class="rte-tool-label">应用</span>
          </button>
          <button data-rte-own
            type="button"
            class="rte-tool rte-view-mode-tool rte-toolbar-fold"
            :aria-expanded="rte.toolbarRowsOpen"
            :title="rte.toolbarRowsOpen ? toolbarActionTitle('rows-collapse') : toolbarActionTitle('rows-expand')"
            @click="rte.toggleToolbarRows()"
          >
            <span data-rte-own class="rte-tool-icon rte-view-mode-glyph" aria-hidden="true">{{
              rte.toolbarRowsOpen ? '▴' : '▾'
            }}</span>
            <span data-rte-own class="rte-tool-label">{{ rte.toolbarRowsOpen ? '收起' : '展开' }}</span>
          </button>
        </div>
      </div>
      <label v-if="!rte.expanded && rte.viewMode === 'edit' && !rte.focusMode" data-rte-own class="rte-toolbar-search">
        <input
          data-rte-own
          v-model="rte.toolbarQuery"
          type="search"
          autocomplete="off"
          spellcheck="false"
          placeholder="找按钮，如拼音、饼图"
          aria-label="在工具栏里找按钮"
          :title="SEARCH_INPUT_HINT"
          maxlength="32"
          :aria-describedby="rte.toolbarQuery ? 'rte-toolbar-search-status' : undefined"
          @focus="($event.target as HTMLInputElement).select()"
          @input="onToolbarQueryInput"
          @keydown="onToolbarSearchKeydown"
        />
        <button data-rte-own v-if="rte.toolbarQuery" type="button" class="rte-toolbar-search-clear" :title="toolbarActionTitle('search-clear')" :aria-label="toolbarActionTitle('search-clear')" @click="clearToolbarQuery(true)">×</button>
      </label>
      <span data-rte-own class="rte-sr-only" role="status">{{ toolbarSearchMessage() }}</span>
      <p v-if="toolbarSearchMessage() && !toolbarSearchCount()" id="rte-toolbar-search-status" data-rte-own class="rte-toolbar-search-jump is-empty">{{ toolbarSearchMessage() }}</p>
      <button v-else-if="toolbarSearchMessage()" id="rte-toolbar-search-status" data-rte-own type="button" class="rte-toolbar-search-jump" :title="SEARCH_INPUT_HINT" @click="focusFirstMatchedTool">{{ toolbarSearchMessage() }}</button>
      <div data-rte-own
        class="rte-toolbar-tools"
        :class="{
          'is-drop-end':
            rte.toolbarDropIndex != null &&
            rte.visibleToolbarGroups.length > 0 &&
            rte.toolbarDropIndex === rte.toolbarOrder.indexOf(rte.visibleToolbarGroups[rte.visibleToolbarGroups.length - 1].id) + 1,
        }"
        @dragover.prevent="rte.onToolbarGroupDragOver"
        @drop.prevent="rte.onToolbarGroupDrop"
        @keydown="onMatchedToolKeydown"
      >
      <div data-rte-own
        v-for="(group, groupIndex) in rte.visibleToolbarGroups"
        :key="group.id"
        class="rte-tool-group"
        :data-search-best="rte.toolbarQuery && groupIndex === 0 ? '1' : undefined"
        :title="rte.toolbarQuery ? toolbarActionTitle('group-search-lock') : toolbarActionTitle('group-context')"
        :class="{
          'is-drop-target': rte.toolbarDropIndex === rte.toolbarOrder.indexOf(group.id),
          'is-dragging': rte.toolbarDragSource === group.id,
          'is-search-group': !!rte.toolbarQuery,
        }"
        :id="'rte-group-' + group.id"
        :data-group-id="group.id"
        @contextmenu.prevent="onGroupContextMenu(group.id, $event)"
      >
        <span data-rte-own class="rte-group-head">
          <button data-rte-own
            v-if="rte.viewMode === 'edit' && !rte.toolbarQuery"
            type="button"
            class="rte-group-handle"
            draggable="false"
            :aria-label="'拖动' + group.label + '分组'"
            :title="groupHandleTitle(group.label, group.tools.length)"
            @pointerdown="onGroupPointerDown(group.id, $event)"
            @pointermove="rte.onToolbarHandlePointerMove"
            @pointerup="rte.onToolbarHandlePointerUp"
            @pointercancel="rte.onToolbarHandlePointerUp"
            @keydown="rte.onToolbarGroupKeydown(group.id, $event)"
          >
            ⠿
          </button>
          <span data-rte-own
            class="rte-group-label"
            @pointerdown="onGroupPointerDown(group.id, $event)"
            @pointermove="rte.onToolbarHandlePointerMove"
            @pointerup="rte.onToolbarHandlePointerUp"
            @pointercancel="rte.onToolbarHandlePointerUp"
            :title="rte.toolbarQuery ? toolbarActionTitle('group-search-lock') : toolbarActionTitle('group-dbl-reset')"
            @dblclick.stop="onGroupRestore(group.id)"
          >{{ searchGroupCaption(group.label, group.tools.length, !!rte.toolbarQuery) }}</span>
          <p v-if="group.hiddenAll" data-rte-own class="rte-group-empty">{{ EMPTY_GROUP_NOTE }}</p>
          <button data-rte-own
            v-if="rte.viewMode === 'edit' && !rte.toolbarQuery"
            type="button"
            class="rte-group-settings"
            :aria-label="group.label + '的个性化设置'"
            :title="group.label + '的按钮：显示、隐藏、排序。当前 ' + group.tools.length + ' 个。双击组名恢复默认'"
            @click.stop="rte.onToolbarGroupContextMenu(group.id, $event)"
          >
            ⚙
          </button>
        </span>
      <template v-for="t in group.tools" :key="t.key">
        <div data-rte-own
          v-if="t.kind === 'heading'"
          class="rte-tool-wrap"
          @mouseenter="rte.onToolMenuEnter('heading')"
          @mouseleave="rte.onToolMenuLeave($event, 'heading', () => (rte.headingOpen = false))"
        >
          <button data-rte-own
            type="button"
            class="rte-tool is-labeled"
            :ref="(el) => rte.setFloatAnchor('heading', el)"
            data-rte-anchor="heading"
            :class="{ active: rte.headingOpen || rte.currentParaStyleLabel !== '正文' }"
            :title="toolbarActionTitle('para-current') + rte.currentParaStyleLabel"
            aria-label="段落样式"
            :aria-expanded="rte.headingOpen"
            aria-haspopup="menu"
            @click.stop="rte.openHeadingMenu()"
          >
            <span data-rte-own class="rte-tool-icon">
              <component data-rte-own :is="rte.toolIcon('heading')" class="rte-ep-icon" />
            </span>
            <span data-rte-own class="rte-tool-label"
              >{{ rte.currentParaStyleLabel }}<span data-rte-own class="rte-caret" aria-hidden="true"></span
            ></span>
          </button>
          <Teleport to="body">
            <div data-rte-own
              v-if="rte.headingOpen"
              class="rte-menu rte-para-menu"
              v-rte-float="'heading'"
              role="menu"
              aria-label="段落样式"
              @mousedown.prevent
              @keydown="rte.onHeadingMenuKeydown"
              @mouseenter="rte.onToolMenuEnter('heading')"
              @mouseleave="rte.onToolMenuLeave($event, 'heading', () => (rte.headingOpen = false))"
            >
              <template v-for="it in rte.BLOCK_MENU" :key="it.id">
                <div data-rte-own v-if="it.splitBefore" class="rte-menu-sep" aria-hidden="true"></div>
                <div data-rte-own
                  class="rte-para-row"
                  :class="{ 'is-sub-left': rte.blockSubmenuFlip }"
                  @mouseenter="rte.onBlockMenuEnter(it.id)"
                >
                  <button data-rte-own
                    type="button"
                    role="menuitemradio"
                    :data-para-style="it.id"
                    :aria-checked="rte.isBlockMenuActive(it.id)"
                    :aria-haspopup="it.children ? 'menu' : undefined"
                    :aria-expanded="it.children ? rte.blockSubmenuId === it.id : undefined"
                    :class="{
                      active: rte.isBlockMenuActive(it.id),
                      'has-sub': !!it.children,
                    }"
                    :title="blockMenuTitle(it.id) || undefined"
                    @click="rte.applyBlockMenu(it.id)"
                  >
                    <span data-rte-own class="rte-para-mark">{{ it.mark }}</span>
                    <span data-rte-own class="rte-para-preview">{{ it.label }}</span>
                    <span data-rte-own v-if="it.children" class="rte-more-caret" aria-hidden="true">›</span>
                  </button>
                  <div data-rte-own
                    v-if="it.children && rte.blockSubmenuId === it.id"
                    class="rte-para-submenu"
                    role="menu"
                    @mousedown.prevent
                  >
                    <button data-rte-own
                      v-for="child in it.children"
                      :key="child.id"
                      type="button"
                      role="menuitemradio"
                      :data-para-style="child.id"
                      :aria-checked="rte.isBlockMenuActive(child.id)"
                      :class="{ active: rte.isBlockMenuActive(child.id) }"
                      :title="blockMenuTitle(child.id) || undefined"
                      @mouseenter="rte.onBlockMenuEnter(child.id)"
                      @click="rte.applyBlockMenu(child.id)"
                    >
                      <span data-rte-own class="rte-para-mark">{{ child.mark }}</span>
                      <span data-rte-own class="rte-para-preview">{{ child.label }}</span>
                    </button>
                  </div>
                </div>
              </template>
            </div>
          </Teleport>
        </div>
        <div data-rte-own
          v-else-if="t.kind === 'list'"
          class="rte-tool-wrap"
          @mouseenter="rte.onToolMenuEnter('list')"
          @mouseleave="rte.onToolMenuLeave($event, 'list', () => (rte.listOpen = false))"
        >
          <button data-rte-own
            type="button"
            class="rte-tool"
            :ref="(el) => rte.setFloatAnchor('list', el)" data-rte-anchor="list"
            :class="{
              active:
                rte.isActive('bulletList') ||
                rte.isActive('orderedList') ||
                rte.isActive('taskList'),
            }"
            :title="rte.isActive('taskList') ? '任务列表' : rte.isActive('orderedList') ? '有序列表' : rte.isActive('bulletList') ? '无序列表' : toolbarActionTitle('list-menu')"
            :aria-label="rte.isActive('taskList') ? '任务列表' : rte.isActive('orderedList') ? '有序列表' : rte.isActive('bulletList') ? '无序列表' : '列表'"
            aria-haspopup="menu"
            :aria-expanded="rte.listOpen"
            :aria-pressed="rte.isActive('bulletList') || rte.isActive('orderedList') || rte.isActive('taskList')"
            @click.stop="rte.markToolbarMenuOpening(); rte.closeColorMenus(); rte.closeHighlightMenus(); rte.closeFontMenus(); rte.headingOpen = false; rte.formOpen = false; rte.templateOpen = false; rte.alignOpen = false; rte.listOpen = !rte.listOpen"
          >
            <span data-rte-own class="rte-tool-icon">
              <component data-rte-own
                :is="rte.isActive('taskList') ? rte.toolIcon('listTask') : rte.isActive('orderedList') ? rte.toolIcon('listOrdered') : rte.toolIcon('list')"
                class="rte-ep-icon"
              />
            </span>
            <span data-rte-own class="rte-tool-label"
              >{{ listToolLabel(rte.isActive('taskList') ? 'task' : rte.isActive('orderedList') ? 'ordered' : rte.isActive('bulletList') ? 'bullet' : '') }}<span data-rte-own class="rte-caret" aria-hidden="true"></span
            ></span>
          </button>
          <Teleport to="body">
            <div data-rte-own
              v-if="rte.listOpen"
              class="rte-menu"
              v-rte-float="'list'"
              @mousedown.prevent
              @mouseenter="rte.onToolMenuEnter('list')"
              @mouseleave="rte.onToolMenuLeave($event, 'list', () => (rte.listOpen = false))"
            >
              <button data-rte-own type="button" :class="{ active: rte.isActive('bulletList') }" :aria-pressed="rte.isActive('bulletList')" :title="toolbarMenuItemTitle('无序列表')" @click="rte.toggleBulletList(); rte.listOpen = false"><RteMenuGlyph label="无序列表" />无序列表</button>
              <button data-rte-own type="button" :class="{ active: rte.isActive('orderedList') }" :aria-pressed="rte.isActive('orderedList')" :title="toolbarMenuItemTitle('有序列表')" @click="rte.toggleOrderedList(); rte.listOpen = false"><RteMenuGlyph label="有序列表" />有序列表</button>
              <button data-rte-own type="button" :class="{ active: rte.isActive('taskList') }" :aria-pressed="rte.isActive('taskList')" :title="toolbarMenuItemTitle('任务列表')" @click="rte.toggleTaskList(); rte.listOpen = false"><RteMenuGlyph label="任务列表" />任务列表</button>
              <div data-rte-own class="rte-menu-sep" aria-hidden="true" />
              <button data-rte-own type="button" :title="toolbarActionTitle('list-continue')" @click="rte.continueOrderedNumbering()"><RteMenuGlyph label="续号" />续号</button>
              <button data-rte-own type="button" :title="toolbarActionTitle('list-restart')" @click="rte.restartOrderedNumbering()"><RteMenuGlyph label="新列表" />新列表</button>
              <button data-rte-own type="button" :title="toolbarActionTitle('list-start')" @click="rte.applyListStart()"><RteMenuGlyph label="修改编号值…" />修改编号值…</button>
              <button data-rte-own type="button" :title="toolbarActionTitle('list-renumber')" @click="rte.renumberListFromHere()"><RteMenuGlyph label="从此处重编号" />从此处重编号</button>
              <div data-rte-own class="rte-menu-sep" aria-hidden="true" />
              <button data-rte-own type="button" :class="{ active: rte.currentOrderedListStyle() === 'decimal' }" :aria-pressed="rte.currentOrderedListStyle() === 'decimal'" :title="toolbarMenuItemTitle('数字 1. 2. 3.')" @click="rte.applyListStyle('decimal')"><RteMenuGlyph label="数字 1. 2. 3." />数字 1. 2. 3.</button>
              <button data-rte-own type="button" :class="{ active: rte.currentOrderedListStyle() === 'lower-alpha' }" :aria-pressed="rte.currentOrderedListStyle() === 'lower-alpha'" :title="toolbarMenuItemTitle('字母 a. b. c.')" @click="rte.applyListStyle('lower-alpha')"><RteMenuGlyph label="字母 a. b. c." />字母 a. b. c.</button>
              <button data-rte-own type="button" :class="{ active: rte.currentOrderedListStyle() === 'lower-roman' }" :aria-pressed="rte.currentOrderedListStyle() === 'lower-roman'" :title="toolbarMenuItemTitle('罗马 i. ii. iii.')" @click="rte.applyListStyle('lower-roman')"><RteMenuGlyph label="罗马 i. ii. iii." />罗马 i. ii. iii.</button>
              <div data-rte-own class="rte-menu-sep" aria-hidden="true" />
              <div data-rte-own v-if="rte.listDepthLabel" class="rte-menu-hint">{{ rte.listDepthLabel }}</div>
              <div data-rte-own class="rte-menu-hint">Tab / Shift+Tab 调整层级</div>
              <button data-rte-own type="button" :title="toolbarMenuItemTitle('增加缩进')" @click="rte.indentBlock(); rte.listOpen = false"><RteMenuGlyph label="增加缩进" />增加缩进</button>
              <button data-rte-own type="button" :title="toolbarMenuItemTitle('只缩进文字')" @click="rte.padListItem(1)"><RteMenuGlyph label="只缩进文字" />只缩进文字</button>
              <button data-rte-own type="button" :title="toolbarMenuItemTitle('只减少缩进')" @click="rte.padListItem(-1)"><RteMenuGlyph label="只减少缩进" />只减少缩进</button>
              <button data-rte-own type="button" :class="{ active: rte.taskOpenOnly }" :aria-pressed="rte.taskOpenOnly" @click="rte.toggleTaskOpenOnly()"><RteMenuGlyph :label="rte.taskOpenOnly ? '显示全部任务' : '只看未完成'" />{{ rte.taskOpenOnly ? '显示全部任务' : '只看未完成' }}</button>
              <button data-rte-own type="button" :title="toolbarMenuItemTitle('减少缩进')" @click="rte.outdentBlock(); rte.listOpen = false"><RteMenuGlyph label="减少缩进" />减少缩进</button>
            </div>
          </Teleport>
        </div>
        <div data-rte-own
          v-else-if="t.kind === 'form'"
          class="rte-tool-wrap"
          @mouseenter="rte.onToolMenuEnter('form')"
          @mouseleave="rte.onToolMenuLeave($event, 'form', () => (rte.formOpen = false))"
        >
          <button data-rte-own
            type="button"
            class="rte-tool"
            :ref="(el) => rte.setFloatAnchor('form', el)" data-rte-anchor="form"
            :class="{
              active:
                rte.formOpen ||
                rte.isActive('formTextInput') ||
                rte.isActive('formRadioGroup') ||
                rte.isActive('formCheckboxGroup') ||
                rte.isActive('formSelect') ||
                rte.isActive('formTextarea') ||
                rte.isActive('formNumberInput') ||
                rte.isActive('formDateInput') ||
                rte.isActive('formSwitch'),
            }"
            :title="t.title || toolbarActionTitle('form-menu')"
            aria-label="插入表单控件"
            aria-haspopup="menu"
            :aria-expanded="rte.formOpen"
            @click.stop="rte.markToolbarMenuOpening(); rte.closeColorMenus(); rte.closeHighlightMenus(); rte.headingOpen = false; rte.listOpen = false; rte.templateOpen = false; rte.alignOpen = false; rte.formOpen = !rte.formOpen"
          >
            <span data-rte-own class="rte-tool-icon">
              <component data-rte-own :is="rte.toolIcon('form')" class="rte-ep-icon" />
            </span>
            <span data-rte-own class="rte-tool-label"
              >表单<span data-rte-own class="rte-caret" aria-hidden="true"></span
            ></span>
          </button>
          <Teleport to="body">
            <div data-rte-own
              v-if="rte.formOpen"
              class="rte-menu"
              v-rte-float="'form'"
              @mousedown.prevent
              @mouseenter="rte.onToolMenuEnter('form')"
              @mouseleave="rte.onToolMenuLeave($event, 'form', () => (rte.formOpen = false))"
            >
              <button data-rte-own type="button" :title="toolbarActionTitle('form-radio')" @click.stop="rte.insertFormRadio()"><RteMenuGlyph label="单选组" />单选组</button>
              <button data-rte-own type="button" :title="toolbarActionTitle('form-check')" @click.stop="rte.insertFormCheckbox()"><RteMenuGlyph label="多选组" />多选组</button>
              <button data-rte-own type="button" :title="toolbarActionTitle('form-text')" @click.stop="rte.insertFormText()"><RteMenuGlyph label="文本输入" />文本输入</button>
              <button data-rte-own type="button" :title="toolbarActionTitle('form-textarea')" @click.stop="rte.insertFormTextarea()"><RteMenuGlyph label="多行文本" />多行文本</button>
              <button data-rte-own type="button" :title="toolbarActionTitle('form-number')" @click.stop="rte.insertFormNumber()"><RteMenuGlyph label="数字输入" />数字输入</button>
              <button data-rte-own type="button" :title="toolbarActionTitle('form-select')" @click.stop="rte.insertFormSelect()"><RteMenuGlyph label="下拉选择" />下拉选择</button>
              <button data-rte-own type="button" :title="toolbarActionTitle('form-date')" @click.stop="rte.insertFormDate()"><RteMenuGlyph label="日期" />日期</button>
              <button data-rte-own type="button" :title="toolbarActionTitle('form-datetime')" @click.stop="rte.insertFormDateTime()"><RteMenuGlyph label="日期时间" />日期时间</button>
              <button data-rte-own type="button" :title="toolbarActionTitle('form-switch')" @click.stop="rte.insertFormSwitch()"><RteMenuGlyph label="开关" />开关</button>
              <div data-rte-own class="rte-menu-sep" aria-hidden="true" />
              <button data-rte-own type="button" :title="toolbarActionTitle('form-duplicate')" @click.stop="rte.duplicateSelectedForm()"><RteMenuGlyph label="复制当前字段" />复制当前字段</button>
              <button data-rte-own type="button" :title="toolbarActionTitle('form-check-fill')" @click.stop="rte.checkFormFields()"><RteMenuGlyph label="检查填写" />检查填写</button>
              <div data-rte-own class="rte-menu-sep" aria-hidden="true" />
              <button data-rte-own type="button" :title="toolbarActionTitle('table-size-dialog')" @click.stop="rte.formOpen = false; rte.openTableDialog()"><RteMenuGlyph label="表格" />表格</button>
            </div>
          </Teleport>
        </div>
        <div data-rte-own
          v-else-if="t.kind === 'template'"
          class="rte-tool-wrap"
          @mouseenter="rte.onToolMenuEnter('template')"
          @mouseleave="rte.onToolMenuLeave($event, 'template', () => (rte.templateOpen = false))"
        >
          <button data-rte-own
            type="button"
            class="rte-tool"
            :ref="(el) => rte.setFloatAnchor('template', el)" data-rte-anchor="template"
            :class="{ active: rte.templateOpen }"
            :title="t.title || toolbarActionTitle('template-menu')"
            aria-label="插入模板"
            aria-haspopup="menu"
            :aria-expanded="rte.templateOpen"
            @click.stop="rte.markToolbarMenuOpening(); rte.closeColorMenus(); rte.closeHighlightMenus(); rte.headingOpen = false; rte.listOpen = false; rte.formOpen = false; rte.alignOpen = false; rte.templateOpen = !rte.templateOpen"
          >
            <span data-rte-own class="rte-tool-icon">
              <component data-rte-own :is="rte.toolIcon('template')" class="rte-ep-icon" />
            </span>
            <span data-rte-own class="rte-tool-label"
              >模板<span data-rte-own class="rte-caret" aria-hidden="true"></span
            ></span>
          </button>
          <Teleport to="body">
            <div data-rte-own
              v-if="rte.templateOpen"
              class="rte-menu rte-template-menu"
              v-rte-float="'template'"
              @mousedown.prevent
              @mouseenter="rte.onToolMenuEnter('template')"
              @mouseleave="rte.onToolMenuLeave($event, 'template', () => (rte.templateOpen = false))"
            >
              <RteTemplatePicker @select="rte.insertDocTemplate($event)" />
            </div>
          </Teleport>
        </div>
        <div data-rte-own
          v-else-if="t.kind === 'highlight'"
          class="rte-tool-wrap"
          @mouseenter="rte.onToolMenuEnter('highlight')"
          @mouseleave="rte.onToolMenuLeave($event, 'highlight', () => (rte.highlightOpen = false))"
        >
          <button data-rte-own
            type="button"
            class="rte-tool"
            :ref="(el) => rte.setFloatAnchor('highlight', el)" data-rte-anchor="highlight"
            :class="{ active: rte.isActive('highlight') || rte.highlightOpen }"
            :title="t.title || toolbarActionTitle('highlight-menu')"
            aria-label="高亮颜色"
            :aria-expanded="rte.highlightOpen"
            aria-haspopup="dialog"
            @click.stop="rte.markToolbarMenuOpening(); rte.toggleHighlightMenu()"
          >
            <span data-rte-own class="rte-tool-icon">
              <component data-rte-own :is="rte.toolIcon('highlight')" class="rte-ep-icon" />
            </span>
            <span data-rte-own class="rte-tool-label">高亮</span>
          </button>
          <Teleport to="body">
            <div data-rte-own
              v-if="rte.highlightOpen"
              class="rte-menu rte-color-menu rte-highlight-menu"
              role="dialog"
              aria-label="高亮颜色"
              v-rte-float="'highlight'"
              @mousedown.prevent
              @mouseenter="rte.onToolMenuEnter('highlight')"
              @mouseleave="rte.onToolMenuLeave($event, 'highlight', () => (rte.highlightOpen = false))"
            >
              <RteColorBoard data-rte-own kind="highlight" />
            </div>
          </Teleport>
        </div>
        <div data-rte-own
          v-else-if="t.kind === 'color'"
          class="rte-tool-wrap"
          @mouseenter="rte.onToolMenuEnter('color')"
          @mouseleave="rte.onToolMenuLeave($event, 'color', rte.closeColorMenus)"
        >
          <button data-rte-own
            type="button"
            class="rte-tool"
            :ref="(el) => rte.setFloatAnchor('color', el)" data-rte-anchor="color"
            :class="{ active: rte.colorOpen }"
            :title="t.title || toolbarActionTitle('color-menu')"
            aria-label="文字颜色"
            :aria-expanded="rte.colorOpen"
            aria-haspopup="dialog"
            @click.stop="rte.markToolbarMenuOpening(); rte.toggleColorMenu()"
          >
            <span data-rte-own
              class="rte-tool-icon rte-color-icon"
              :style="{ textDecorationColor: rte.currentTextColor() || '#1d2129', '--rte-color-bar': rte.currentTextColor() || '#1d2129' }"
            >
              <component data-rte-own :is="rte.toolIcon('color')" class="rte-ep-icon" />
            </span>
            <span data-rte-own class="rte-tool-label">颜色</span>
          </button>
          <Teleport to="body">
            <div data-rte-own
              v-if="rte.colorOpen"
              class="rte-menu rte-color-menu"
              v-rte-float="'color'"
              @mousedown.prevent
              @mouseenter="rte.onToolMenuEnter('color')"
              @mouseleave="rte.onToolMenuLeave($event, 'color', rte.closeColorMenus)"
            >
            <RteColorBoard data-rte-own kind="text" />
            </div>
          </Teleport>
        </div>
        <div data-rte-own
          v-else-if="t.kind === 'fontSize'"
          class="rte-tool-wrap"
          @mouseenter="rte.onToolMenuEnter('fontSize')"
          @mouseleave="rte.onToolMenuLeave($event, 'fontSize', () => (rte.fontSizeOpen = false))"
        >
          <button data-rte-own
            type="button"
            class="rte-tool"
            :ref="(el) => rte.setFloatAnchor('fontSize', el)" data-rte-anchor="fontSize"
            :class="{ active: rte.fontSizeOpen || !!rte.currentFontSize() }"
            :title="'字号：' + rte.fontSizeButtonLabel"
            aria-label="字号"
            @click.stop="rte.markToolbarMenuOpening(); rte.closeColorMenus(); rte.closeHighlightMenus(); rte.fontFamilyOpen = false; rte.lineHeightOpen = false; rte.moreFontSizeOpen = false; rte.moreFontFamilyOpen = false; rte.moreLineHeightOpen = false; rte.headingOpen = false; rte.listOpen = false; rte.formOpen = false; rte.templateOpen = false; rte.alignOpen = false; rte.fontSizeOpen = !rte.fontSizeOpen"
          >
            <span data-rte-own class="rte-tool-icon">
              <component data-rte-own :is="rte.toolIcon('fontSize')" class="rte-ep-icon" />
            </span>
            <span data-rte-own class="rte-tool-label"
              >{{ rte.fontSizeButtonLabel }}<span data-rte-own class="rte-caret" aria-hidden="true"></span
            ></span>
          </button>
          <Teleport to="body">
            <div data-rte-own
              v-if="rte.fontSizeOpen"
              class="rte-menu rte-font-size-menu"
              v-rte-float="'fontSize'"
              @mousedown.prevent
              @mouseenter="rte.onToolMenuEnter('fontSize')"
              @mouseleave="rte.onToolMenuLeave($event, 'fontSize', () => (rte.fontSizeOpen = false))"
            >
              <input data-rte-own
                class="rte-font-size-entry"
                type="text"
                placeholder="小四 或 12"
                :title="toolbarActionTitle('font-size-input')"
                aria-label="输入字号，按 Enter 应用"
                @mousedown.stop
                @keydown.enter.prevent="rte.applyFontSize(($event.target as HTMLInputElement).value)"
              />
              <div v-if="rte.recentFontSizeOptions.length" data-rte-own class="rte-menu-section-label">最近字号</div>
              <button data-rte-own
                v-for="opt in rte.recentFontSizeOptions"
                :key="'fs-recent-' + opt.label"
                type="button"
                :class="{ active: (opt.value || '') === (rte.currentFontSize() || '') }"
                :aria-pressed="(opt.value || '') === (rte.currentFontSize() || '')"
                @click="rte.applyFontSize(opt.value)"
              ><RteMenuGlyph :label="opt.label" fallback="fontSize" />{{ opt.label }}</button>
              <div v-if="rte.recentFontSizeOptions.length" data-rte-own class="rte-menu-sep" aria-hidden="true" />
              <button data-rte-own
                v-for="opt in rte.FONT_SIZE_OPTIONS"
                :key="'fs-' + opt.label"
                type="button"
                :class="{ active: (opt.value || '') === (rte.currentFontSize() || '') }"
                :aria-pressed="(opt.value || '') === (rte.currentFontSize() || '')"
                @click="rte.applyFontSize(opt.value)"
              ><RteMenuGlyph :label="opt.label" fallback="fontSize" />{{ opt.label }}</button>
            </div>
          </Teleport>
        </div>
        <div data-rte-own
          v-else-if="t.kind === 'fontFamily'"
          class="rte-tool-wrap"
          @mouseenter="rte.onToolMenuEnter('fontFamily')"
          @mouseleave="rte.onToolMenuLeave($event, 'fontFamily', () => (rte.fontFamilyOpen = false))"
        >
          <button data-rte-own
            type="button"
            class="rte-tool"
            :ref="(el) => rte.setFloatAnchor('fontFamily', el)" data-rte-anchor="fontFamily"
            :class="{ active: rte.fontFamilyOpen || !!rte.currentFontFamily() }"
            :title="'字体：' + fontFamilyCaption(rte.currentFontFamily(), rte.FONT_FAMILY_OPTIONS)"
            @click.stop="rte.markToolbarMenuOpening(); rte.closeColorMenus(); rte.closeHighlightMenus(); rte.fontSizeOpen = false; rte.lineHeightOpen = false; rte.moreFontSizeOpen = false; rte.moreFontFamilyOpen = false; rte.moreLineHeightOpen = false; rte.headingOpen = false; rte.listOpen = false; rte.formOpen = false; rte.templateOpen = false; rte.alignOpen = false; rte.fontFamilyOpen = !rte.fontFamilyOpen"
          >
            <span data-rte-own class="rte-tool-icon">
              <component data-rte-own :is="rte.toolIcon('fontFamily')" class="rte-ep-icon" />
            </span>
            <span data-rte-own class="rte-tool-label"
              >{{ fontFamilyCaption(rte.currentFontFamily(), rte.FONT_FAMILY_OPTIONS) }}<span data-rte-own class="rte-caret" aria-hidden="true"></span
            ></span>
          </button>
          <Teleport to="body">
            <div data-rte-own
              v-if="rte.fontFamilyOpen"
              class="rte-menu rte-font-family-menu"
              v-rte-float="'fontFamily'"
              @mousedown.prevent
              @mouseenter="rte.onToolMenuEnter('fontFamily')"
              @mouseleave="rte.onToolMenuLeave($event, 'fontFamily', () => (rte.fontFamilyOpen = false))"
            >
              <button data-rte-own
                v-for="opt in rte.FONT_FAMILY_OPTIONS"
                :key="'ff-' + (opt.value || 'default')"
                type="button"
                :class="{ active: (opt.value || '') === (rte.currentFontFamily() || '') }"
                :aria-pressed="(opt.value || '') === (rte.currentFontFamily() || '')"
                :style="opt.value ? { fontFamily: opt.value } : undefined"
                @click="rte.applyFontFamily(opt.value)"
              ><RteMenuGlyph :label="opt.label" fallback="fontFamily" />{{ opt.label }}</button>
            </div>
          </Teleport>
        </div>
        <div data-rte-own
          v-else-if="t.kind === 'lineHeight'"
          class="rte-tool-wrap"
          @mouseenter="rte.onToolMenuEnter('lineHeight')"
          @mouseleave="rte.onToolMenuLeave($event, 'lineHeight', () => (rte.lineHeightOpen = false))"
        >
          <button data-rte-own
            type="button"
            class="rte-tool"
            :ref="(el) => rte.setFloatAnchor('lineHeight', el)" data-rte-anchor="lineHeight"
            :class="{ active: rte.lineHeightOpen || !!rte.currentLineHeight() }"
            :title="'行距：' + lineHeightCaption(rte.currentLineHeight(), rte.LINE_HEIGHT_OPTIONS)"
            @click.stop="rte.markToolbarMenuOpening(); rte.closeColorMenus(); rte.closeHighlightMenus(); rte.fontSizeOpen = false; rte.fontFamilyOpen = false; rte.moreFontSizeOpen = false; rte.moreFontFamilyOpen = false; rte.moreLineHeightOpen = false; rte.headingOpen = false; rte.listOpen = false; rte.formOpen = false; rte.templateOpen = false; rte.alignOpen = false; rte.lineHeightOpen = !rte.lineHeightOpen"
          >
            <span data-rte-own class="rte-tool-icon">
              <component data-rte-own :is="rte.toolIcon('lineHeight')" class="rte-ep-icon" />
            </span>
            <span data-rte-own class="rte-tool-label"
              >{{ lineHeightCaption(rte.currentLineHeight(), rte.LINE_HEIGHT_OPTIONS) }}<span data-rte-own class="rte-caret" aria-hidden="true"></span
            ></span>
          </button>
          <Teleport to="body">
            <div data-rte-own
              v-if="rte.lineHeightOpen"
              class="rte-menu"
              v-rte-float="'lineHeight'"
              @mousedown.prevent
              @mouseenter="rte.onToolMenuEnter('lineHeight')"
              @mouseleave="rte.onToolMenuLeave($event, 'lineHeight', () => (rte.lineHeightOpen = false))"
            >
              <button data-rte-own
                v-for="opt in rte.LINE_HEIGHT_OPTIONS"
                :key="'lh-' + (opt.value || 'default')"
                type="button"
                :class="{ active: (opt.value || '') === (rte.currentLineHeight() || '') }"
                :aria-pressed="(opt.value || '') === (rte.currentLineHeight() || '')"
                @click="rte.applyLineHeight(opt.value)"
              ><RteMenuGlyph :label="opt.label" fallback="lineHeight" />{{ opt.label }}</button>
            </div>
          </Teleport>
        </div>
        <div data-rte-own
          v-else-if="t.kind === 'linkButton'"
          class="rte-tool-wrap"
          @mouseenter="rte.onToolMenuEnter('linkButton')"
          @mouseleave="rte.onToolMenuLeave($event, 'linkButton', () => (rte.linkButtonOpen = false))"
        >
          <button data-rte-own
            type="button"
            class="rte-tool"
            :ref="(el) => rte.setFloatAnchor('linkButton', el)"
            data-rte-anchor="linkButton"
            :class="{ active: rte.linkButtonOpen || rte.isActive('linkButton') }"
            :title="t.title || toolbarActionTitle('link-button-menu')"
            aria-label="按钮"
            aria-haspopup="menu"
            :aria-expanded="rte.linkButtonOpen"
            @click.stop="rte.markToolbarMenuOpening(); rte.listOpen = false; rte.alignOpen = false; rte.linkButtonOpen = !rte.linkButtonOpen"
          >
            <span data-rte-own class="rte-tool-icon">
              <component data-rte-own :is="t.iconComp || rte.toolIcon('linkButton')" class="rte-ep-icon" />
            </span>
            <span data-rte-own class="rte-tool-label">按钮<span data-rte-own class="rte-caret" aria-hidden="true"></span></span>
          </button>
          <Teleport to="body">
            <div data-rte-own
              v-if="rte.linkButtonOpen"
              class="rte-menu"
              v-rte-float="'linkButton'"
              @mousedown.prevent
              @mouseenter="rte.onToolMenuEnter('linkButton')"
              @mouseleave="rte.onToolMenuLeave($event, 'linkButton', () => (rte.linkButtonOpen = false))"
            >
              <button data-rte-own
                v-for="tone in rte.LINK_BUTTON_TONES"
                :key="'lb-' + tone.id"
                type="button"
                :title="toolbarMenuItemTitle(tone.label + '按钮')"
                @click="rte.paintLinkButton(tone.id)"
              ><RteMenuGlyph :id="tone.id" :label="tone.label + '按钮'" />{{ tone.label }}按钮</button>
              <div data-rte-own v-if="rte.isActive('linkButton')" class="rte-menu-sep" aria-hidden="true" />
              <button data-rte-own v-if="rte.isActive('linkButton')" type="button" :title="toolbarMenuItemTitle('修改文字和链接')" @click="rte.editLinkButton()"><RteMenuGlyph label="修改文字和链接" />修改文字和链接</button>
            </div>
          </Teleport>
        </div>
        <div data-rte-own
          v-else-if="t.kind === 'align'"
          class="rte-tool-wrap"
          @mouseenter="rte.onToolMenuEnter('align')"
          @mouseleave="rte.onToolMenuLeave($event, 'align', () => (rte.alignOpen = false))"
        >
          <button data-rte-own
            type="button"
            class="rte-tool"
            :ref="(el) => rte.setFloatAnchor('align', el)" data-rte-anchor="align"
            :class="{
              active:
                rte.isActive({ textAlign: 'center' }) ||
                rte.isActive({ textAlign: 'right' }) ||
                rte.isActive({ textAlign: 'justify' }),
            }"
            :title="alignToolTitle(currentAlignName())"
            aria-label="对齐"
            aria-haspopup="menu"
            :aria-expanded="rte.alignOpen"
            @click.stop="rte.markToolbarMenuOpening(); rte.closeColorMenus(); rte.closeHighlightMenus(); rte.closeFontMenus(); rte.headingOpen = false; rte.listOpen = false; rte.formOpen = false; rte.templateOpen = false; rte.alignOpen = !rte.alignOpen"
          >
            <span data-rte-own class="rte-tool-icon">
              <component data-rte-own :is="rte.toolIcon('align')" class="rte-ep-icon" />
            </span>
            <span data-rte-own class="rte-tool-label">对齐<span data-rte-own class="rte-caret" aria-hidden="true"></span></span>
          </button>
          <Teleport to="body">
            <div data-rte-own
              v-if="rte.alignOpen"
              class="rte-menu"
              v-rte-float="'align'"
              @mousedown.prevent
              @mouseenter="rte.onToolMenuEnter('align')"
              @mouseleave="rte.onToolMenuLeave($event, 'align', () => (rte.alignOpen = false))"
            >
              <button data-rte-own type="button" :class="{ active: currentAlignName() === 'left' }" :aria-pressed="currentAlignName() === 'left'" @click="rte.setAlign('left'); rte.alignOpen = false"><RteMenuGlyph label="左对齐" />左对齐</button>
              <button data-rte-own type="button" :class="{ active: currentAlignName() === 'center' }" :aria-pressed="currentAlignName() === 'center'" @click="rte.setAlign('center'); rte.alignOpen = false"><RteMenuGlyph label="居中" />居中</button>
              <button data-rte-own type="button" :class="{ active: currentAlignName() === 'right' }" :aria-pressed="currentAlignName() === 'right'" @click="rte.setAlign('right'); rte.alignOpen = false"><RteMenuGlyph label="右对齐" />右对齐</button>
              <button data-rte-own type="button" :class="{ active: currentAlignName() === 'justify' }" :aria-pressed="currentAlignName() === 'justify'" @click="rte.setAlign('justify'); rte.alignOpen = false"><RteMenuGlyph label="两端对齐" />两端对齐</button>
              <div data-rte-own class="rte-menu-sep" aria-hidden="true" />
              <button data-rte-own type="button" :title="toolbarMenuItemTitle('增加缩进')" @click="rte.indentBlock(); rte.alignOpen = false"><RteMenuGlyph label="增加缩进" />增加缩进</button>
              <button data-rte-own type="button" :title="toolbarMenuItemTitle('减少缩进')" @click="rte.outdentBlock(); rte.alignOpen = false"><RteMenuGlyph label="减少缩进" />减少缩进</button>
              <button data-rte-own
                type="button"
                :class="{ active: rte.currentTextIndent() === '2em' }"
                :aria-pressed="rte.currentTextIndent() === '2em'"
                :title="toolbarMenuItemTitle('首行缩进 2 字')"
                @click="rte.setFirstLineIndent(true); rte.alignOpen = false"
              ><RteMenuGlyph label="首行缩进 2 字" />首行缩进 2 字</button>
              <button data-rte-own
                type="button"
                :disabled="!rte.currentTextIndent()"
                :title="toolbarMenuItemTitle('取消首行缩进')"
                @click="rte.setFirstLineIndent(false); rte.alignOpen = false"
              ><RteMenuGlyph label="取消首行缩进" />取消首行缩进</button>
            </div>
          </Teleport>
        </div>
        <div data-rte-own
          v-else-if="t.kind === 'divider'"
          class="rte-tool-divider"
          :class="{ 'is-tier': t.key === 'div-tier' }"
          aria-hidden="true"
        />
        <div data-rte-own
          v-else-if="t.kind === 'table'"
          class="rte-tool-wrap"
          @mouseenter="rte.onToolMenuEnter('table')"
          @mouseleave="rte.onToolMenuLeave($event, 'table', rte.closeTableMenu)"
        >
          <button data-rte-own
            type="button"
            class="rte-tool"
            :ref="(el) => rte.setFloatAnchor('table', el)" data-rte-anchor="table"
            :class="{ active: rte.tableMenuOpen || rte.tableQuickOpen || rte.tableDialogOpen || rte.isInTable() }"
            :title="rte.isInTable() ? toolbarActionTitle('table-inside') : toolbarActionTitle('table-insert')"
            aria-label="表格"
            aria-haspopup="menu"
            :aria-expanded="rte.isInTable() ? rte.tableMenuOpen : rte.tableQuickOpen"
            @click.stop="rte.markToolbarMenuOpening(); rte.onTableToolbarButtonClick()"
          >
            <span data-rte-own class="rte-tool-icon">
              <component data-rte-own
                :is="t.iconComp || rte.toolIcon('table')"
                class="rte-ep-icon"
              />
            </span>
            <span data-rte-own class="rte-tool-label"
              >{{ tableToolLabel(!!rte.isInTable()) }}<span data-rte-own
                v-if="rte.isInTable()"
                class="rte-caret"
                aria-hidden="true"
              ></span
            ></span>
          </button>
          <Teleport to="body">
            <div data-rte-own
              v-if="rte.tableQuickOpen && !rte.isInTable() && rte.viewMode === 'edit'"
              class="rte-menu rte-table-quick"
              :class="{ 'is-dark': rte.darkEditor }"
              v-rte-float="'table'"
              role="menu"
              aria-label="插入表格"
              tabindex="0"
              @mousedown.prevent
              @keydown="rte.onTableQuickKeydown"
              @mouseenter="rte.onToolMenuEnter('table')"
              @mouseleave="rte.onToolMenuLeave($event, 'table', rte.closeTableMenu)"
            >
              <div data-rte-own class="rte-table-quick-label">
                {{ rte.tableQuickHover.rows || 0 }} × {{ rte.tableQuickHover.cols || 0 }} 表格
              </div>
              <div data-rte-own
                class="rte-table-quick-grid"
                @mouseleave="rte.tableQuickHover = { rows: 0, cols: 0 }"
              >
                <button data-rte-own
                  v-for="cell in rte.tableQuickCells"
                  :key="'tq-' + cell.r + '-' + cell.c"
                  type="button"
                  class="rte-table-quick-cell"
                  :class="{ 'is-on': cell.r <= rte.tableQuickHover.rows && cell.c <= rte.tableQuickHover.cols }"
                  :aria-label="cell.r + ' 行 ' + cell.c + ' 列'"
                  @mouseenter="rte.tableQuickHover = { rows: cell.r, cols: cell.c }"
                  @click="rte.insertQuickTable(cell.r, cell.c)"
                />
              </div>
              <button data-rte-own type="button" class="rte-table-quick-more" :title="toolbarMenuItemTitle('自定义尺寸…')" @click="rte.tableQuickOpen = false; rte.openTableDialog()">
                自定义尺寸…
              </button>
            </div>
            <div data-rte-own
              v-if="rte.tableMenuOpen && rte.isInTable()"
              class="rte-menu rte-table-menu"
              v-rte-float="'table'"
              role="menu"
              @mousedown.prevent
              @mouseenter="rte.onToolMenuEnter('table')"
              @mouseleave="rte.onToolMenuLeave($event, 'table', rte.closeTableMenu)"
            >
              <div data-rte-own
                v-for="group in TABLE_MENU_GROUPS"
                :key="'tbl-group-' + group.id"
                class="rte-table-ctx-group"
              >
                <button data-rte-own
                  type="button"
                  role="menuitem"
                  :class="{ active: tableMenuGroup === group.id }"
                  :title="group.title"
                  :aria-expanded="tableMenuGroup === group.id"
                  @mouseenter="openTableMenuGroup(group.id, $event)"
                  @click.stop="openTableMenuGroup(group.id, $event)"
                >
                  <span data-rte-own class="rte-table-ctx-ico"><component :is="TABLE_MENU_ICONS[group.id]" /></span>
                  <span data-rte-own class="rte-table-ctx-label">{{ group.label }}</span>
                  <span data-rte-own class="rte-table-ctx-caret" aria-hidden="true">▸</span>
                </button>
                <div data-rte-own
                  v-if="tableMenuGroup === group.id"
                  class="rte-table-ctx-flyout"
                  :style="{ top: tableMenuFlyout.top + 'px', left: tableMenuFlyout.left + 'px' }"
                  @mousedown.stop
                >
                  <template v-for="op in tableMenuOps(group.keys)" :key="op.key">
                    <div data-rte-own v-if="op.insertCount" class="rte-table-insert-line">
                      <button data-rte-own type="button" role="menuitem" :title="op.title" @click="op.run()">
                        <span data-rte-own class="rte-table-ctx-ico"><component :is="TABLE_MENU_ICONS[op.key]" /></span>
                        <span data-rte-own>{{ op.label }}</span>
                      </button>
                      <label data-rte-own class="rte-table-insert-count">
                        <input data-rte-own
                          v-model.number="rte.tableInsertCounts[op.key]"
                          type="number"
                          min="1"
                          max="99"
                          step="1"
                          inputmode="numeric"
                          :aria-label="op.label + '数量'"
                          :title="toolbarActionTitle('table-insert-count')"
                          @mousedown.stop="rte.rememberTableInsertSelection()"
                          @click.stop
                          @keydown.stop
                          @blur="rte.normalizeTableInsertCount(op.key)"
                        />
                      </label>
                    </div>
                    <button data-rte-own
                      v-else
                      type="button"
                      role="menuitem"
                      :class="{ danger: op.danger, active: op.active?.() }"
                      :title="op.title || op.label"
                      :disabled="op.disabled?.()"
                      @click="op.run()"
                    >
                      <span data-rte-own class="rte-table-ctx-ico"><component :is="TABLE_MENU_ICONS[op.key]" /></span>
                      <span data-rte-own>{{ op.label }}</span>
                    </button>
                  </template>
                </div>
              </div>
              <div data-rte-own class="rte-menu-sep" aria-hidden="true" />
              <div data-rte-own class="rte-menu-hint-line">拖拽列边缘调整列宽。多选单元格后可合并。</div>
              <div data-rte-own class="rte-table-cell-style-title" style="padding: 4px 10px">单元格背景</div>
              <div data-rte-own class="rte-table-swatches" style="padding: 0 10px 8px">
                <button data-rte-own
                  v-for="p in rte.TABLE_CELL_BG_PRESETS"
                  :key="'menu-bg-' + p.value"
                  type="button"
                  class="rte-table-swatch"
                  :title="p.value ? '单元格底色：' + p.label : toolbarActionTitle('cell-fill-clear')"
                  :style="p.value ? { background: p.value } : undefined"
                  @click="rte.setTableCellBg(p.value); rte.closeTableMenu()"
                >{{ p.value ? '' : '无' }}</button>
              </div>
              <button data-rte-own
                type="button"
                role="menuitem"
                :title="toolbarActionTitle('table-another')"
                @click="rte.closeTableMenu(); rte.openTableDialog()"
              >
                <span data-rte-own class="rte-table-ctx-ico"><component :is="TABLE_MENU_ICONS['insert-table']" /></span>
                <span data-rte-own>插入表格</span>
              </button>
              <button data-rte-own type="button" role="menuitem" :title="toolbarActionTitle('table-zebra')" @click="rte.toggleTableZebra(); rte.closeTableMenu()">
                <span data-rte-own class="rte-table-ctx-ico"><component :is="TABLE_MENU_ICONS.zebra" /></span>
                <span data-rte-own>斑马纹</span>
              </button>
            </div>
          </Teleport>
        </div>
        <div data-rte-own
          v-else-if="t.kind === 'import'"
          class="rte-tool-wrap"
          @mouseenter="rte.onToolMenuEnter('import')"
          @mouseleave="rte.onToolMenuLeave($event, 'import', rte.closeImportMenu)"
        >
          <button data-rte-own
            type="button"
            class="rte-tool"
            :ref="(el) => rte.setFloatAnchor('import', el)" data-rte-anchor="import"
            :class="{ active: rte.importMenuOpen }"
            :title="t.title || toolbarActionTitle('import-menu')"
            aria-haspopup="menu"
            :aria-expanded="rte.importMenuOpen"
            @click.stop="rte.markToolbarMenuOpening(); rte.importMenuOpen = !rte.importMenuOpen"
          >
            <span data-rte-own class="rte-tool-icon">
              <component data-rte-own
                :is="t.iconComp || rte.toolIcon('import')"
                class="rte-ep-icon"
              />
            </span>
            <span data-rte-own class="rte-tool-label"
              >导入<span data-rte-own class="rte-caret" aria-hidden="true"></span
            ></span>
          </button>
          <Teleport to="body">
            <div data-rte-own
              v-if="rte.importMenuOpen"
              class="rte-import-menu"
              v-rte-float="'import'"
              @mousedown.prevent
              @mouseenter="rte.onToolMenuEnter('import')"
              @mouseleave="rte.onToolMenuLeave($event, 'import', rte.closeImportMenu)"
            >
              <button data-rte-own type="button" class="rte-import-item" :title="toolbarActionTitle('import-doc')" @click.stop="rte.pickImportDocument">
                <span data-rte-own class="rte-import-left">
                  <IconGlyph data-rte-own :char="IMPORT_MENU_ICONS.document" class="rte-menu-emoji" />
                  <span data-rte-own>导入文档</span>
                </span>
                <span data-rte-own class="rte-import-pill">MD/Doc</span>
              </button>
              <button data-rte-own type="button" class="rte-import-item" :title="toolbarActionTitle('import-link')" @click.stop="rte.openImportLinkDialog">
                <span data-rte-own class="rte-import-left">
                  <IconGlyph data-rte-own :char="IMPORT_MENU_ICONS.link" class="rte-menu-emoji" />
                  <span data-rte-own>导入链接</span>
                </span>
                <span data-rte-own class="rte-import-pill">公众号</span>
              </button>
              <button data-rte-own type="button" class="rte-import-item" title="Markdown 实时预览：左边改源码，右边即时渲染" @click.stop="rte.openMarkdownPreviewDialog">
                <span data-rte-own class="rte-import-left">
                  <IconGlyph data-rte-own :char="IMPORT_MENU_ICONS.markdownPreview" class="rte-menu-emoji" />
                  <span data-rte-own>Markdown 实时预览</span>
                </span>
                <span data-rte-own class="rte-import-pill">MD</span>
              </button>
            </div>
          </Teleport>
        </div>
        <div data-rte-own
          v-else-if="t.kind === 'export'"
          class="rte-tool-wrap"
          @mouseenter="rte.onToolMenuEnter('export')"
          @mouseleave="rte.onToolMenuLeave($event, 'export', rte.closeExportMenu)"
        >
          <button data-rte-own
            type="button"
            class="rte-tool"
            :ref="(el) => rte.setFloatAnchor('export', el)" data-rte-anchor="export"
            :class="{ active: rte.exportMenuOpen }"
            :title="t.title || toolbarActionTitle('export-menu')"
            aria-haspopup="menu"
            :aria-expanded="rte.exportMenuOpen"
            @click.stop="rte.markToolbarMenuOpening(); rte.exportMenuOpen = !rte.exportMenuOpen"
          >
            <span data-rte-own class="rte-tool-icon">
              <component data-rte-own
                :is="t.iconComp || rte.toolIcon('export')"
                class="rte-ep-icon"
              />
            </span>
            <span data-rte-own class="rte-tool-label"
              >导出<span data-rte-own class="rte-caret" aria-hidden="true"></span
            ></span>
          </button>
          <Teleport to="body">
            <div data-rte-own
              v-if="rte.exportMenuOpen"
              class="rte-import-menu"
              v-rte-float="'export'"
              @mousedown.prevent
              @mouseenter="rte.onToolMenuEnter('export')"
              @mouseleave="rte.onToolMenuLeave($event, 'export', rte.closeExportMenu)"
            >
              <div data-rte-own class="rte-import-stats">
                <span data-rte-own class="rte-import-stats__text">{{ exportStatsText }}</span>
                <span data-rte-own class="rte-import-stats__hint">导出前预估</span>
              </div>
              <button data-rte-own type="button" class="rte-import-item" :title="toolbarActionTitle('export-feishu')" @click.stop="rte.copyAsFeishuHtml">
                <span data-rte-own class="rte-import-left">
                  <IconGlyph data-rte-own :char="EXPORT_MENU_ICONS.copyFeishu" class="rte-menu-emoji" />
                  <span data-rte-own>复制为 HTML</span>
                </span>
                <span data-rte-own class="rte-import-pill">飞书</span>
              </button>
              <button data-rte-own type="button" class="rte-import-item" :title="toolbarActionTitle('export-html')" @click.stop="rte.exportAsHtml">
                <span data-rte-own class="rte-import-left">
                  <IconGlyph data-rte-own :char="EXPORT_MENU_ICONS.html" class="rte-menu-emoji" />
                  <span data-rte-own>导出 HTML</span>
                </span>
                <span data-rte-own class="rte-import-pill">.html</span>
              </button>
              <button data-rte-own type="button" class="rte-import-item" :title="toolbarActionTitle('export-text')" @click.stop="rte.exportAsPlainText">
                <span data-rte-own class="rte-import-left">
                  <IconGlyph data-rte-own :char="EXPORT_MENU_ICONS.text" class="rte-menu-emoji" />
                  <span data-rte-own>导出纯文本</span>
                </span>
                <span data-rte-own class="rte-import-pill">.txt</span>
              </button>
              <button data-rte-own type="button" class="rte-import-item" :title="toolbarActionTitle('export-md')" @click.stop="rte.exportAsMarkdown">
                <span data-rte-own class="rte-import-left">
                  <IconGlyph data-rte-own :char="EXPORT_MENU_ICONS.markdown" class="rte-menu-emoji" />
                  <span data-rte-own>导出 Markdown</span>
                </span>
                <span data-rte-own class="rte-import-pill">.md</span>
              </button>
              <button data-rte-own
                type="button"
                class="rte-import-item"
                :title="rte.exportBusy ? '正在导出，请稍候' : toolbarActionTitle('export-png')"
                :disabled="rte.exportBusy"
                @click.stop="rte.exportAsPng"
              >
                <span data-rte-own class="rte-import-left">
                  <IconGlyph data-rte-own :char="EXPORT_MENU_ICONS.image" class="rte-menu-emoji" />
                  <span data-rte-own>{{ rte.exportBusy ? '导出中…' : '导出图片' }}</span>
                </span>
                <span data-rte-own class="rte-import-pill">PNG</span>
              </button>
              <button data-rte-own
                type="button"
                class="rte-import-item"
                :title="rte.exportBusy ? '正在导出，请稍候' : toolbarActionTitle('export-pdf')"
                :disabled="rte.exportBusy"
                @click.stop="rte.exportAsPdf"
              >
                <span data-rte-own class="rte-import-left">
                  <IconGlyph data-rte-own :char="EXPORT_MENU_ICONS.pdf" class="rte-menu-emoji" />
                  <span data-rte-own>{{ rte.exportBusy ? '导出中…' : '导出 PDF' }}</span>
                </span>
                <span data-rte-own class="rte-import-pill">.pdf</span>
              </button>
              <button data-rte-own
                type="button"
                class="rte-import-item"
                :title="rte.exportBusy ? '正在导出，请稍候' : toolbarActionTitle('export-word')"
                :disabled="rte.exportBusy"
                @click.stop="rte.exportAsDocx"
              >
                <span data-rte-own class="rte-import-left">
                  <IconGlyph data-rte-own :char="EXPORT_MENU_ICONS.word" class="rte-menu-emoji" />
                  <span data-rte-own>{{ rte.exportBusy ? '导出中…' : '导出 Word' }}</span>
                </span>
                <span data-rte-own class="rte-import-pill">.docx</span>
              </button>
              <button data-rte-own
                type="button"
                class="rte-import-item"
                :title="rte.exportBusy ? '正在导出，请稍候' : '导出单文件 HTML：图片全部内联，双击即可打开'"
                :disabled="rte.exportBusy"
                @click.stop="rte.exportAsSingleFileHtml"
              >
                <span data-rte-own class="rte-import-left">
                  <IconGlyph data-rte-own :char="EXPORT_MENU_ICONS.singleFile" class="rte-menu-emoji" />
                  <span data-rte-own>{{ rte.exportBusy ? '导出中…' : '导出单文件 HTML' }}</span>
                </span>
                <span data-rte-own class="rte-import-pill">自包含</span>
              </button>
              <button data-rte-own
                type="button"
                class="rte-import-item"
                :title="rte.exportBusy ? '正在导出，请稍候' : '导出 EPUB：可在 Kindle / 微信读书等阅读器打开'"
                :disabled="rte.exportBusy"
                @click.stop="rte.exportAsEpub"
              >
                <span data-rte-own class="rte-import-left">
                  <IconGlyph data-rte-own :char="EXPORT_MENU_ICONS.epub" class="rte-menu-emoji" />
                  <span data-rte-own>{{ rte.exportBusy ? '导出中…' : '导出 EPUB' }}</span>
                </span>
                <span data-rte-own class="rte-import-pill">.epub</span>
              </button>

              <div data-rte-own class="rte-export-options">
                <div data-rte-own class="rte-export-options__title">导出设置</div>
                <label data-rte-own class="rte-export-option">
                  <input
                    data-rte-own
                    type="checkbox"
                    :checked="rte.exportCleanOptions?.keepComments"
                    @change="rte.setExportCleanOption?.('keepComments', ($event.target as HTMLInputElement).checked)"
                  />
                  <span data-rte-own>保留批注标记</span>
                </label>
                <label data-rte-own class="rte-export-option">
                  <input
                    data-rte-own
                    type="checkbox"
                    :checked="rte.exportCleanOptions?.keepRevisions"
                    @change="rte.setExportCleanOption?.('keepRevisions', ($event.target as HTMLInputElement).checked)"
                  />
                  <span data-rte-own>保留版本标记</span>
                </label>
                <label data-rte-own class="rte-export-option">
                  <input
                    data-rte-own
                    type="checkbox"
                    :checked="rte.exportCleanOptions?.keepPresence"
                    @change="rte.setExportCleanOption?.('keepPresence', ($event.target as HTMLInputElement).checked)"
                  />
                  <span data-rte-own>保留在场人</span>
                </label>
                <label data-rte-own class="rte-export-option">
                  <input
                    data-rte-own
                    type="checkbox"
                    :checked="rte.exportPdfOutline"
                    @change="rte.exportPdfOutline = ($event.target as HTMLInputElement).checked"
                  />
                  <span data-rte-own>PDF 生成书签大纲</span>
                </label>
                <label data-rte-own class="rte-export-option">
                  <input
                    data-rte-own
                    type="checkbox"
                    :checked="rte.exportPdfToc"
                    @change="rte.exportPdfToc = ($event.target as HTMLInputElement).checked"
                  />
                  <span data-rte-own>PDF 插入目录页</span>
                </label>
                <div data-rte-own class="rte-export-margin">
                  <span data-rte-own class="rte-export-margin__label">图片边距</span>
                  <div
                    data-rte-own
                    class="rte-export-margin__group"
                    role="radiogroup"
                    aria-label="导出图片边距"
                  >
                    <button
                      v-for="preset in EXPORT_IMAGE_MARGIN_PRESETS"
                      :key="preset.id"
                      data-rte-own
                      type="button"
                      role="radio"
                      class="rte-export-margin__item"
                      :class="{ 'is-active': rte.exportImageMargin === preset.id }"
                      :aria-checked="rte.exportImageMargin === preset.id"
                      :title="`图片边距：${preset.label}（${preset.px}px）`"
                      @click.stop="rte.setExportImageMargin?.(preset.id)"
                    >
                      {{ preset.label }}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </Teleport>
        </div>
        <button data-rte-own
          v-else-if="t.kind === 'attach'"
          type="button"
          class="rte-tool"
          :class="{ active: rte.attachDialogOpen }"
          :title="t.title || toolbarActionTitle('attach-menu')"
          :aria-label="t.title || toolbarActionTitle('attach-menu')"
          aria-haspopup="dialog"
          @click="t.run?.()"
        >
          <span data-rte-own class="rte-tool-icon">
            <component data-rte-own
              :is="t.iconComp || rte.toolIcon('attach')"
              class="rte-ep-icon"
            />
            <span data-rte-own class="rte-caret rte-caret-on-icon" aria-hidden="true"></span>
          </span>
          <span data-rte-own class="rte-tool-label">附件</span>
        </button>
        <div data-rte-own
          v-else-if="t.kind === 'code'"
          class="rte-tool-wrap rte-code-tool-wrap"
        >
          <button data-rte-own
            type="button"
            class="rte-tool"
            :class="{ active: t.active?.() }"
            :title="t.title || t.label"
            :aria-label="t.title || t.label"
            @click="t.run?.()"
          >
            <span data-rte-own class="rte-tool-icon">
              <component data-rte-own
                v-if="t.iconComp"
                :is="t.iconComp"
                class="rte-ep-icon"
              />
              <template v-else>{{ t.icon }}</template>
            </span>
            <span data-rte-own class="rte-tool-label">{{ t.label }}</span>
          </button>
          <div data-rte-own
            v-if="rte.isActive('codeBlock')"
            class="rte-code-lang-wrap"
            @mouseenter="rte.onToolMenuEnter('codeLang')"
            @mouseleave="rte.onToolMenuLeave($event, 'codeLang', () => (rte.codeLangOpen = false))"
          >
            <button data-rte-own
              type="button"
              class="rte-code-lang-btn"
              :ref="(el) => rte.setFloatAnchor('codeLang', el)"
              data-rte-anchor="codeLang"
              :class="{ active: rte.codeLangOpen }"
              :title="'代码语言：' + rte.codeLanguageLabel(rte.currentCodeLanguage())"
              :aria-label="'代码语言：' + rte.codeLanguageLabel(rte.currentCodeLanguage())"
              :aria-expanded="rte.codeLangOpen"
              aria-haspopup="listbox"
              @mousedown.prevent
              @click.stop="rte.markToolbarMenuOpening(); rte.codeLangOpen = !rte.codeLangOpen"
            >
              {{ rte.codeLanguageLabel(rte.currentCodeLanguage()) }}
              <span data-rte-own class="rte-caret" aria-hidden="true"></span>
            </button>
            <Teleport to="body">
              <div data-rte-own
                v-if="rte.codeLangOpen"
                class="rte-menu rte-code-lang-menu"
                role="listbox"
                aria-label="代码语言"
                v-rte-float="'codeLang'"
                @mousedown.prevent
                @mouseenter="rte.onToolMenuEnter('codeLang')"
                @mouseleave="rte.onToolMenuLeave($event, 'codeLang', () => (rte.codeLangOpen = false))"
              >
                <button data-rte-own
                  v-for="opt in rte.CODE_LANG_OPTIONS"
                  :key="'cl-' + opt.value"
                  type="button"
                  role="option"
                  :class="{ active: rte.currentCodeLanguage() === opt.value }"
                  :aria-selected="rte.currentCodeLanguage() === opt.value"
                  :title="codeLangTitle(opt.label) || undefined"
                  @click="rte.applyCodeLanguage(opt.value)"
                ><RteMenuGlyph :id="opt.value" :label="opt.label" fallback="code" />{{ opt.label }}</button>
              </div>
            </Teleport>
          </div>
          <button data-rte-own
            v-if="rte.isActive('codeBlock')"
            type="button"
            class="rte-code-flag-btn"
            :class="{ 'is-on': rte.codeBlockFlag('lineNumbers') }"
            :aria-pressed="rte.codeBlockFlag('lineNumbers')"
            :title="toolbarActionTitle('code-lines')"
            :aria-label="toolbarActionTitle('code-lines')"
            @mousedown.prevent
            @click="rte.toggleCodeBlockFlag('lineNumbers')"
          >
            行号
          </button>
          <button data-rte-own
            v-if="rte.isActive('codeBlock')"
            type="button"
            class="rte-code-flag-btn"
            :class="{ 'is-on': rte.codeBlockFlag('wordWrap') }"
            :aria-pressed="rte.codeBlockFlag('wordWrap')"
            :title="toolbarActionTitle('code-wrap')"
            :aria-label="toolbarActionTitle('code-wrap')"
            @mousedown.prevent
            @click="rte.toggleCodeBlockFlag('wordWrap')"
          >
            换行
          </button>
          <button data-rte-own
            v-if="rte.isActive('codeBlock')"
            type="button"
            class="rte-code-copy-btn"
            :title="toolbarActionTitle('code-copy')"
            :aria-label="toolbarActionTitle('code-copy')"
            @mousedown.prevent
            @click="rte.copyActiveCodeBlock"
          >
            复制
          </button>
        </div>
        <div data-rte-own
          v-else-if="t.kind === 'emoji'"
          class="rte-tool-wrap"
          @mouseenter="rte.onToolMenuEnter('emoji')"
          @mouseleave="rte.onToolMenuLeave($event, 'emoji', () => (rte.emojiOpen = false))"
        >
          <button data-rte-own
            type="button"
            class="rte-tool"
            :ref="(el) => rte.setFloatAnchor('emoji', el)"
            data-rte-anchor="emoji"
            :class="{ active: rte.emojiOpen }"
            aria-haspopup="dialog"
            :aria-expanded="rte.emojiOpen"
            :title="rte.emojiOpen ? undefined : t.title || toolbarActionTitle('emoji-menu')"
            @click.stop="rte.markToolbarMenuOpening(); rte.closeColorMenus(); rte.closeHighlightMenus(); rte.closeFontMenus(); rte.specialCharsOpen = false; rte.emojiOpen = !rte.emojiOpen"
          >
            <span data-rte-own class="rte-tool-icon">
              <component data-rte-own :is="rte.toolIcon('emoji')" class="rte-ep-icon" />
            </span>
            <span data-rte-own class="rte-tool-label">{{ t.label || '表情' }}<span data-rte-own class="rte-caret" aria-hidden="true"></span></span>
          </button>
          <Teleport to="body">
            <div data-rte-own
              v-if="rte.emojiOpen"
              class="rte-emoji-panel"
              v-rte-float="'emoji'"
              @mousedown.prevent
              @mouseenter="rte.onToolMenuEnter('emoji')"
              @mouseleave="rte.onToolMenuLeave($event, 'emoji', () => (rte.emojiOpen = false))"
            >
              <RteEmojiPicker
                :tab-id="rte.emojiTabId"
                @update:tab-id="rte.emojiTabId = $event"
                @select="rte.insertEmoji($event)"
              />
            </div>
          </Teleport>
        </div>
        <div data-rte-own
          v-else-if="t.kind === 'specialChars'"
          class="rte-tool-wrap"
          @mouseenter="rte.onToolMenuEnter('specialChars')"
          @mouseleave="rte.onToolMenuLeave($event, 'specialChars', () => (rte.specialCharsOpen = false))"
        >
          <button data-rte-own
            type="button"
            class="rte-tool"
            :ref="(el) => rte.setFloatAnchor('specialChars', el)"
            data-rte-anchor="specialChars"
            :class="{ active: rte.specialCharsOpen }"
            aria-haspopup="dialog"
            :aria-expanded="rte.specialCharsOpen"
            :title="rte.specialCharsOpen ? undefined : t.title || '符号'"
            @click.stop="rte.markToolbarMenuOpening(); rte.closeColorMenus(); rte.closeHighlightMenus(); rte.closeFontMenus(); rte.emojiOpen = false; rte.specialCharsOpen = !rte.specialCharsOpen"
          >
            <span data-rte-own class="rte-tool-icon">
              <component data-rte-own :is="rte.toolIcon('specialChars')" class="rte-ep-icon" />
            </span>
            <span data-rte-own class="rte-tool-label">{{ t.label || '符号' }}<span data-rte-own class="rte-caret" aria-hidden="true"></span></span>
          </button>
          <Teleport to="body">
            <div data-rte-own
              v-if="rte.specialCharsOpen"
              class="rte-specialchars-panel"
              v-rte-float="'specialChars'"
              @mousedown.prevent
              @mouseenter="rte.onToolMenuEnter('specialChars')"
              @mouseleave="rte.onToolMenuLeave($event, 'specialChars', () => (rte.specialCharsOpen = false))"
            >
              <RteSpecialCharsPicker
                :tab-id="rte.specialCharTabId"
                @update:tab-id="rte.specialCharTabId = $event"
                @select="rte.insertSpecialChar($event)"
              />
            </div>
          </Teleport>
        </div>
        <div data-rte-own
          v-else-if="t.kind === 'columns'"
          class="rte-tool-wrap"
          @mouseenter="rte.onToolMenuEnter('columns')"
          @mouseleave="rte.onToolMenuLeave($event, 'columns', () => (rte.columnsOpen = false))"
        >
          <button data-rte-own
            type="button"
            class="rte-tool"
            :ref="(el) => rte.setFloatAnchor('columns', el)"
            data-rte-anchor="columns"
            :class="{ active: rte.columnsOpen || rte.isActive('columns') }"
            :title="t.title || '把内容分成多栏'"
            @click.stop="rte.markToolbarMenuOpening(); rte.columnsOpen = !rte.columnsOpen"
          >
            <span data-rte-own class="rte-tool-icon">
              <component data-rte-own :is="rte.toolIcon('columns')" class="rte-ep-icon" />
            </span>
            <span data-rte-own class="rte-tool-label">分栏<span data-rte-own class="rte-caret" aria-hidden="true"></span></span>
          </button>
          <Teleport to="body">
            <div data-rte-own
              v-if="rte.columnsOpen"
              class="rte-menu rte-columns-menu"
              v-rte-float="'columns'"
              @mousedown.prevent
              @mouseenter="rte.onToolMenuEnter('columns')"
              @mouseleave="rte.onToolMenuLeave($event, 'columns', () => (rte.columnsOpen = false))"
            >
              <template v-for="(it, idx) in rte.COLUMN_MENU_ITEMS" :key="idx">
                <div data-rte-own v-if="it.type === 'label'" class="rte-menu-section-label">{{ it.text }}</div>
                <div data-rte-own v-else-if="it.type === 'sep'" class="rte-menu-sep" aria-hidden="true" />
                <button data-rte-own
                  v-else
                  type="button"
                  :title="toolbarMenuItemTitle(it.label) || undefined"
                  @click="rte.insertColumns(it.cols, it.ratios)"
                ><RteMenuGlyph :label="it.label" fallback="columns" />{{ it.label }}</button>
              </template>
            </div>
          </Teleport>
        </div>
        <div data-rte-own
          v-else-if="t.kind === 'spacing'"
          class="rte-tool-wrap"
          @mouseenter="rte.onToolMenuEnter('spacing')"
          @mouseleave="rte.onToolMenuLeave($event, 'spacing', () => (rte.spacingOpen = false))"
        >
          <button data-rte-own
            type="button"
            class="rte-tool"
            :ref="(el) => rte.setFloatAnchor('spacing', el)"
            data-rte-anchor="spacing"
            :class="{ active: rte.spacingOpen || !!(rte.currentLetterSpacing() || rte.currentMarginTop() || rte.currentMarginBottom()) }"
            :title="t.title || toolbarActionTitle('spacing-menu')"
            @click.stop="rte.markToolbarMenuOpening(); rte.spacingOpen = !rte.spacingOpen"
          >
            <span data-rte-own class="rte-tool-icon">
              <component data-rte-own :is="rte.toolIcon('spacing')" class="rte-ep-icon" />
            </span>
            <span data-rte-own class="rte-tool-label">段距<span data-rte-own class="rte-caret" aria-hidden="true"></span></span>
          </button>
          <Teleport to="body">
            <div data-rte-own
              v-if="rte.spacingOpen"
              class="rte-spacing-panel"
              v-rte-float="'spacing'"
              @mousedown.prevent
              @mouseenter="rte.onToolMenuEnter('spacing')"
              @mouseleave="rte.onToolMenuLeave($event, 'spacing', () => (rte.spacingOpen = false))"
            >
              <RteSpacingFields
                :margin-top="rte.currentMarginTop()"
                :margin-bottom="rte.currentMarginBottom()"
                :letter-spacing="rte.currentLetterSpacing()"
                :text-indent="rte.currentTextIndent()"
                :text-dir="rte.currentTextDir()"
                @margin-top="rte.applyMarginTop"
                @margin-bottom="rte.applyMarginBottom"
                @letter-spacing="rte.applyLetterSpacing"
                @text-indent="rte.applyTextIndent"
                @text-dir="rte.applyTextDir"
              />
            </div>
          </Teleport>
        </div>
        <div data-rte-own
          v-else-if="t.kind === 'paraStyle'"
          class="rte-tool-wrap"
          @mouseenter="rte.onToolMenuEnter('paraStyle')"
          @mouseleave="rte.onToolMenuLeave($event, 'paraStyle', () => (rte.paraStyleOpen = false))"
        >
          <button data-rte-own
            type="button"
            class="rte-tool"
            :ref="(el) => rte.setFloatAnchor('paraStyle', el)"
            data-rte-anchor="paraStyle"
            :class="{ active: rte.paraStyleOpen }"
            :title="t.title || toolbarActionTitle('para-style-menu')"
            @click.stop="rte.markToolbarMenuOpening(); rte.paraStyleOpen = !rte.paraStyleOpen"
          >
            <span data-rte-own class="rte-tool-icon">
              <component data-rte-own :is="t.iconComp || rte.toolIcon('fontSize')" class="rte-ep-icon" />
            </span>
            <span data-rte-own class="rte-tool-label">段样式<span data-rte-own class="rte-caret" aria-hidden="true"></span></span>
          </button>
          <Teleport to="body">
            <div data-rte-own
              v-if="rte.paraStyleOpen"
              class="rte-menu rte-float-menu"
              v-rte-float="'paraStyle'"
              @mousedown.prevent
            >
              <button data-rte-own
                v-for="opt in rte.PARA_STYLE_OPTIONS"
                :key="'ps-' + opt.id"
                type="button"
                :title="toolbarMenuItemTitle(opt.label) || opt.desc"
                @click="rte.applyParaStyleId(opt.id)"
              ><RteMenuGlyph :id="opt.id" :label="opt.label" /><span data-rte-own>{{ opt.label }}</span><span data-rte-own class="rte-menu-desc">{{ opt.desc }}</span></button>
            </div>
          </Teleport>
        </div>
        <div data-rte-own
          v-else-if="t.kind === 'listStyle'"
          class="rte-tool-wrap"
          @mouseenter="rte.onToolMenuEnter('listStyle')"
          @mouseleave="rte.onToolMenuLeave($event, 'listStyle', () => (rte.listStyleOpen = false))"
        >
          <button data-rte-own
            type="button"
            class="rte-tool"
            :ref="(el) => rte.setFloatAnchor('listStyle', el)"
            data-rte-anchor="listStyle"
            :class="{ active: rte.listStyleOpen }"
            :title="t.title || toolbarActionTitle('list-style-menu')"
            @click.stop="rte.markToolbarMenuOpening(); rte.listStyleOpen = !rte.listStyleOpen"
          >
            <span data-rte-own class="rte-tool-icon">
              <component data-rte-own :is="t.iconComp || rte.toolIcon('list')" class="rte-ep-icon" />
            </span>
            <span data-rte-own class="rte-tool-label">编号样式<span data-rte-own class="rte-caret" aria-hidden="true"></span></span>
          </button>
          <Teleport to="body">
            <div data-rte-own
              v-if="rte.listStyleOpen"
              class="rte-menu rte-float-menu"
              v-rte-float="'listStyle'"
              @mousedown.prevent
            >
              <button data-rte-own
                v-for="opt in rte.ORDERED_LIST_STYLE_OPTIONS"
                :key="'ls-' + opt.value"
                type="button"
                :class="{ active: rte.currentOrderedListStyle() === opt.value }"
                :aria-pressed="rte.currentOrderedListStyle() === opt.value"
                :title="toolbarMenuItemTitle(opt.label) || undefined"
                @click="rte.applyListStyle(opt.value)"
              ><RteMenuGlyph :id="opt.value" :label="opt.label" />{{ opt.label }}</button>
              <div data-rte-own class="rte-menu-sep" />
              <button data-rte-own type="button" :title="toolbarMenuItemTitle('自定义起始…')" @click="rte.applyListStart()"><RteMenuGlyph label="自定义起始…" />自定义起始…</button>
            </div>
          </Teleport>
        </div>
        <div data-rte-own
          v-else-if="t.kind === 'wordStats'"
          class="rte-tool-wrap"
          @mouseenter="rte.onToolMenuEnter('wordStats')"
          @mouseleave="rte.onToolMenuLeave($event, 'wordStats', () => (rte.wordStatsOpen = false))"
        >
          <!-- 面板打开时撤掉原生 title：否则浏览器 tooltip 会盖在面板标题上 -->
          <button data-rte-own
            type="button"
            class="rte-tool"
            :ref="(el) => rte.setFloatAnchor('wordStats', el)"
            data-rte-anchor="wordStats"
            :class="{ active: rte.wordStatsOpen }"
            aria-label="字数统计"
            aria-haspopup="dialog"
            :aria-expanded="rte.wordStatsOpen"
            :title="rte.wordStatsOpen ? undefined : t.title || toolbarActionTitle('word-stats-menu')"
            @click.stop="rte.markToolbarMenuOpening(); rte.wordStatsOpen = !rte.wordStatsOpen"
          >
            <span data-rte-own class="rte-tool-icon">
              <component data-rte-own :is="rte.toolIcon('wordStats')" class="rte-ep-icon" />
            </span>
            <span data-rte-own class="rte-tool-label">字数<span data-rte-own class="rte-caret" aria-hidden="true"></span></span>
          </button>
          <Teleport to="body">
            <div data-rte-own
              v-if="rte.wordStatsOpen"
              class="rte-wordstats-panel"
              v-rte-float="'wordStats'"
              @mousedown.prevent
              @mouseenter="rte.onToolMenuEnter('wordStats')"
              @mouseleave="rte.onToolMenuLeave($event, 'wordStats', () => (rte.wordStatsOpen = false))"
            >
              <RteWordStatsPanel v-bind="wordStatsPanelProps" @close="rte.wordStatsOpen = false" />
            </div>
          </Teleport>
        </div>
        <div data-rte-own
          v-else-if="t.kind === 'callout'"
          class="rte-tool-wrap"
          @mouseenter="rte.onToolMenuEnter('callout')"
          @mouseleave="rte.onToolMenuLeave($event, 'callout', () => (rte.calloutOpen = false))"
        >
          <button data-rte-own
            type="button"
            class="rte-tool"
            :ref="(el) => rte.setFloatAnchor('callout', el)"
            data-rte-anchor="callout"
            :class="{ active: rte.calloutOpen || rte.isActive('callout') }"
            :title="t.title || '告示'"
            aria-label="告示框"
            @click.stop="rte.markToolbarMenuOpening(); rte.calloutOpen = !rte.calloutOpen"
          >
            <span data-rte-own class="rte-tool-icon">
              <component data-rte-own :is="rte.toolIcon('callout')" class="rte-ep-icon" />
            </span>
            <span data-rte-own class="rte-tool-label">告示<span data-rte-own class="rte-caret" aria-hidden="true"></span></span>
          </button>
          <Teleport to="body">
            <div data-rte-own
              v-if="rte.calloutOpen"
              class="rte-menu rte-callout-menu"
              v-rte-float="'callout'"
              @mousedown.prevent
              @mouseenter="rte.onToolMenuEnter('callout')"
              @mouseleave="rte.onToolMenuLeave($event, 'callout', () => (rte.calloutOpen = false))"
            >
              <div data-rte-own class="rte-menu-section-label">插入告示框</div>
              <button data-rte-own
                v-for="it in rte.CALLOUT_MENU_ITEMS"
                :key="'co-' + it.variant"
                type="button"
                :class="{ active: rte.isActive('callout', { variant: it.variant }) }"
                :aria-pressed="rte.isActive('callout', { variant: it.variant })"
                :title="blockMenuTitle('callout-' + it.variant) || undefined"
                @click="rte.insertCallout(it.variant)"
              >
                <span data-rte-own class="rte-callout-dot" :data-variant="it.variant" aria-hidden="true" />
                <span data-rte-own>{{ it.label }}</span>
                <span data-rte-own class="rte-menu-hint">{{ it.hint }}</span>
              </button>
              <div data-rte-own class="rte-menu-sep" aria-hidden="true" />
              <button data-rte-own
                type="button"
                :disabled="!rte.isActive('callout')"
                :title="toolbarMenuItemTitle('取消告示框')"
                @click="rte.editor?.chain().focus().unsetCallout().run(); rte.calloutOpen = false"
              >
                取消告示框
              </button>
            </div>
          </Teleport>
        </div>
        <div data-rte-own
          v-else-if="t.kind === 'shortcuts'"
          class="rte-tool-wrap"
          @mouseenter="rte.onToolMenuEnter('shortcuts')"
          @mouseleave="rte.onToolMenuLeave($event, 'shortcuts', () => (rte.shortcutsOpen = false))"
        >
          <button data-rte-own
            type="button"
            class="rte-tool"
            :ref="(el) => rte.setFloatAnchor('shortcuts', el)"
            data-rte-anchor="shortcuts"
            :class="{ active: rte.shortcutsOpen }"
            :title="t.title || '查看全部快捷键'"
            :aria-label="t.title || '查看全部快捷键'"
            aria-haspopup="menu"
            :aria-expanded="rte.shortcutsOpen"
            @click.stop="rte.toggleShortcutsPanel()"
          >
            <span data-rte-own class="rte-tool-icon">
              <component data-rte-own :is="rte.toolIcon('shortcuts')" class="rte-ep-icon" />
            </span>
            <span data-rte-own class="rte-tool-label">快捷键</span>
          </button>
          <Teleport to="body">
            <div data-rte-own
              v-if="rte.shortcutsOpen && rte.expanded"
              class="rte-shortcuts-panel"
              v-rte-float="'shortcuts'"
              role="dialog"
              aria-label="快捷键说明"
              tabindex="-1"
              @mousedown.prevent
              @mouseenter="rte.onToolMenuEnter('shortcuts')"
              @mouseleave="rte.onToolMenuLeave($event, 'shortcuts', () => (rte.shortcutsOpen = false))"
            >
              <div data-rte-own class="rte-shortcuts-title">快捷键速查</div>
              <input data-rte-own
                v-model="rte.shortcutQuery"
                class="rte-shortcuts-search"
                type="search"
            autocomplete="off"
            spellcheck="false"
                placeholder="搜索，例如 bold、引用、tab"
                :title="toolbarActionTitle('shortcut-find')"
                aria-label="搜索快捷键"
                @mousedown.stop
                @keydown.stop
              />
              <div data-rte-own v-if="!rte.filteredShortcutGroups.length" class="rte-shortcuts-empty">没有匹配的快捷键</div>
              <div data-rte-own
                v-for="g in rte.filteredShortcutGroups"
                :key="'scg-' + g.title"
                class="rte-shortcuts-group"
              >
                <div data-rte-own class="rte-shortcuts-group-title">{{ g.title }}</div>
                <div data-rte-own
                  v-for="(it, i) in g.items"
                  :key="'sci-' + g.title + '-' + i"
                  class="rte-shortcuts-row"
                >
                  <kbd data-rte-own class="rte-kbd">{{ it.keys }}</kbd>
                  <span data-rte-own>{{ it.desc }}</span>
                </div>
              </div>
            </div>
          </Teleport>
        </div>
        <div data-rte-own
          v-else-if="t.kind === 'hr'"
          class="rte-tool-wrap"
          @mouseenter="rte.onToolMenuEnter('hr')"
          @mouseleave="rte.onToolMenuLeave($event, 'hr', () => (rte.hrOpen = false))"
        >
          <button data-rte-own
            type="button"
            class="rte-tool"
            :ref="(el) => rte.setFloatAnchor('hr', el)"
            data-rte-anchor="hr"
            :class="{ active: rte.hrOpen || rte.isActive('horizontalRule') }"
            :title="t.title || '分割线'"
            aria-label="分割线"
            aria-haspopup="menu"
            :aria-expanded="rte.hrOpen"
            @click.stop="rte.markToolbarMenuOpening(); rte.hrOpen = !rte.hrOpen"
          >
            <span data-rte-own class="rte-tool-icon">
              <component data-rte-own :is="t.iconComp || rte.toolIcon('hr')" class="rte-ep-icon" />
            </span>
            <span data-rte-own class="rte-tool-label">分割线<span data-rte-own class="rte-caret" aria-hidden="true"></span></span>
          </button>
        </div>
        <div data-rte-own
          v-else-if="t.kind === 'editorBorder'"
          class="rte-tool-wrap"
          @mouseenter="rte.onToolMenuEnter('editorBorder'); rte.openEditorBorderPanel()"
          @mouseleave="rte.onToolMenuLeave($event, 'editorBorder', () => (rte.editorBorderOpen = false))"
        >
          <button data-rte-own
            type="button"
            class="rte-tool"
            :ref="(el) => rte.setFloatAnchor('editorBorder', el)"
            data-rte-anchor="editorBorder"
            :class="{ active: rte.editorBorderOpen }"
            title="设置纸张正文边框：线型、粗细和颜色。记在本机，所有编辑器共用"
            aria-label="编辑器边框"
            aria-haspopup="menu"
            :aria-expanded="rte.editorBorderOpen"
            @click.stop="rte.markToolbarMenuOpening(); rte.openEditorBorderPanel()"
          >
            <span data-rte-own class="rte-tool-icon">
              <component data-rte-own :is="t.iconComp || rte.toolIcon('guide')" class="rte-ep-icon" />
            </span>
            <span data-rte-own class="rte-tool-label">边框<span data-rte-own class="rte-caret" aria-hidden="true"></span></span>
          </button>
        </div>
        <div data-rte-own
          v-else-if="t.kind === 'blockOps'"
          class="rte-tool-wrap"
          @mouseenter="rte.onToolMenuEnter('blockOps')"
          @mouseleave="rte.onToolMenuLeave($event, 'blockOps', () => (rte.blockOpsOpen = false))"
        >
          <button data-rte-own
            type="button"
            class="rte-tool"
            :ref="(el) => rte.setFloatAnchor('blockOps', el)"
            data-rte-anchor="blockOps"
            :class="{ active: rte.blockOpsOpen }"
            :title="t.title || '块操作'"
            @click.stop="rte.markToolbarMenuOpening(); rte.blockOpsOpen = !rte.blockOpsOpen"
          >
            <span data-rte-own class="rte-tool-icon">
              <component data-rte-own :is="t.iconComp || rte.toolIcon('more')" class="rte-ep-icon" />
            </span>
            <span data-rte-own class="rte-tool-label">{{ t.label || '块操作' }}<span data-rte-own class="rte-caret" aria-hidden="true"></span></span>
          </button>
        </div>
        <div data-rte-own
          v-else-if="t.kind === 'insertDate'"
          class="rte-tool-wrap"
          @mouseenter="rte.onToolMenuEnter('insertDate')"
          @mouseleave="rte.onToolMenuLeave($event, 'insertDate', () => (rte.insertDateOpen = false))"
        >
          <button data-rte-own
            type="button"
            class="rte-tool"
            :ref="(el) => rte.setFloatAnchor('insertDate', el)"
            data-rte-anchor="insertDate"
            :class="{ active: rte.insertDateOpen }"
            :title="t.title || '插入日期'"
            @click.stop="rte.markToolbarMenuOpening(); rte.insertDateOpen = !rte.insertDateOpen"
          >
            <span data-rte-own class="rte-tool-icon">
              <component data-rte-own :is="t.iconComp || rte.toolIcon('note')" class="rte-ep-icon" />
            </span>
            <span data-rte-own class="rte-tool-label">日期<span data-rte-own class="rte-caret" aria-hidden="true"></span></span>
          </button>
        </div>
        <div data-rte-own
          v-else-if="t.kind === 'echartsGroup'"
          class="rte-tool-wrap"
          @mouseenter="rte.onToolMenuEnter(t.key)"
          @mouseleave="rte.onToolMenuLeave($event, t.key, () => (rte.echartsGroupMenuKey = null))"
        >
          <button data-rte-own
            type="button"
            class="rte-tool"
            :ref="(el) => rte.setFloatAnchor(t.key, el)"
            :data-rte-anchor="t.key"
            :class="{ active: rte.echartsGroupMenuKey === t.key }"
            :title="t.title || ('插入' + t.label + '图表')"
            aria-haspopup="menu"
            :aria-expanded="rte.echartsGroupMenuKey === t.key"
            @click.stop="rte.markToolbarMenuOpening(); toggleChartGroupMenu(t.key)"
          >
            <span data-rte-own class="rte-tool-icon">
              <component
                v-if="t.iconComp"
                data-rte-own
                :is="t.iconComp"
                class="rte-ep-icon"
              />
              <template v-else>{{ t.icon }}</template>
            </span>
            <span data-rte-own class="rte-tool-label">{{ t.label }}<span data-rte-own class="rte-caret" aria-hidden="true"></span></span>
          </button>
          <Teleport to="body">
            <div data-rte-own
              v-if="rte.echartsGroupMenuKey === t.key"
              class="rte-menu rte-menu-echarts"
              v-rte-float="t.key"
              @mousedown.prevent
              @mouseenter="rte.onToolMenuEnter(t.key)"
              @mouseleave="rte.onToolMenuLeave($event, t.key, () => (rte.echartsGroupMenuKey = null))"
            >
              <!-- 只列本分类下的具体图表类型 -->
              <RteChartGroupMenu
                variant="float"
                :group-id="chartGroupIdOfTool(t.key)"
                :title="chartGroupTitle(t.key)"
                :hint="chartGroupHint(t.key)"
                :categories="chartCategoriesOf(chartGroupIdOfTool(t.key))"
                :open-category-id="rte.echartsOpenCategory"
                @toggle-category="rte.toggleEchartsCategory"
                @insert-template="rte.insertEchartsTemplateById"
                @open-generator="rte.openEchartsDialog()"
              />
            </div>
          </Teleport>
        </div>
        <div data-rte-own
          v-else-if="t.kind === 'caseTransform'"
          class="rte-tool-wrap"
          @mouseenter="rte.onToolMenuEnter('caseTransform')"
          @mouseleave="rte.onToolMenuLeave($event, 'caseTransform', () => (rte.caseMenuOpen = false))"
        >
          <button data-rte-own
            type="button"
            class="rte-tool"
            :ref="(el) => rte.setFloatAnchor('caseTransform', el)"
            data-rte-anchor="caseTransform"
            :class="{ active: rte.caseMenuOpen }"
            :title="t.title || '文字'"
            @click.stop="rte.markToolbarMenuOpening(); rte.caseMenuOpen = !rte.caseMenuOpen"
          >
            <span data-rte-own class="rte-tool-icon">
              <component data-rte-own :is="t.iconComp || rte.toolIcon('fontSize')" class="rte-ep-icon" />
            </span>
            <span data-rte-own class="rte-tool-label">{{ t.label || '文字' }}<span data-rte-own class="rte-caret" aria-hidden="true"></span></span>
          </button>
          <Teleport to="body">
            <div data-rte-own
              v-if="rte.caseMenuOpen"
              class="rte-menu"
              v-rte-float="'caseTransform'"
              @mousedown.prevent
              @mouseenter="rte.onToolMenuEnter('caseTransform')"
              @mouseleave="rte.onToolMenuLeave($event, 'caseTransform', () => (rte.caseMenuOpen = false))"
            >
              <template v-for="item in rte.TEXT_MENU_ITEMS" :key="'case-' + item.id">
                <div v-if="item.sep" data-rte-own class="rte-menu-sep" aria-hidden="true"></div>
                <button
                  v-else
                  data-rte-own
                  type="button"
                  :class="{ active: rte.textMenuActive(item.id) }"
                  :title="toolbarMenuItemTitle(item.label) || undefined"
                  @click="rte.runTextMenu(item.id)"
                ><RteMenuGlyph :id="item.id" :label="item.label" />{{ item.label }}</button>
              </template>
            </div>
          </Teleport>
        </div>
        <div data-rte-own
          v-else-if="t.kind === 'zoom'"
          class="rte-tool-wrap"
          @mouseenter="rte.onToolMenuEnter('zoom')"
          @mouseleave="rte.onToolMenuLeave($event, 'zoom', () => (rte.zoomMenuOpen = false))"
        >
          <button data-rte-own
            type="button"
            class="rte-tool"
            :ref="(el) => rte.setFloatAnchor('zoom', el)"
            data-rte-anchor="zoom"
            :class="{ active: rte.zoomMenuOpen || rte.editorZoom !== 1 }"
            :title="zoomToolTitle(rte.editorZoom)"
            @click.stop="rte.markToolbarMenuOpening(); rte.zoomMenuOpen = !rte.zoomMenuOpen"
          >
            <span data-rte-own class="rte-tool-icon">
              <component data-rte-own :is="t.iconComp || rte.toolIcon('wordStats')" class="rte-ep-icon" />
            </span>
            <span data-rte-own class="rte-tool-label">{{ zoomToolLabel(rte.editorZoom) }}<span data-rte-own class="rte-caret" aria-hidden="true"></span></span>
          </button>
          <Teleport to="body">
            <div data-rte-own
              v-if="rte.zoomMenuOpen"
              class="rte-menu"
              v-rte-float="'zoom'"
              @mousedown.prevent
              @mouseenter="rte.onToolMenuEnter('zoom')"
              @mouseleave="rte.onToolMenuLeave($event, 'zoom', () => (rte.zoomMenuOpen = false))"
            >
              <button data-rte-own
                v-for="z in rte.RTE_ZOOM_PRESETS"
                :key="'z-' + z.value"
                type="button"
                :class="{ active: rte.editorZoom === z.value }"
                :aria-pressed="rte.editorZoom === z.value"
                :title="toolbarMenuItemTitle(z.label) || undefined"
                @click="rte.setEditorZoom(z.value)"
              ><RteMenuGlyph :label="z.label" fallback="zoom" />{{ z.label }}</button>
            </div>
          </Teleport>
        </div>
        <div data-rte-own
          v-else-if="t.kind === 'viewExtras'"
          class="rte-tool-wrap"
          @mouseenter="rte.onToolMenuEnter('viewExtras')"
          @mouseleave="rte.onToolMenuLeave($event, 'viewExtras', () => (rte.viewExtrasOpen = false))"
        >
          <button data-rte-own
            type="button"
            class="rte-tool"
            :ref="(el) => rte.setFloatAnchor('viewExtras', el)"
            data-rte-anchor="viewExtras"
            :class="{ active: rte.viewExtrasOpen || rte.focusMode || rte.darkEditor || rte.paperGuide || rte.pageSize !== 'full' }"
            :title="(t.title || '视图') + '。当前纸张：' + rte.pageSizeMeta.label"
            aria-haspopup="menu"
            :aria-expanded="rte.viewExtrasOpen"
            @click.stop="rte.markToolbarMenuOpening(); rte.viewExtrasOpen = !rte.viewExtrasOpen"
          >
            <span data-rte-own class="rte-tool-icon">
              <component data-rte-own :is="t.iconComp || rte.toolIcon('outline')" class="rte-ep-icon" />
            </span>
            <span data-rte-own class="rte-tool-label">视图<span data-rte-own class="rte-caret" aria-hidden="true"></span></span>
          </button>
          <Teleport to="body">
            <div data-rte-own
              v-if="rte.viewExtrasOpen"
              class="rte-menu"
              v-rte-float="'viewExtras'"
              @mousedown.prevent
              @mouseenter="rte.onToolMenuEnter('viewExtras')"
              @mouseleave="rte.onToolMenuLeave($event, 'viewExtras', () => (rte.viewExtrasOpen = false))"
            >
              <button data-rte-own type="button" :class="{ active: rte.focusMode }" :aria-pressed="rte.focusMode" @click="rte.toggleFocusMode"><RteMenuGlyph label="专注模式" />专注模式</button>
              <button data-rte-own type="button" :class="{ active: rte.darkEditor }" :aria-pressed="rte.darkEditor" @click="rte.toggleDarkEditor"><RteMenuGlyph label="暗色编辑区" />暗色编辑区</button>
              <button data-rte-own type="button" :class="{ active: rte.paperGuide }" :aria-pressed="rte.paperGuide" @click="rte.togglePaperGuide"><RteMenuGlyph label="纸张参考线" />纸张参考线</button>
              <template data-rte-own v-if="rte.pageSheetEnabled">
                <div data-rte-own class="rte-menu-sep" aria-hidden="true" />
                <div data-rte-own class="rte-page-size-label">页面大小</div>
                <button data-rte-own
                  v-for="opt in rte.RTE_PAGE_SIZES"
                  :key="'ps-' + opt.id"
                  type="button"
                  role="menuitemradio"
                  :aria-checked="rte.pageSize === opt.id"
                  :class="{ active: rte.pageSize === opt.id }"
                  :title="pageSizeTitle(opt.id) || opt.hint"
                  @click="rte.setPageSize(opt.id)"
                ><RteMenuGlyph :id="opt.id" :label="opt.label" fallback="page" />{{ opt.label }}<span data-rte-own class="rte-menu-hint">{{ opt.hint }}</span></button>
              </template>
            </div>
          </Teleport>
        </div>
        <div data-rte-own
          v-else-if="t.kind === 'textTidy'"
          class="rte-tool-wrap"
          @mouseenter="rte.onToolMenuEnter('textTidy')"
          @mouseleave="rte.onToolMenuLeave($event, 'textTidy', () => (rte.textTidyOpen = false))"
        >
          <button data-rte-own
            type="button"
            class="rte-tool is-labeled"
            :ref="(el) => rte.setFloatAnchor('textTidy', el)"
            data-rte-anchor="textTidy"
            :class="{ active: rte.textTidyOpen }"
            :title="t.title || '整理'"
            aria-label="整理文字"
            aria-haspopup="menu"
            :aria-expanded="rte.textTidyOpen"
            @click.stop="rte.markToolbarMenuOpening(); rte.textTidyOpen = !rte.textTidyOpen"
          >
            <span data-rte-own class="rte-tool-icon">
              <component data-rte-own :is="rte.toolIcon('tidy')" class="rte-ep-icon" />
            </span>
            <span data-rte-own class="rte-tool-label">整理<span data-rte-own class="rte-caret" aria-hidden="true"></span></span>
          </button>
          <Teleport to="body">
            <div data-rte-own
              v-if="rte.textTidyOpen"
              class="rte-menu"
              v-rte-float="'textTidy'"
              @mousedown.prevent
              @mouseenter="rte.onToolMenuEnter('textTidy')"
              @mouseleave="rte.onToolMenuLeave($event, 'textTidy', () => (rte.textTidyOpen = false))"
            >
              <button data-rte-own
                v-for="opt in rte.TEXT_TIDY_ACTIONS"
                :key="'tidy-' + opt.id"
                type="button"
                :title="toolbarMenuItemTitle(opt.label) || undefined"
                @click="rte.runTextMenu(opt.id); rte.textTidyOpen = false"
              ><RteMenuGlyph :id="opt.id" :label="opt.label" />{{ opt.label }}</button>
            </div>
          </Teleport>
        </div>
        <div data-rte-own
          v-else-if="t.kind === 'imageLayout'"
          class="rte-tool-wrap"
          @mouseenter="rte.onToolMenuEnter('imageLayout')"
          @mouseleave="rte.onToolMenuLeave($event, 'imageLayout', () => (rte.imageLayoutOpen = false))"
        >
          <button data-rte-own
            type="button"
            class="rte-tool is-labeled"
            :ref="(el) => rte.setFloatAnchor('imageLayout', el)"
            data-rte-anchor="imageLayout"
            :class="{ active: rte.imageLayoutOpen || rte.isImageNodeSelected() }"
            :title="disabledToolTitle('图片排法：居中、居左、居右、左右环绕', !rte.isImageNodeSelected())"
            aria-label="图片排法"
            aria-haspopup="menu"
            :aria-expanded="rte.imageLayoutOpen"
            :disabled="!rte.isImageNodeSelected()"
            @click.stop="rte.markToolbarMenuOpening(); rte.imageLayoutOpen = !rte.imageLayoutOpen"
          >
            <span data-rte-own class="rte-tool-icon">
              <component data-rte-own :is="rte.toolIcon('image')" class="rte-ep-icon" />
            </span>
            <span data-rte-own class="rte-tool-label">排法<span data-rte-own class="rte-caret" aria-hidden="true"></span></span>
          </button>
          <Teleport to="body">
            <div data-rte-own
              v-if="rte.imageLayoutOpen"
              class="rte-menu"
              v-rte-float="'imageLayout'"
              @mousedown.prevent
              @mouseenter="rte.onToolMenuEnter('imageLayout')"
              @mouseleave="rte.onToolMenuLeave($event, 'imageLayout', () => (rte.imageLayoutOpen = false))"
            >
              <button data-rte-own
                v-for="opt in rte.IMAGE_LAYOUT_OPTIONS"
                :key="'img-layout-' + opt.id"
                type="button"
                :class="{ active: imageLayoutSelected(opt) }"
                :aria-pressed="imageLayoutSelected(opt)"
                @click="rte.setImagePlacement(opt); rte.imageLayoutOpen = false"
              ><RteMenuGlyph :id="opt.id" :label="opt.label" />{{ opt.label }}</button>
            </div>
          </Teleport>
        </div>
        <div data-rte-own
          v-else-if="t.kind === 'presetMenu'"
          class="rte-tool-wrap"
          @mouseenter="rte.onToolMenuEnter(t.key)"
          @mouseleave="rte.onToolMenuLeave($event, t.key, () => { if (rte.presetMenuKey === t.key) rte.closePresetMenu() })"
        >
          <button data-rte-own
            type="button"
            class="rte-tool is-labeled"
            :ref="(el) => rte.setFloatAnchor(t.key, el)"
            :data-rte-anchor="t.key"
            :class="{ active: rte.presetMenuKey === t.key || !!t.active?.() }"
            :title="disabledToolTitle(t.title || t.label, !!t.disabled?.())"
            :aria-label="t.title || t.label"
            :aria-keyshortcuts="shortcutFromTitle(t.title || '') || undefined"
            aria-haspopup="menu"
            :aria-expanded="rte.presetMenuKey === t.key"
            :disabled="t.disabled?.() || undefined"
            @mousedown.prevent
            @click.stop="rte.markToolbarMenuOpening(); rte.openPresetMenu(t.key)"
          >
            <span data-rte-own class="rte-tool-icon">
              <component data-rte-own v-if="t.iconComp" :is="t.iconComp" class="rte-ep-icon" />
              <template v-else>{{ t.icon }}</template>
            </span>
            <span data-rte-own class="rte-tool-label">{{ t.label }}<span data-rte-own class="rte-caret" aria-hidden="true"></span></span>
          </button>
          <Teleport to="body">
            <div data-rte-own
              v-if="rte.presetMenuKey === t.key"
              class="rte-menu"
              v-rte-float="t.key"
              @mousedown.prevent
              @mouseenter="rte.onToolMenuEnter(t.key)"
              @mouseleave="rte.onToolMenuLeave($event, t.key, () => { if (rte.presetMenuKey === t.key) rte.closePresetMenu() })"
            >
              <button data-rte-own
                v-for="opt in t.presetOptions"
                :key="t.key + '-' + opt.label"
                type="button"
                :class="{ active: (t.currentPreset?.() || '') === opt.id }"
                :aria-pressed="(t.currentPreset?.() || '') === opt.id"
                :title="toolbarMenuItemTitle(opt.label) || undefined"
                @click="t.applyPreset?.(opt.id); rte.closePresetMenu()"
              >
                <RteMenuGlyph :id="opt.id" :label="opt.label" />{{ opt.label }}
              </button>
            </div>
          </Teleport>
        </div>
        <div data-rte-own
          v-else-if="t.kind === 'paperGroup'"
          class="rte-paper-group"
          role="group"
          aria-label="纸样"
        >
          <button data-rte-own
            v-for="opt in t.presetOptions"
            :key="t.key + '-' + (opt.id || 'default')"
            type="button"
            class="rte-paper-chip"
            :class="{ active: (t.currentPreset?.() || '') === opt.id }"
            :aria-pressed="(t.currentPreset?.() || '') === opt.id"
            :title="toolbarMenuItemTitle(opt.label) || (opt.label + '纸样')"
            @mousedown.prevent
            @click="t.applyPreset?.(opt.id)"
          >
            <span data-rte-own class="rte-paper-swatch" :data-paper="opt.id || 'default'" aria-hidden="true" />
            <span data-rte-own class="rte-paper-chip-label">{{ opt.label }}</span>
          </button>
        </div>
        <button data-rte-own
          v-else
          type="button"
          class="rte-tool"
          :class="{ active: t.active?.(), 'is-disabled': t.disabled?.() }"
          :data-tip="disabledToolTitle(t.title || t.label, !!t.disabled?.())"
          :title="disabledToolTitle(t.title || t.label, !!t.disabled?.())"
          :aria-label="t.title || t.label"
          :aria-keyshortcuts="shortcutFromTitle(t.title || '') || undefined"
          :aria-pressed="t.active ? !!t.active() : undefined"
          :disabled="t.disabled?.() || undefined"
          @mousedown.prevent
          @click="t.run?.()"
          @dblclick.stop="t.key === 'formatPainter' && rte.onFormatPainterDblClick()"
        >
          <span data-rte-own class="rte-tool-icon">
            <component data-rte-own
              v-if="t.iconComp"
              :is="t.iconComp"
              class="rte-ep-icon"
            />
            <template v-else>{{ t.icon }}</template>
          </span>
          <span data-rte-own class="rte-tool-label">{{ t.label }}</span>
        </button>
      </template>
      </div>

      <!-- 未最大化：其余工具收进「更多」 -->
      <div data-rte-own
        v-if="!rte.expanded && rte.moreTools.length && !rte.toolbarQuery"
        class="rte-tool-wrap rte-more-wrap"
        @mouseenter="rte.onToolMenuEnter('more')"
        @mouseleave="rte.onToolMenuLeave($event, 'more', rte.closeMore)"
      >
        <button data-rte-own
          type="button"
          class="rte-tool is-labeled"
          :ref="(el) => rte.setFloatAnchor('more', el)" data-rte-anchor="more"
          :class="{ active: rte.moreOpen }"
          :title="moreToolsTitle(rte.moreTools.length)"
          :aria-label="moreToolsTitle(rte.moreTools.length)"
          aria-haspopup="menu"
          :aria-expanded="rte.moreOpen"
          @click.stop="rte.markToolbarMenuOpening(); rte.moreOpen = !rte.moreOpen"
          @keydown="onMoreButtonKeydown"
        >
          <span data-rte-own class="rte-tool-icon">
            <component data-rte-own :is="rte.toolIcon('more')" class="rte-ep-icon" />
          </span>
          <span data-rte-own class="rte-tool-label">{{ moreToolsCaption(rte.moreTools.length) }}</span>
        </button>
        <Teleport to="body">
          <div data-rte-own
            v-if="rte.moreOpen"
            class="rte-more-menu"
            v-rte-float="'more'"
            :class="{ 'is-tg': rte.tgStyle, 'has-flyout': rte.moreColorOpen || rte.moreHighlightOpen || rte.moreFormOpen || rte.moreTemplateOpen || rte.moreFontSizeOpen || rte.moreFontFamilyOpen || rte.moreLineHeightOpen || rte.moreCalloutOpen || !!rte.presetMenuKey }"
            @mousedown.prevent
            @keydown="onMoreMenuKeydown"
            @mouseenter="rte.onToolMenuEnter('more')"
            @mouseleave="rte.onToolMenuLeave($event, 'more', rte.closeMore)"
          >
          <div data-rte-own class="rte-more-settings">
            <button data-rte-own
              type="button"
              class="rte-more-settings-toggle"
              :class="{ active: showToolbarSettings }"
              :aria-expanded="showToolbarSettings"
              title="工具栏设置：分组内按钮的显示与顺序"
              @click.stop="showToolbarSettings = !showToolbarSettings"
            >
              <span data-rte-own class="rte-more-settings-glyph" aria-hidden="true">⚙</span>
              <span data-rte-own>工具栏设置</span>
              <span data-rte-own class="rte-more-settings-caret" aria-hidden="true">{{ showToolbarSettings ? '▴' : '▾' }}</span>
            </button>
            <p data-rte-own class="rte-more-settings-hint">按分组调整按钮的显示与顺序；分组本身可拖动手柄排序。</p>
            <div data-rte-own v-if="showToolbarSettings" class="rte-more-settings-list">
              <div data-rte-own
                v-for="group in rte.moreGroups"
                :key="'ts-' + group.id"
                class="rte-more-settings-row"
              >
                <span data-rte-own class="rte-more-settings-name">{{ group.label }}</span>
                <span data-rte-own class="rte-more-settings-count">{{ group.tools.length }}</span>
                <button data-rte-own
                  type="button"
                  class="rte-more-settings-btn"
                  :title="'自定义' + group.label + '的按钮'"
                  :aria-label="'自定义' + group.label + '的按钮'"
                  @click.stop="onGroupContextMenu(group.id, $event)"
                >⚙</button>
              </div>
            </div>
          </div>
          <div data-rte-own
            v-for="group in rte.moreGroups"
            :key="group.id"
            class="rte-more-group"
            :data-group-id="group.id"
            :class="{
              'is-dragging': rte.toolbarDragSource === group.id,
              'is-drop-target': rte.toolbarDropIndex === rte.toolbarOrder.indexOf(group.id),
            }"
          >
            <button data-rte-own
              v-if="rte.viewMode === 'edit'"
              type="button"
              class="rte-more-capsule"
              draggable="false"
              :aria-label="'拖动' + group.label + '分组'"
              :title="groupHandleTitle(group.label, group.tools.length)"
              @pointerdown="rte.onToolbarHandlePointerDown(group.id, $event)"
              @pointermove="rte.onToolbarHandlePointerMove"
              @pointerup="rte.onToolbarHandlePointerUp"
              @pointercancel="rte.onToolbarHandlePointerUp"
              @keydown="rte.onToolbarGroupKeydown(group.id, $event)"
            >
              ⠿ {{ group.label }}
            </button>
            <button data-rte-own
              v-if="rte.viewMode === 'edit'"
              type="button"
              class="rte-more-group-settings"
              :title="'自定义' + group.label + '的按钮'"
              :aria-label="'自定义' + group.label + '的按钮'"
              @click.stop="onGroupContextMenu(group.id, $event)"
            >⚙</button>
            <template v-for="mt in group.tools" :key="mt.key">
            <div data-rte-own
              v-if="mt.kind === 'paperGroup'"
              class="rte-paper-group rte-paper-group--menu"
              role="group"
              aria-label="纸样"
            >
              <button data-rte-own
                v-for="opt in mt.presetOptions"
                :key="'mpaper-' + (opt.id || 'default')"
                type="button"
                class="rte-paper-chip"
                :class="{ active: (mt.currentPreset?.() || '') === opt.id }"
                :aria-pressed="(mt.currentPreset?.() || '') === opt.id"
                :title="toolbarMenuItemTitle(opt.label) || (opt.label + '纸样')"
                @mousedown.prevent
                @click="mt.applyPreset?.(opt.id)"
              >
                <span data-rte-own class="rte-paper-swatch" :data-paper="opt.id || 'default'" aria-hidden="true" />
                <span data-rte-own class="rte-paper-chip-label">{{ opt.label }}</span>
              </button>
            </div>
            <button data-rte-own
              v-else
              type="button"
              class="rte-more-item"
              @mouseenter="rte.hoverMoreSubmenu(mt, $event)"
              :class="{
                active:
                  mt.active?.() ||
                  (mt.kind === 'color' && rte.moreColorOpen) ||
                  (mt.key === 'highlight' && rte.moreHighlightOpen) ||
                  (mt.kind === 'form' && rte.moreFormOpen) ||
                  (mt.kind === 'callout' && rte.moreCalloutOpen) ||
                  (mt.kind === 'template' && rte.moreTemplateOpen) ||
                  (mt.kind === 'fontSize' && rte.moreFontSizeOpen) ||
                  (mt.kind === 'fontFamily' && rte.moreFontFamilyOpen) ||
                  (mt.kind === 'lineHeight' && rte.moreLineHeightOpen),
              }"
              :data-tool-key="mt.key"
              :data-tip="disabledToolTitle(mt.title || mt.label, !!mt.disabled?.())"
              :title="disabledToolTitle(mt.title || mt.label, !!mt.disabled?.())"
              :aria-keyshortcuts="shortcutFromTitle(mt.title || '') || undefined"
              :aria-pressed="mt.active ? !!mt.active() : undefined"
              :disabled="mt.disabled?.() || undefined"
              @click="mt.kind === 'editorBorder' && rte.setFloatAnchor('editorBorder', $event.currentTarget as HTMLElement); rte.onMoreToolClick(mt)"
            >
              <span data-rte-own class="rte-more-icon">
                <component data-rte-own
                  v-if="mt.iconComp"
                  :is="mt.iconComp"
                  class="rte-ep-icon"
                />
                <template v-else>{{ mt.icon }}</template>
              </span>
              <span data-rte-own>{{ mt.label }}</span>
              <span v-if="shortcutFromTitle(mt.title || '')" data-rte-own class="rte-more-kbd">{{ shortcutFromTitle(mt.title || '') }}</span>
              <span data-rte-own
                v-if="mt.kind === 'attach' || mt.kind === 'editorBorder' || menuToolNeedsCaret(mt.kind)"
                class="rte-more-caret"
              >{{ mt.kind === 'attach' || mt.kind === 'form' || mt.kind === 'template' ? '▾' : '▸' }}</span>
            </button>
            <div data-rte-own
              v-if="mt.kind === 'echartsGroup' && rte.moreChartGroupKey === mt.key"
              class="rte-menu rte-chart-more-flyout"
              @mousedown.prevent
            >
              <!-- 紧凑态「更多」里的一级分类下拉：窄屏也能找到 9 个图表分类 -->
              <RteChartGroupMenu
                variant="inline"
                :group-id="chartGroupIdOfTool(mt.key)"
                :title="chartGroupTitle(mt.key)"
                :hint="chartGroupHint(mt.key)"
                :categories="chartCategoriesOf(chartGroupIdOfTool(mt.key))"
                :open-category-id="rte.echartsOpenCategory"
                @toggle-category="rte.toggleEchartsCategory"
                @insert-template="rte.insertEchartsTemplateById"
                @open-generator="rte.openEchartsDialog()"
              />
            </div>
            <div data-rte-own
              v-if="mt.kind === 'textTidy' && rte.textTidyOpen"
              class="rte-menu rte-more-flyout"
              @mousedown.prevent
            >
              <button data-rte-own
                v-for="opt in rte.TEXT_TIDY_ACTIONS"
                :key="'mtidy-' + opt.id"
                type="button"
                :title="toolbarMenuItemTitle(opt.label) || undefined"
                @click="rte.runTextMenu(opt.id); rte.textTidyOpen = false"
              ><RteMenuGlyph :id="opt.id" :label="opt.label" />{{ opt.label }}</button>
            </div>
            <div data-rte-own
              v-if="mt.kind === 'presetMenu' && rte.presetMenuKey === mt.key"
              class="rte-menu rte-more-flyout"
              @mousedown.prevent
            >
              <button data-rte-own
                v-for="opt in mt.presetOptions"
                :key="'mpreset-' + mt.key + '-' + opt.label"
                type="button"
                :class="{ active: (mt.currentPreset?.() || '') === opt.id }"
                :aria-pressed="(mt.currentPreset?.() || '') === opt.id"
                :title="toolbarMenuItemTitle(opt.label) || undefined"
                @click="mt.applyPreset?.(opt.id); rte.closePresetMenu()"
              >
                <RteMenuGlyph :id="opt.id" :label="opt.label" />{{ opt.label }}
              </button>
            </div>
            <div data-rte-own
              v-if="mt.kind === 'imageLayout' && rte.imageLayoutOpen"
              class="rte-menu rte-more-flyout"
              @mousedown.prevent
            >
              <button data-rte-own
                v-for="opt in rte.IMAGE_LAYOUT_OPTIONS"
                :key="'mimg-' + opt.id"
                type="button"
                :class="{ active: imageLayoutSelected(opt) }"
                :aria-pressed="imageLayoutSelected(opt)"
                :disabled="!rte.isImageNodeSelected()"
                @click="rte.setImagePlacement(opt); rte.imageLayoutOpen = false"
              ><RteMenuGlyph :id="opt.id" :label="opt.label" />{{ opt.label }}</button>
            </div>
            <div data-rte-own
              v-if="mt.kind === 'fontSize' && rte.moreFontSizeOpen"
              class="rte-menu rte-more-flyout rte-font-size-menu"
              @mousedown.prevent
            >
              <button data-rte-own
                v-for="opt in rte.recentFontSizeOptions"
                :key="'mfs-recent-' + opt.label"
                type="button"
                :class="{ active: (opt.value || '') === (rte.currentFontSize() || '') }"
                :aria-pressed="(opt.value || '') === (rte.currentFontSize() || '')"
                @click="rte.applyFontSize(opt.value)"
              ><RteMenuGlyph :label="opt.label" fallback="fontSize" />{{ opt.label }}</button>
              <button data-rte-own
                v-for="opt in rte.FONT_SIZE_OPTIONS"
                :key="'mfs-' + opt.label"
                type="button"
                :class="{ active: (opt.value || '') === (rte.currentFontSize() || '') }"
                :aria-pressed="(opt.value || '') === (rte.currentFontSize() || '')"
                @click="rte.applyFontSize(opt.value)"
              ><RteMenuGlyph :label="opt.label" fallback="fontSize" />{{ opt.label }}</button>
            </div>
            <div data-rte-own
              v-if="mt.kind === 'fontFamily' && rte.moreFontFamilyOpen"
              class="rte-menu rte-more-flyout rte-font-family-menu"
              @mousedown.prevent
            >
              <button data-rte-own
                v-for="opt in rte.FONT_FAMILY_OPTIONS"
                :key="'mff-' + (opt.value || 'default')"
                type="button"
                :class="{ active: (opt.value || '') === (rte.currentFontFamily() || '') }"
                :aria-pressed="(opt.value || '') === (rte.currentFontFamily() || '')"
                :style="opt.value ? { fontFamily: opt.value } : undefined"
                @click="rte.applyFontFamily(opt.value)"
              ><RteMenuGlyph :label="opt.label" fallback="fontFamily" />{{ opt.label }}</button>
            </div>
            <div data-rte-own
              v-if="mt.kind === 'lineHeight' && rte.moreLineHeightOpen"
              class="rte-menu rte-more-flyout"
              @mousedown.prevent
            >
              <button data-rte-own
                v-for="opt in rte.LINE_HEIGHT_OPTIONS"
                :key="'mlh-' + (opt.value || 'default')"
                type="button"
                :class="{ active: (opt.value || '') === (rte.currentLineHeight() || '') }"
                :aria-pressed="(opt.value || '') === (rte.currentLineHeight() || '')"
                @click="rte.applyLineHeight(opt.value)"
              ><RteMenuGlyph :label="opt.label" fallback="lineHeight" />{{ opt.label }}</button>
            </div>
            <div data-rte-own
              v-if="mt.kind === 'caseTransform' && rte.caseMenuOpen"
              class="rte-menu rte-more-flyout"
              @mousedown.prevent
            >
              <template v-for="item in rte.TEXT_MENU_ITEMS" :key="'mcase-' + item.id">
                <div v-if="item.sep" data-rte-own class="rte-menu-sep" aria-hidden="true"></div>
                <button
                  v-else
                  data-rte-own
                  type="button"
                  :class="{ active: rte.textMenuActive(item.id) }"
                  :title="toolbarMenuItemTitle(item.label) || undefined"
                  @click="rte.runTextMenu(item.id)"
                ><RteMenuGlyph :id="item.id" :label="item.label" />{{ item.label }}</button>
              </template>
            </div>
            <div data-rte-own
              v-if="mt.kind === 'zoom' && rte.zoomMenuOpen"
              class="rte-menu rte-more-flyout"
              @mousedown.prevent
            >
              <button data-rte-own
                v-for="z in rte.RTE_ZOOM_PRESETS"
                :key="'mz-' + z.value"
                type="button"
                :class="{ active: rte.editorZoom === z.value }"
                :aria-pressed="rte.editorZoom === z.value"
                :title="toolbarMenuItemTitle(z.label) || undefined"
                @click="rte.setEditorZoom(z.value)"
              ><RteMenuGlyph :label="z.label" fallback="zoom" />{{ z.label }}</button>
            </div>
            <div data-rte-own
              v-if="mt.kind === 'viewExtras' && rte.viewExtrasOpen"
              class="rte-menu rte-more-flyout"
              @mousedown.prevent
            >
              <button data-rte-own type="button" :class="{ active: rte.focusMode }" :aria-pressed="rte.focusMode" @click="rte.toggleFocusMode"><RteMenuGlyph label="专注模式" />专注模式</button>
              <button data-rte-own type="button" :class="{ active: rte.darkEditor }" :aria-pressed="rte.darkEditor" @click="rte.toggleDarkEditor"><RteMenuGlyph label="暗色编辑区" />暗色编辑区</button>
              <button data-rte-own type="button" :class="{ active: rte.paperGuide }" :aria-pressed="rte.paperGuide" @click="rte.togglePaperGuide"><RteMenuGlyph label="纸张参考线" />纸张参考线</button>
              <template data-rte-own v-if="rte.pageSheetEnabled">
                <div data-rte-own class="rte-menu-sep" aria-hidden="true" />
                <div data-rte-own class="rte-page-size-label">页面大小</div>
                <button data-rte-own
                  v-for="opt in rte.RTE_PAGE_SIZES"
                  :key="'mps-' + opt.id"
                  type="button"
                  role="menuitemradio"
                  :aria-checked="rte.pageSize === opt.id"
                  :class="{ active: rte.pageSize === opt.id }"
                  :title="pageSizeTitle(opt.id) || opt.hint"
                  @click="rte.setPageSize(opt.id)"
                ><RteMenuGlyph :id="opt.id" :label="opt.label" fallback="page" />{{ opt.label }}<span data-rte-own class="rte-menu-hint">{{ opt.hint }}</span></button>
              </template>
            </div>
            <div data-rte-own
              v-if="mt.kind === 'form' && rte.moreFormOpen"
              class="rte-menu rte-more-flyout"
              @mousedown.prevent
            >
              <button data-rte-own type="button" :title="toolbarActionTitle('form-radio')" @click="rte.insertFormRadio()"><RteMenuGlyph label="单选组" />单选组</button>
              <button data-rte-own type="button" :title="toolbarActionTitle('form-check')" @click="rte.insertFormCheckbox()"><RteMenuGlyph label="多选组" />多选组</button>
              <button data-rte-own type="button" :title="toolbarActionTitle('form-text')" @click="rte.insertFormText()"><RteMenuGlyph label="文本输入" />文本输入</button>
              <button data-rte-own type="button" :title="toolbarActionTitle('form-textarea')" @click="rte.insertFormTextarea()"><RteMenuGlyph label="多行文本" />多行文本</button>
              <button data-rte-own type="button" :title="toolbarActionTitle('form-number')" @click="rte.insertFormNumber()"><RteMenuGlyph label="数字输入" />数字输入</button>
              <button data-rte-own type="button" :title="toolbarActionTitle('form-select')" @click="rte.insertFormSelect()"><RteMenuGlyph label="下拉选择" />下拉选择</button>
              <button data-rte-own type="button" :title="toolbarActionTitle('form-date')" @click="rte.insertFormDate()"><RteMenuGlyph label="日期" />日期</button>
              <button data-rte-own type="button" :title="toolbarActionTitle('form-datetime')" @click="rte.insertFormDateTime()"><RteMenuGlyph label="日期时间" />日期时间</button>
              <button data-rte-own type="button" :title="toolbarActionTitle('form-switch')" @click="rte.insertFormSwitch()"><RteMenuGlyph label="开关" />开关</button>
              <div data-rte-own class="rte-menu-sep" aria-hidden="true" />
              <button data-rte-own type="button" :title="toolbarActionTitle('form-duplicate')" @click="rte.duplicateSelectedForm()"><RteMenuGlyph label="复制当前字段" />复制当前字段</button>
              <button data-rte-own type="button" :title="toolbarActionTitle('form-check-fill')" @click="rte.checkFormFields()"><RteMenuGlyph label="检查填写" />检查填写</button>
              <div data-rte-own class="rte-menu-sep" aria-hidden="true" />
              <button data-rte-own type="button" :title="toolbarActionTitle('table-size-dialog')" @click="rte.moreFormOpen = false; rte.moreOpen = false; rte.openTableDialog()"><RteMenuGlyph label="表格" />表格</button>
            </div>
            <div data-rte-own
              v-if="mt.kind === 'template' && rte.moreTemplateOpen"
              class="rte-menu rte-more-flyout rte-template-menu"
              @mousedown.prevent
            >
              <RteTemplatePicker @select="rte.insertDocTemplate($event)" />
            </div>
            <div data-rte-own
              v-if="mt.kind === 'color' && rte.moreColorOpen"
              class="rte-menu rte-color-menu rte-more-flyout"
              @mousedown.prevent
            >
              <RteColorBoard data-rte-own kind="text" />
            </div>
            <div data-rte-own
              v-if="mt.kind === 'callout' && rte.moreCalloutOpen"
              class="rte-menu rte-callout-menu rte-more-flyout"
              @mousedown.prevent
            >
              <div data-rte-own class="rte-menu-section-label">插入告示框</div>
              <button data-rte-own
                v-for="it in rte.CALLOUT_MENU_ITEMS"
                :key="'mco-' + it.variant"
                type="button"
                :class="{ active: rte.isActive('callout', { variant: it.variant }) }"
                :aria-pressed="rte.isActive('callout', { variant: it.variant })"
                :title="blockMenuTitle('callout-' + it.variant) || undefined"
                @click="rte.insertCallout(it.variant)"
              >
                <span data-rte-own class="rte-callout-dot" :data-variant="it.variant" aria-hidden="true" />
                <span data-rte-own>{{ it.label }}</span>
                <span data-rte-own class="rte-menu-hint">{{ it.hint }}</span>
              </button>
            </div>
            <div data-rte-own
              v-if="mt.key === 'highlight' && rte.moreHighlightOpen"
              class="rte-menu rte-color-menu rte-highlight-menu rte-more-flyout"
              role="dialog"
              aria-label="高亮颜色"
              @mousedown.prevent
            >
              <RteColorBoard data-rte-own kind="highlight" />
            </div>
            </template>
          </div>
          </div>
        </Teleport>
      </div>

      <!-- 工具栏样式切换：Telegram 风格（紧凑图标条） / 完整功能区 -->
      <div data-rte-own v-if="!rte.expanded" class="rte-tg-switch">
        <button data-rte-own
          type="button"
          class="rte-tool rte-tg-switch-btn"
          :title="rte.tgStyle ? '恢复标准工具栏样式' : '切换到 Telegram 风格工具栏'"
          :aria-label="rte.tgStyle ? '恢复标准工具栏样式' : '切换到 Telegram 风格工具栏'"
          :aria-pressed="rte.tgStyle"
          @click.stop="rte.toggleTgStyle()"
        >
          <span data-rte-own class="rte-tool-icon">
            <component data-rte-own :is="rte.toolIcon(rte.tgStyle ? 'ribbonStyle' : 'tgStyle')" class="rte-ep-icon" />
          </span>
        </button>
      </div>

      <!-- 紧凑「更多」打开的浮层面板（顶栏无对应按钮时，锚到「更多」） -->
      <Teleport to="body">
        <div data-rte-own
          v-if="!rte.expanded && rte.emojiOpen"
          class="rte-emoji-panel"
          v-rte-float="'emoji'"
          @mousedown.prevent
          @mouseenter="rte.onToolMenuEnter('emoji')"
          @mouseleave="rte.onToolMenuLeave($event, 'emoji', () => (rte.emojiOpen = false))"
        >
          <RteEmojiPicker
            :tab-id="rte.emojiTabId"
            @update:tab-id="rte.emojiTabId = $event"
            @select="rte.insertEmoji($event)"
          />
        </div>
      </Teleport>
      <Teleport to="body">
        <div data-rte-own
          v-if="!rte.expanded && rte.specialCharsOpen"
          class="rte-specialchars-panel"
          v-rte-float="'specialChars'"
          @mousedown.prevent
          @mouseenter="rte.onToolMenuEnter('specialChars')"
          @mouseleave="rte.onToolMenuLeave($event, 'specialChars', () => (rte.specialCharsOpen = false))"
        >
          <RteSpecialCharsPicker
            :tab-id="rte.specialCharTabId"
            @update:tab-id="rte.specialCharTabId = $event"
            @select="rte.insertSpecialChar($event)"
          />
        </div>
      </Teleport>
      <Teleport to="body">
        <div data-rte-own
          v-if="!rte.expanded && rte.spacingOpen"
          class="rte-spacing-panel"
          v-rte-float="'spacing'"
          @mousedown.prevent
          @mouseenter="rte.onToolMenuEnter('spacing')"
          @mouseleave="rte.onToolMenuLeave($event, 'spacing', () => (rte.spacingOpen = false))"
        >
          <RteSpacingFields
            :margin-top="rte.currentMarginTop()"
            :margin-bottom="rte.currentMarginBottom()"
            :letter-spacing="rte.currentLetterSpacing()"
            :text-indent="rte.currentTextIndent()"
            :text-dir="rte.currentTextDir()"
            @margin-top="rte.applyMarginTop"
            @margin-bottom="rte.applyMarginBottom"
            @letter-spacing="rte.applyLetterSpacing"
            @text-indent="rte.applyTextIndent"
            @text-dir="rte.applyTextDir"
          />
        </div>
      </Teleport>
      <Teleport to="body">
        <div data-rte-own
          v-if="!rte.expanded && rte.wordStatsOpen"
          class="rte-wordstats-panel"
          v-rte-float="'wordStats'"
          @mousedown.prevent
          @mouseenter="rte.onToolMenuEnter('wordStats')"
          @mouseleave="rte.onToolMenuLeave($event, 'wordStats', () => (rte.wordStatsOpen = false))"
        >
          <RteWordStatsPanel v-bind="wordStatsPanelProps" @close="rte.wordStatsOpen = false" />
        </div>
      </Teleport>
      <Teleport to="body">
        <div data-rte-own
          v-if="!rte.expanded && rte.shortcutsOpen"
          class="rte-shortcuts-panel"
          v-rte-float="'shortcuts'"
          role="dialog"
          aria-label="快捷键说明"
          tabindex="-1"
          @mousedown.prevent
          @mouseenter="rte.onToolMenuEnter('shortcuts')"
          @mouseleave="rte.onToolMenuLeave($event, 'shortcuts', () => (rte.shortcutsOpen = false))"
        >
          <div data-rte-own class="rte-shortcuts-title">快捷键速查</div>
          <input data-rte-own
            v-model="rte.shortcutQuery"
            class="rte-shortcuts-search"
            type="search"
            autocomplete="off"
            spellcheck="false"
            placeholder="搜索，例如 bold、引用、tab"
            :title="toolbarActionTitle('shortcut-find')"
            aria-label="搜索快捷键"
            @mousedown.stop
            @keydown.stop
          />
          <div data-rte-own v-if="!rte.filteredShortcutGroups.length" class="rte-shortcuts-empty">没有匹配的快捷键</div>
          <div data-rte-own
            v-for="g in rte.filteredShortcutGroups"
            :key="'c-scg-' + g.title"
            class="rte-shortcuts-group"
          >
            <div data-rte-own class="rte-shortcuts-group-title">{{ g.title }}</div>
            <div data-rte-own
              v-for="(it, i) in g.items"
              :key="'c-sci-' + g.title + '-' + i"
              class="rte-shortcuts-row"
            >
              <kbd data-rte-own class="rte-kbd">{{ it.keys }}</kbd>
              <span data-rte-own>{{ it.desc }}</span>
            </div>
          </div>
        </div>
      </Teleport>

      <!-- 分组内的按钮显隐与顺序（右键分组打开） -->
      <Teleport to="body">
        <div data-rte-own
          v-if="rte.toolbarGroupButtonsOpen"
          class="rte-menu rte-float-menu rte-group-buttons-menu"
          v-rte-float="'toolbarGroupButtons'"
          role="menu"
          aria-label="组内按钮"
          @mousedown.prevent
        >
          <div data-rte-own class="rte-menu-section-label rte-group-buttons-head">
            <span>
              {{ groupButtonLabel }} · 个性化设置
            </span>
            <span class="rte-group-buttons-count">
              显示 {{ groupButtonVisibleCount }} / {{ groupButtonEntries.length }}
            </span>
          </div>
          <div data-rte-own class="rte-group-button-list">
            <div
              data-rte-own
              v-for="entry in groupButtonEntries"
              :key="'gb-' + entry.key"
              class="rte-group-button-row"
              :class="{ 'is-off': entry.hidden }"
            >
              <label data-rte-own class="rte-group-button-check">
                <input
                  data-rte-own
                  type="checkbox"
                  :checked="!entry.hidden"
                  :aria-label="'显示' + entry.label"
                  @change="rte.toggleToolbarGroupButton(rte.toolbarGroupButtonsGroupId, entry.key)"
                />
                <span data-rte-own>{{ entry.label }}</span>
              </label>
              <div
                data-rte-own
                class="rte-group-button-ops"
                tabindex="0"
                role="group"
                :aria-label="entry.label + ' 顺序调整'"
                @keydown="onGroupButtonKeydown($event, entry)"
              >
                <button
                  data-rte-own
                  type="button"
                  class="rte-group-button-move"
                  :disabled="!entry.canMoveUp"
                  :aria-label="'把' + entry.label + '置顶'"
                  :title="'把' + entry.label + '置顶'"
                  @click="moveGroupButtonToEdge(entry, 'top')"
                >
                  <svg viewBox="0 0 16 16" aria-hidden="true">
                    <path d="M8 3.2v9.6M8 3.2 4.6 6.6M8 3.2l3.4 3.4M3.4 12.8h9.2" />
                  </svg>
                </button>
                <button
                  data-rte-own
                  type="button"
                  class="rte-group-button-move"
                  :disabled="!entry.canMoveUp"
                  :aria-label="'把' + entry.label + '上移一位'"
                  :title="'把' + entry.label + '上移一位'"
                  @click="moveGroupButtonBy(entry, -1)"
                >
                  <svg viewBox="0 0 16 16" aria-hidden="true">
                    <path d="M8 12.8V3.2M8 12.8 4.6 9.4M8 12.8l3.4-3.4" />
                  </svg>
                </button>
                <button
                  data-rte-own
                  type="button"
                  class="rte-group-button-move"
                  :disabled="!entry.canMoveDown"
                  :aria-label="'把' + entry.label + '下移一位'"
                  :title="'把' + entry.label + '下移一位'"
                  @click="moveGroupButtonBy(entry, 1)"
                >
                  <svg viewBox="0 0 16 16" aria-hidden="true">
                    <path d="M8 3.2v9.6M8 12.8 4.6 9.4M8 12.8l3.4-3.4" />
                  </svg>
                </button>
                <button
                  data-rte-own
                  type="button"
                  class="rte-group-button-move"
                  :disabled="!entry.canMoveDown"
                  :aria-label="'把' + entry.label + '置底'"
                  :title="'把' + entry.label + '置底'"
                  @click="moveGroupButtonToEdge(entry, 'bottom')"
                >
                  <svg viewBox="0 0 16 16" aria-hidden="true">
                    <path d="M8 12.8V3.2M8 12.8l3.4-3.4M8 12.8 4.6 9.4M3.4 3.2h9.2" />
                  </svg>
                </button>
              </div>
            </div>
          </div>
          <div data-rte-own class="rte-menu-sep" aria-hidden="true" />
          <button data-rte-own type="button" :title="toolbarActionTitle('group-restore')" @click="rte.restoreToolbarGroupButtons(rte.toolbarGroupButtonsGroupId)">恢复本组默认</button>
          <button data-rte-own type="button" :title="toolbarActionTitle('group-done')" @click="rte.closeToolbarGroupButtons()">完成</button>
        </div>
      </Teleport>

      </div>

      <!-- 导出菜单会在任务开始后关闭；独立状态条保证长任务仍能查看进度并取消。 -->
      <Teleport to="body">
        <div
          v-if="rte.exportBusy && (rte.exportStatus === 'running' || rte.exportStatus === 'cancelling')"
          class="rte-export-progress"
          role="status"
          aria-live="polite"
          data-rte-own
        >
          <div class="rte-export-progress__head" data-rte-own>
            <span data-rte-own>{{ rte.exportStatus === 'cancelling' ? '正在取消…' : exportPhaseLabel() }}</span>
            <span data-rte-own>{{ rte.exportProgress }}%</span>
          </div>
          <progress
            class="rte-export-progress__bar"
            :value="rte.exportProgress"
            max="100"
            :aria-label="exportPhaseLabel()"
            data-rte-own
          />
          <button
            type="button"
            class="rte-export-progress__cancel"
            :disabled="rte.exportStatus === 'cancelling'"
            @click="rte.cancelExport"
            data-rte-own
          >取消导出</button>
        </div>
      </Teleport>
      <Teleport to="body">
        <div
          v-if="tgTip"
          data-rte-own
          class="rte-tip"
          :class="{ 'is-right': tgTip.align === 'right' }"
          :style="{ left: tgTip.x + 'px', top: tgTip.y + 'px' }"
          role="tooltip"
        >{{ tgTip.text }}</div>
      </Teleport>
      <Teleport to="body">
        <div
          v-if="ribbonHint"
          data-rte-own
          class="rte-tip rte-ribbon-hint"
          :style="{ left: ribbonHint.left + 'px', top: ribbonHint.top + 'px' }"
          role="tooltip"
        >
          <strong class="rte-ribbon-hint__title">{{ ribbonHint.title }}</strong>
          <span class="rte-ribbon-hint__desc">{{ ribbonHint.desc }}</span>
        </div>
      </Teleport>
    </div>
</template>
