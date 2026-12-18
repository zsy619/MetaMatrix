<script setup lang="ts">
import { inject, onBeforeUnmount, onMounted, ref } from 'vue'
import { BubbleMenu } from '@tiptap/vue-3/menus'
import { posToDOMRect } from '@tiptap/core'
import { PluginKey } from '@tiptap/pm/state'
import { RTE_BINDINGS } from './bindings'
import { useParentScopeStamp } from './inheritScope'
import { BLOCK_MENU } from './rteBlockMenu'
import { alignChoiceTitle, blockMenuTitle } from '../../utils/rteToolbarOptimize'
import { computeBubblePlacement } from '../../utils/rteBubblePlacement'
import { createRafScheduler } from '../../utils/rteRafSchedule'
import RteColorBoard from './RteColorBoard.vue'

/**
 * 选区浮动工具条（气泡）。
 *
 * - 选中文字后浮在选区上方，不遮挡选区；贴近视口边缘时由 floating-ui 自动翻转；
 * - 空选区、代码块、图表块内不出现（判定见 composables/useSelectionBubble.ts）；
 * - 命令全部复用工具栏已有的 applyFontSize / applyFontFamily / toggleBold /
 *   applyTextColor / applyHighlightColor / clearFormat / insertLink / setAlign 等，
 *   跨段落选区时命令作用于选区覆盖的全部段落。
 */
const injected = inject(RTE_BINDINGS)
if (!injected) throw new Error('RteSelectionBubble 必须放在 RichTextEditor 里')
// 单独取一个非空别名：inject 的可空类型在闭包里会被重新判空（TS18048）。
const rte = injected
useParentScopeStamp()

type PanelKind = 'block' | 'font' | 'size' | 'align' | 'more' | null

/** 气泡插件键：用于滚动时主动重算位置（内容滚动容器不是 window）。 */
const bubblePluginKey = new PluginKey('rteSelectionBubble')

/**
 * 浮条定位选项。
 *
 * 位置完全由 referencedVirtualElement 给出（见 computeBubblePlacement）：
 * - placement 用 bottom-start，把参考矩形的下沿当作浮条上沿；
 * - offset 0 / flip false / shift false：不讓 floating-ui 再做二次偏移，
 *   避免我们的避让结果被推翻。
 * - strategy fixed + 挂到 body：不受正文滚动容器（overflow:auto）的裁剪，
 *   下拉面板可以溢出正文区，不会被切掉。
 */
const bubbleOptions = {
  placement: 'bottom-start' as const,
  offset: 0,
  flip: false,
  shift: false,
  strategy: 'fixed' as const,
}

/** 每个实例一个标记，便于在 body 里找回自己的浮条元素。 */
let bubbleSeq = 0
const bubbleId = `rte-bubble-${++bubbleSeq}`

/** 浮条挂到 body，避免被正文滚动容器裁剪。 */
function bubbleAppendTarget(): HTMLElement {
  return document.body
}

/** 真正的滚动容器（.rte-canvas）：浮条要跟着正文滚动实时重算。 */
let scrollHost: HTMLElement | null = null
const bubbleScrollRaf = createRafScheduler()

function resolveScrollHost(): HTMLElement | null {
  const dom = rte.editor?.view?.dom as HTMLElement | undefined
  if (!dom) return null
  return dom.closest('.rte-canvas') as HTMLElement | null
}

/** 浮条根元素（TipTap 会把它挂到 .rte-body 下）。 */
function bubbleElement(): HTMLElement | null {
  if (typeof document === 'undefined') return null
  return document.querySelector<HTMLElement>(`[data-rte-bubble="${bubbleId}"]`)
}

/** 滚动时按帧重算位置（与飞书文档一致：跟手，不按 60ms 节流抖动）。 */
function repositionBubbleNow() {
  const editor = rte.editor
  if (!editor || editor.isDestroyed) return
  const view = editor.view
  const { from, to } = view.state.selection
  if (from !== to) {
    const host = resolveScrollHost()
    const hostRect = host?.getBoundingClientRect()
    if (hostRect) {
      let selRect: DOMRect
      try {
        selRect = posToDOMRect(view, from, to)
      } catch {
        selRect = null as unknown as DOMRect
      }
      // 选区被滚出正文可视区时直接收起浮条，避免它孤零零挂在边缘。
      // 画布可能比窗口高，外层页面滚动时选区会离开窗口或被吸顶工具栏盖住。
      // 只拿画布盒子判断会漏掉这两种情况，浮条就会停在工具栏下沿不收起。
      const toolbar = document.querySelector('.rte-toolbar')
      const toolbarBottom = toolbar ? toolbar.getBoundingClientRect().bottom : 0
      const visibleTop = Math.max(hostRect.top, 0, toolbarBottom)
      const visibleBottom = Math.min(hostRect.bottom, window.innerHeight)
      if (selRect && (selRect.bottom <= visibleTop || selRect.top >= visibleBottom)) {
        view.dispatch(view.state.tr.setMeta(bubblePluginKey, 'hide'))
        return
      }
    }
    // hide 会把浮条从 DOM 拿掉；选区滚回可视区后要主动 show，否则要重新选一次才出现。
    if (!bubbleElement()) {
      view.dispatch(view.state.tr.setMeta(bubblePluginKey, 'show'))
      return
    }
  }
  view.dispatch(view.state.tr.setMeta(bubblePluginKey, 'updatePosition'))
}

function requestReposition() {
  bubbleScrollRaf.schedule(repositionBubbleNow)
}

function syncScrollHost() {
  const host = resolveScrollHost()
  if (host === scrollHost) return
  scrollHost?.removeEventListener('scroll', requestReposition)
  window.removeEventListener('scroll', requestReposition, true)
  scrollHost = host
  scrollHost?.addEventListener('scroll', requestReposition, { passive: true })
  // 预览页或外层页面滚动时，.rte-canvas 自己不一定滚。捕获阶段听 window，浮条才能跟着选区走。
  window.addEventListener('scroll', requestReposition, { passive: true, capture: true })
}

/**
 * 选区浮条的参考矩形。
 *
 * 规则（见 utils/rteBubblePlacement.ts）：
 * - 上方放得下就放上方，被吸顶工具栏挡住时翻到下方；
 * - 横向夹在正文可视区（.rte-canvas）内，绝不压到右侧大纲面板；
 * - 纵向夹在工具栏下沿与正文区底边之间。
 */
function referencedVirtualElement() {
  const editor = rte.editor
  if (!editor || editor.isDestroyed) return null
  const view = editor.view
  const { from, to } = view.state.selection
  if (from === to) return null

  syncScrollHost()

  let selRect: DOMRect
  try {
    selRect = posToDOMRect(view, from, to)
  } catch {
    return null
  }

  const host = resolveScrollHost()
  const hostRect = host?.getBoundingClientRect()
  const root = view.dom.closest('.rte-root') as HTMLElement | null
  const toolbar = root?.querySelector('.rte-toolbar') as HTMLElement | null
  const ceiling = toolbar ? toolbar.getBoundingClientRect().bottom : 0

  const viewportWidth = typeof window === 'undefined' ? 1920 : window.innerWidth
  const viewportHeight = typeof window === 'undefined' ? 1080 : window.innerHeight
  const boundsWidth = hostRect ? hostRect.width : viewportWidth

  const el = bubbleElement()
  if (el) {
    // 浮条宽度不得超过正文可视区，否则右侧会被大纲面板压住。
    const maxWidth = Math.max(240, Math.floor(boundsWidth) - 16)
    if (el.style.getPropertyValue('--rte-bubble-max-w') !== `${maxWidth}px`) {
      el.style.setProperty('--rte-bubble-max-w', `${maxWidth}px`)
    }
  }
  const box = el?.getBoundingClientRect()
  const width = box?.width || 0
  const height = box?.height || 0
  if (!width || !height) return null

  const bounds = hostRect
    ? {
        top: hostRect.top,
        bottom: hostRect.bottom,
        left: hostRect.left,
        right: hostRect.right,
      }
    : { top: 0, bottom: viewportHeight, left: 0, right: viewportWidth }

  const place = computeBubblePlacement({
    selection: {
      top: selRect.top,
      bottom: selRect.bottom,
      left: selRect.left,
      right: selRect.right,
    },
    bubble: { width, height },
    bounds,
    ceiling,
  })

  // placement=bottom-start：参考矩形的下沿即浮条上沿。
  const rect = new DOMRect(place.left, place.top - height, width, height)
  return {
    getBoundingClientRect: () => rect,
    getClientRects: () => [rect],
  }
}

onMounted(() => {
  syncScrollHost()
})

onBeforeUnmount(() => {
  scrollHost?.removeEventListener('scroll', requestReposition)
  window.removeEventListener('scroll', requestReposition, true)
  scrollHost = null
  bubbleScrollRaf.cancel()
})

/** 工具条里展开的下拉面板（字体 / 字号 / 对齐）。 */
const panel = ref<PanelKind>(null)
/** 面板朝上展开（工具条贴近视口底部时避免溢出）。 */
const panelUp = ref(false)
/** 工具条根元素：用来判断面板朝上还是朝下。 */
const barEl = ref<HTMLElement | null>(null)

/** 面板展开方向：哪边空间更大就朝哪边，高度不超过那一边，避免字号列表伸出窗口。 */
function resolvePanelUp(): boolean {
  const el = barEl.value
  if (!el || typeof window === 'undefined') return false
  const rect = el.getBoundingClientRect()
  const below = window.innerHeight - rect.bottom - 12
  const above = rect.top - 12
  const up = above > below
  const room = Math.max(0, Math.floor(up ? above : below))
  const space = Math.min(360, Math.max(120, room))
  el.style.setProperty('--rte-bubble-panel-max', `${space}px`)
  return up
}

function togglePanel(kind: PanelKind) {
  if (panel.value === kind) {
    panel.value = null
    return
  }
  panelUp.value = resolvePanelUp()
  panel.value = kind
  rte.bubbleSwatch = null
  rte.bubbleRewrite = null
}

type HoverKind =
  | 'block'
  | 'font'
  | 'size'
  | 'align'
  | 'more'
  | 'text'
  | 'highlight'
  | 'rewrite'
let hoverTarget: HoverKind | null = null
let hoverTimer: ReturnType<typeof setTimeout> | null = null

function clearHoverTimer() {
  if (hoverTimer != null) {
    clearTimeout(hoverTimer)
    hoverTimer = null
  }
}

function hoverIsOpen(kind: HoverKind): boolean {
  if (kind === 'text' || kind === 'highlight') return rte.bubbleSwatch === kind
  if (kind === 'rewrite') return rte.bubbleRewrite === 'rewrite'
  return panel.value === kind
}

function hoverAnyOpen(): boolean {
  return panel.value != null || rte.bubbleSwatch != null || rte.bubbleRewrite != null
}

function showHover(kind: HoverKind) {
  if (kind !== 'block') blockSubId.value = null
  panelUp.value = resolvePanelUp()
  if (kind === 'text' || kind === 'highlight') {
    panel.value = null
    rte.bubbleRewrite = null
    rte.bubbleSwatch = kind
    return
  }
  if (kind === 'rewrite') {
    panel.value = null
    rte.bubbleSwatch = null
    rte.bubbleRewrite = 'rewrite'
    return
  }
  rte.bubbleSwatch = null
  rte.bubbleRewrite = null
  panel.value = kind
}

/** 鼠标经过带下级的按钮时展开；已有菜单时立刻切换，避免扫过时连闪。 */
function hoverEnter(kind: HoverKind) {
  hoverTarget = kind
  clearHoverTimer()
  if (hoverIsOpen(kind)) return
  const delay = hoverAnyOpen() ? 0 : 90
  hoverTimer = setTimeout(() => {
    hoverTimer = null
    if (hoverTarget === kind) showHover(kind)
  }, delay)
}

function hoverLeave() {
  hoverTarget = null
  clearHoverTimer()
  hoverTimer = setTimeout(() => {
    hoverTimer = null
    if (hoverTarget != null) return
    panel.value = null
    rte.bubbleSwatch = null
    rte.bubbleRewrite = null
  }, 180)
}

onBeforeUnmount(clearHoverTimer)

/** 选区条正文菜单当前展开的下级。 */
const blockSubId = ref<string | null>(null)
const blockSubFlip = ref(false)

function currentBlockLabel(): string {
  return rte.currentParaStyleLabel || '正文'
}

function openBlockSub(id: string, event: MouseEvent) {
  const item = BLOCK_MENU.find((row) => row.id === id)
  blockSubId.value = item?.children ? id : null
  const row = event.currentTarget
  if (row instanceof HTMLElement) {
    const rect = row.getBoundingClientRect()
    blockSubFlip.value = rect.right + 188 > window.innerWidth
  }
}

function closePanel() {
  panel.value = null
  blockSubId.value = null
}

/** 颜色面板和段落菜单同时只开一个。 */
function toggleSwatch(kind: 'text' | 'highlight') {
  panelUp.value = resolvePanelUp()
  panel.value = null
  rte.bubbleRewrite = null
  rte.bubbleSwatch = rte.bubbleSwatch === kind ? null : kind
}

/** 选中项的字体名（用于按钮上的回显）。 */
function currentFontLabel(): string {
  const value = rte.currentFontFamily?.() || ''
  if (!value) return '字体'
  const hit = (rte.FONT_FAMILY_OPTIONS || []).find(
    (opt: { value: string }) => opt.value === value,
  )
  return hit?.label || '字体'
}

/** 文内改写菜单：点击开合，展开方向随上下可用空间。 */
function toggleRewrite() {
  if (rte.bubbleRewrite === 'rewrite') {
    rte.bubbleRewrite = null
    return
  }
  panelUp.value = resolvePanelUp()
  rte.bubbleRewrite = 'rewrite'
}

/** 选中项的字号（用于按钮上的回显）。 */
function currentSizeLabel(): string {
  const value = rte.currentFontSize?.() || ''
  if (!value) return '字号'
  const hit = (rte.FONT_SIZE_OPTIONS || []).find(
    (opt: { value: string }) => opt.value === value,
  )
  return hit?.label || value
}

/** 对齐按钮上的回显。 */
function currentAlignLabel(): string {
  if (rte.isActive?.({ textAlign: 'center' })) return '居中'
  if (rte.isActive?.({ textAlign: 'right' })) return '右对齐'
  if (rte.isActive?.({ textAlign: 'justify' })) return '两端对齐'
  return '对齐'
}

/** 选一段之后应用命令（保持选区，不丢焦点）。 */
function run(action: () => void) {
  closePanel()
  action()
}
</script>

<template>
  <BubbleMenu
    v-if="rte.editor"
    :editor="rte.editor"
    :plugin-key="bubblePluginKey"
    :should-show="rte.selectionBubbleShouldShow"
    :update-delay="80"
    :options="bubbleOptions"
    :append-to="bubbleAppendTarget"
    :get-referenced-virtual-element="referencedVirtualElement"
    :data-rte-bubble="bubbleId"
    class="rte-bubble rte-selection-bubble"
    role="toolbar"
    aria-label="选区格式"
  >
    <div ref="barEl" class="rte-bubble-bar" data-rte-own @mousedown.prevent>
      <!-- 正文 / 标题（飞书选区条第一项） -->
      <span class="rte-bubble-slot" data-rte-own @mouseenter="hoverEnter('block')" @mouseleave="hoverLeave">
        <button
          data-rte-own
          type="button"
          class="rte-bubble-btn rte-bubble-btn-wide rte-bubble-btn-menu"
          :class="{ active: panel === 'block' }"
          :title="'段落样式：' + currentBlockLabel()"
          aria-label="段落样式"
          :aria-expanded="panel === 'block'"
          @click.stop="togglePanel('block')"
        >
          <span data-rte-own class="rte-bubble-label">{{ currentBlockLabel() }}</span>
        </button>
        <div
          v-if="panel === 'block'"
          class="rte-bubble-panel rte-bubble-panel-block"
          :class="{ 'is-up': panelUp }"
          role="listbox"
          aria-label="段落样式"
          data-rte-own
          @mouseenter="hoverEnter('block')"
        >
          <template v-for="item in BLOCK_MENU" :key="'bb-' + item.id">
            <div v-if="item.splitBefore" data-rte-own class="rte-bubble-panel-sep" aria-hidden="true"></div>
            <div
              data-rte-own
              class="rte-bubble-panel-row"
              :class="{ 'is-sub-left': blockSubFlip }"
              @mouseenter="openBlockSub(item.id, $event)"
            >
              <button
                data-rte-own
                type="button"
                role="option"
                class="rte-bubble-panel-item"
                :class="{ active: rte.isBlockMenuActive(item.id) }"
                :aria-selected="rte.isBlockMenuActive(item.id)"
                :aria-haspopup="item.children ? 'menu' : undefined"
                :aria-expanded="item.children ? blockSubId === item.id : undefined"
                :title="blockMenuTitle(item.id) || undefined"
                @click.stop="item.children && item.action.type === 'submenu' ? (blockSubId = item.id) : run(() => rte.applyBlockMenu(item.id))"
              >
                <span data-rte-own class="rte-bubble-mark">{{ item.mark }}</span>
                <span data-rte-own>{{ item.label }}</span>
                <span v-if="item.children" data-rte-own class="rte-bubble-sub-caret" aria-hidden="true">›</span>
              </button>
              <div
                v-if="item.children && blockSubId === item.id"
                data-rte-own
                class="rte-bubble-sub"
                role="listbox"
                :aria-label="item.label"
              >
                <button
                  v-for="child in item.children"
                  :key="'bb-' + child.id"
                  data-rte-own
                  type="button"
                  role="option"
                  class="rte-bubble-panel-item"
                  :class="{ active: rte.isBlockMenuActive(child.id) }"
                  :aria-selected="rte.isBlockMenuActive(child.id)"
                  :title="blockMenuTitle(child.id) || undefined"
                  @click.stop="run(() => rte.applyBlockMenu(child.id))"
                >
                  <span data-rte-own class="rte-bubble-mark">{{ child.mark }}</span>
                  <span data-rte-own>{{ child.label }}</span>
                </button>
              </div>
            </div>
          </template>
        </div>
      </span>

      <span data-rte-own class="rte-bubble-sep" aria-hidden="true"></span>

      <!-- 字体 -->
      <span class="rte-bubble-slot" data-rte-own @mouseenter="hoverEnter('font')" @mouseleave="hoverLeave">
        <button
          data-rte-own
          type="button"
          class="rte-bubble-btn rte-bubble-btn-wide rte-bubble-btn-menu"
          :class="{ active: panel === 'font' }"
          :title="'字体：' + currentFontLabel()"
          aria-label="字体"
          :aria-expanded="panel === 'font'"
          @click.stop="togglePanel('font')"
        >
          <span data-rte-own class="rte-bubble-label">{{ currentFontLabel() }}</span>
        </button>
        <div
          v-if="panel === 'font'"
          class="rte-bubble-panel rte-bubble-panel-font"
          :class="{ 'is-up': panelUp }"
          role="listbox"
          aria-label="字体"
          data-rte-own
          @mouseenter="hoverEnter('font')"
        >
          <button
            v-for="opt in rte.FONT_FAMILY_OPTIONS"
            :key="'bff-' + (opt.value || 'default')"
            data-rte-own
            type="button"
            role="option"
            class="rte-bubble-panel-item"
            :class="{ active: (opt.value || '') === (rte.currentFontFamily() || '') }"
            :style="opt.value ? { fontFamily: opt.value } : undefined"
            :aria-selected="(opt.value || '') === (rte.currentFontFamily() || '')"
            @click.stop="run(() => rte.applyFontFamily(opt.value))"
          >
            {{ opt.label }}
          </button>
        </div>
      </span>

      <!-- 字号 -->
      <span class="rte-bubble-slot" data-rte-own @mouseenter="hoverEnter('size')" @mouseleave="hoverLeave">
        <button
          data-rte-own
          type="button"
          class="rte-bubble-btn rte-bubble-btn-wide rte-bubble-btn-menu"
          :class="{ active: panel === 'size' }"
          :title="'字号：' + currentSizeLabel()"
          aria-label="字号"
          :aria-expanded="panel === 'size'"
          @click.stop="togglePanel('size')"
        >
          <span data-rte-own class="rte-bubble-label">{{ currentSizeLabel() }}</span>
        </button>
        <div
          v-if="panel === 'size'"
          class="rte-bubble-panel rte-bubble-panel-size rte-font-size-menu"
          :class="{ 'is-up': panelUp }"
          role="listbox"
          aria-label="字号"
          data-rte-own
          @mouseenter="hoverEnter('size')"
        >
          <input
            data-rte-own
            class="rte-font-size-entry"
            type="text"
            placeholder="小四 或 12"
            title="输入小四或 12，按 Enter 应用"
            aria-label="输入字号，按 Enter 应用"
            @mousedown.stop
            @keydown.enter.prevent="run(() => rte.applyFontSize(($event.target as HTMLInputElement).value))"
          />
          <button
            v-for="opt in rte.recentFontSizeOptions"
            :key="'bfs-recent-' + opt.label"
            data-rte-own
            type="button"
            role="option"
            class="rte-bubble-panel-item"
            :class="{ active: (opt.value || '') === (rte.currentFontSize() || '') }"
            :aria-selected="(opt.value || '') === (rte.currentFontSize() || '')"
            @click.stop="run(() => rte.applyFontSize(opt.value))"
          >
            {{ opt.label }}
          </button>
          <button
            v-for="opt in rte.FONT_SIZE_OPTIONS"
            :key="'bfs-' + opt.label"
            data-rte-own
            type="button"
            role="option"
            class="rte-bubble-panel-item"
            :class="{ active: (opt.value || '') === (rte.currentFontSize() || '') }"
            :aria-selected="(opt.value || '') === (rte.currentFontSize() || '')"
            @click.stop="run(() => rte.applyFontSize(opt.value))"
          >
            {{ opt.label }}
          </button>
        </div>
      </span>

      <span data-rte-own class="rte-bubble-sep" aria-hidden="true"></span>

      <!-- 加粗 / 斜体 / 下划线 / 删除线 -->
      <button
        data-rte-own
        type="button"
        class="rte-bubble-btn"
        :class="{ active: rte.isActive('bold') }"
        title="加粗 (Ctrl/⌘+B)"
        aria-label="加粗"
        :aria-pressed="rte.isActive('bold')"
        @click="rte.toggleBold"
      >
        <component data-rte-own :is="rte.toolIcon('bold')" class="rte-ep-icon" />
      </button>
      <button
        data-rte-own
        type="button"
        class="rte-bubble-btn"
        :class="{ active: rte.isActive('italic') }"
        title="斜体 (Ctrl/⌘+I)"
        aria-label="斜体"
        :aria-pressed="rte.isActive('italic')"
        @mousedown.prevent
        @click="rte.toggleItalic"
      >
        <component data-rte-own :is="rte.toolIcon('italic')" class="rte-ep-icon" />
      </button>
      <button
        data-rte-own
        type="button"
        class="rte-bubble-btn"
        :class="{ active: rte.isActive('underline') }"
        title="下划线 (Ctrl/⌘+U)"
        aria-label="下划线"
        :aria-pressed="rte.isActive('underline')"
        @click="rte.toggleUnderline"
      >
        <component data-rte-own :is="rte.toolIcon('underline')" class="rte-ep-icon" />
      </button>
      <button
        data-rte-own
        type="button"
        class="rte-bubble-btn"
        :class="{ active: rte.isActive('strike') }"
        title="删除线 (Ctrl/⌘+Shift+X)"
        aria-label="删除线"
        :aria-pressed="rte.isActive('strike')"
        @click="rte.toggleStrike"
      >
        <component data-rte-own :is="rte.toolIcon('strike')" class="rte-ep-icon" />
      </button>
      <button
        data-rte-own
        type="button"
        class="rte-bubble-btn"
        :class="{ active: rte.isActive('code') }"
        title="用等宽字标出这一小段 (Ctrl/⌘+E)"
        aria-label="行内代码"
        :aria-pressed="rte.isActive('code')"
        @mousedown.prevent
        @click="rte.toggleCode"
      >
        <component data-rte-own :is="rte.toolIcon('codeInline')" class="rte-ep-icon" />
      </button>

      <span data-rte-own class="rte-bubble-sep" aria-hidden="true"></span>

      <!-- 文字颜色 -->
      <span class="rte-bubble-slot" data-rte-own @mouseenter="hoverEnter('text')" @mouseleave="hoverLeave">
        <button
          data-rte-own
          type="button"
          class="rte-bubble-btn"
          :class="{ active: rte.bubbleSwatch === 'text' || !!rte.currentTextColor() }"
          title="设置选中文字的颜色"
          aria-label="文字颜色"
          :aria-expanded="rte.bubbleSwatch === 'text'"
          @click.stop="toggleSwatch('text')"
        >
          <span
            data-rte-own
            class="rte-bubble-a"
            :style="{ borderBottomColor: rte.currentTextColor() || 'currentColor' }"
            >A</span
          >
        </button>
        <RteColorBoard
          v-if="rte.bubbleSwatch === 'text'"
          kind="text"
          class="rte-bubble-swatches"
          :class="{ 'is-up': panelUp }"
          role="dialog"
          aria-label="文字颜色"
          @mouseenter="hoverEnter('text')"
          @picked="rte.bubbleSwatch = null"
        />
      </span>

      <!-- 背景高亮 -->
      <span class="rte-bubble-slot" data-rte-own @mouseenter="hoverEnter('highlight')" @mouseleave="hoverLeave">
        <button
          data-rte-own
          type="button"
          class="rte-bubble-btn"
          :class="{ active: rte.bubbleSwatch === 'highlight' || rte.isActive('highlight') }"
          title="给选中文字加底色，再点一次可取消"
          aria-label="高亮颜色"
          :aria-pressed="rte.isActive('highlight')"
          :aria-expanded="rte.bubbleSwatch === 'highlight'"
          @click.stop="toggleSwatch('highlight')"
        >
          <component data-rte-own :is="rte.toolIcon('highlight')" class="rte-ep-icon" />
        </button>
        <RteColorBoard
          v-if="rte.bubbleSwatch === 'highlight'"
          kind="highlight"
          class="rte-bubble-swatches"
          :class="{ 'is-up': panelUp }"
          role="dialog"
          aria-label="高亮颜色"
          @mouseenter="hoverEnter('highlight')"
          @picked="rte.bubbleSwatch = null"
        />
      </span>

      <!-- 清除格式 -->
      <button
        data-rte-own
        type="button"
        class="rte-bubble-btn"
        title="去掉选中文字的加粗、颜色等格式"
        aria-label="清除格式"
        @click="rte.clearFormat"
      >
        <component data-rte-own :is="rte.toolIcon('clear')" class="rte-ep-icon" />
      </button>

      <!-- 链接 -->
      <button
        data-rte-own
        type="button"
        class="rte-bubble-btn"
        :class="{ active: rte.isActive('link') }"
        :title="rte.isActive('link') ? '编辑链接 (Ctrl/⌘+K)' : '插入链接 (Ctrl/⌘+K)'"
        :aria-label="rte.isActive('link') ? '编辑链接' : '插入链接'"
        :aria-pressed="rte.isActive('link')"
        @click="rte.insertLink"
      >
        <component data-rte-own :is="rte.toolIcon('link')" class="rte-ep-icon" />
      </button>

      <!-- 对齐 -->
      <span class="rte-bubble-slot" data-rte-own @mouseenter="hoverEnter('align')" @mouseleave="hoverLeave">
        <button
          data-rte-own
          type="button"
          class="rte-bubble-btn rte-bubble-btn-wide rte-bubble-btn-menu"
          :class="{
            active:
              panel === 'align' ||
              rte.isActive({ textAlign: 'center' }) ||
              rte.isActive({ textAlign: 'right' }) ||
              rte.isActive({ textAlign: 'justify' }),
          }"
          :title="'对齐：' + currentAlignLabel()"
          aria-label="对齐"
          :aria-expanded="panel === 'align'"
          @click.stop="togglePanel('align')"
        >
          <component data-rte-own :is="rte.toolIcon('align')" class="rte-ep-icon" />
        </button>
        <div
          v-if="panel === 'align'"
          class="rte-bubble-panel rte-bubble-panel-align"
          :class="{ 'is-up': panelUp }"
          role="menu"
          aria-label="对齐"
          data-rte-own
          @mouseenter="hoverEnter('align')"
        >
          <button
            data-rte-own
            type="button"
            role="menuitem"
            class="rte-bubble-panel-item"
            :class="{ active: rte.isActive({ textAlign: 'left' }) }"
            :title="alignChoiceTitle('left')"
            @click.stop="run(() => rte.setAlign('left'))"
          >
            左对齐
          </button>
          <button
            data-rte-own
            type="button"
            role="menuitem"
            class="rte-bubble-panel-item"
            :class="{ active: rte.isActive({ textAlign: 'center' }) }"
            :title="alignChoiceTitle('center')"
            @click.stop="run(() => rte.setAlign('center'))"
          >
            居中
          </button>
          <button
            data-rte-own
            type="button"
            role="menuitem"
            class="rte-bubble-panel-item"
            :class="{ active: rte.isActive({ textAlign: 'right' }) }"
            :title="alignChoiceTitle('right')"
            @click.stop="run(() => rte.setAlign('right'))"
          >
            右对齐
          </button>
          <button
            data-rte-own
            type="button"
            role="menuitem"
            class="rte-bubble-panel-item"
            :class="{ active: rte.isActive({ textAlign: 'justify' }) }"
            :title="alignChoiceTitle('justify')"
            @click.stop="run(() => rte.setAlign('justify'))"
          >
            两端对齐
          </button>
        </div>
      </span>

      <span data-rte-own class="rte-bubble-sep" aria-hidden="true"></span>

      <!-- 文内改写 -->
      <span class="rte-bubble-slot" data-rte-own @mouseenter="hoverEnter('rewrite')" @mouseleave="hoverLeave">
        <button
          data-rte-own
          type="button"
          class="rte-bubble-btn"
          :class="{ active: rte.bubbleRewrite === 'rewrite' }"
          title="文内改写：只用选区和上文"
          aria-label="文内改写"
          :aria-expanded="rte.bubbleRewrite === 'rewrite'"
          @click.stop="toggleRewrite"
        >
          <component data-rte-own :is="rte.toolIcon('magic')" class="rte-ep-icon" />
        </button>
        <div
          v-if="rte.bubbleRewrite === 'rewrite'"
          class="rte-bubble-swatches rte-bubble-rewrite"
          :class="{ 'is-up': panelUp }"
          role="menu"
          aria-label="文内改写"
          data-rte-own
          @mouseenter="hoverEnter('rewrite')"
        >
          <button
            v-for="mode in rte.INLINE_AI_MODES"
            :key="mode.id"
            data-rte-own
            type="button"
            role="menuitem"
            :title="mode.title"
            :disabled="rte.aiRewriteBusy"
            @click="rte.rewriteSelection(mode.id)"
          >
            {{ mode.label }}
          </button>
          <span
            v-if="rte.aiRewriteBusy"
            data-rte-own
            class="rte-bubble-rewrite-hint"
            role="status"
          >改写中…</span>
        </div>
      </span>

      <!-- 更多：列表 / 引用 / 评论 / 复制 / 转链接 / 转表格 / 链接操作 -->
      <span
        class="rte-bubble-slot"
        data-rte-own
        @mouseenter="hoverEnter('more')"
        @mouseleave="hoverLeave"
      >
        <button
          data-rte-own
          type="button"
          class="rte-bubble-btn rte-bubble-btn-menu"
          :class="{ active: panel === 'more' }"
          title="更多操作"
          aria-label="更多操作"
          :aria-expanded="panel === 'more'"
          @click.stop="togglePanel('more')"
        >
          <component data-rte-own :is="rte.toolIcon('more')" class="rte-ep-icon" />
        </button>
        <div
          v-if="panel === 'more'"
          class="rte-bubble-panel rte-bubble-panel-more"
          :class="{ 'is-up': panelUp }"
          role="menu"
          aria-label="更多操作"
          data-rte-own
          @mouseenter="hoverEnter('more')"
        >
          <button
            data-rte-own
            type="button"
            role="menuitem"
            class="rte-bubble-panel-item"
            :class="{ active: rte.isActive('bulletList') }"
            :aria-pressed="rte.isActive('bulletList')"
            @click.stop="run(() => rte.toggleBulletList)"
          >
            无序列表
          </button>
          <button
            data-rte-own
            type="button"
            role="menuitem"
            class="rte-bubble-panel-item"
            :class="{ active: rte.isActive('orderedList') }"
            :aria-pressed="rte.isActive('orderedList')"
            @click.stop="run(() => rte.toggleOrderedList)"
          >
            有序列表
          </button>
          <button
            data-rte-own
            type="button"
            role="menuitem"
            class="rte-bubble-panel-item"
            :class="{ active: rte.isActive('taskList') }"
            :aria-pressed="rte.isActive('taskList')"
            @click.stop="run(() => rte.toggleTaskList)"
          >
            任务列表
          </button>
          <button
            data-rte-own
            type="button"
            role="menuitem"
            class="rte-bubble-panel-item"
            :class="{ active: rte.isActive('blockquote') }"
            :aria-pressed="rte.isActive('blockquote')"
            @click.stop="run(() => rte.toggleBlockquote)"
          >
            引用
          </button>

          <div data-rte-own class="rte-bubble-panel-sep" aria-hidden="true"></div>

          <button
            data-rte-own
            type="button"
            role="menuitem"
            class="rte-bubble-panel-item"
            @click.stop="run(() => rte.beginComment)"
          >
            添加评论
          </button>
          <button
            data-rte-own
            type="button"
            role="menuitem"
            class="rte-bubble-panel-item"
            @click.stop="run(() => rte.copySelectedText)"
          >
            复制文字
          </button>
          <button
            data-rte-own
            type="button"
            role="menuitem"
            class="rte-bubble-panel-item"
            @click.stop="run(() => rte.selectionToLink)"
          >
            转为链接
          </button>
          <button
            data-rte-own
            type="button"
            role="menuitem"
            class="rte-bubble-panel-item"
            @click.stop="run(() => rte.selectionToTable)"
          >
            转为表格
          </button>

          <template v-if="rte.isActive('link')">
            <div data-rte-own class="rte-bubble-panel-sep" aria-hidden="true"></div>
            <button
              data-rte-own
              type="button"
              role="menuitem"
              class="rte-bubble-panel-item"
              @click.stop="run(() => rte.openCurrentLink)"
            >
              打开链接
            </button>
            <button
              data-rte-own
              type="button"
              role="menuitem"
              class="rte-bubble-panel-item"
              @click.stop="run(() => rte.copyCurrentLinkUrl)"
            >
              复制链接地址
            </button>
            <button
              data-rte-own
              type="button"
              role="menuitem"
              class="rte-bubble-panel-item is-danger"
              @click.stop="run(() => rte.unlinkSelection)"
            >
              取消链接
            </button>
          </template>
        </div>
      </span>
    </div>
  </BubbleMenu>
</template>
