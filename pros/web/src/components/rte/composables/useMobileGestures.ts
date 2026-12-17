/**
 * 移动端手势：长按选中块、双指缩放。
 *
 * 桌面端用「+」块手柄和工具栏缩放；窄屏上这两处都不好用，
 * 这里补上长按与双指两套手势：
 * - 长按正文里的块 → 选中该块并弹出块操作面板（复用块手柄的同一套面板）；
 * - 双指捏合 → 缩放正文，倍率取工具栏缩放档位里最接近的一档。
 *
 * 事件绑在正文容器上（`touchstart/touchmove/touchend`），
 * 长按与缩放都用 `passive: false`，否则浏览器会先滚动/整页缩放。
 */
import { onBeforeUnmount, watch, type Ref, type ShallowRef } from 'vue'
import type { Editor } from '@tiptap/core'
import {
  LONG_PRESS_MS,
  MOVE_TOLERANCE_PX,
  blockIndexAtPoint,
  movedBeyond,
  pinchZoom,
  type TouchPoint,
} from '../../../utils/rteMobileGestures'

export function useMobileGestures(deps: {
  editor: ShallowRef<Editor | undefined>
  /** 只有编辑态才响应长按；预览态不弹块菜单。 */
  viewMode: () => { value: string }
  rteRootEl: Ref<HTMLElement | null>
  /** 当前缩放倍率（工具栏的缩放档位）。 */
  getZoom: () => number
  /** 设置缩放倍率。 */
  setZoom: (zoom: number) => void
  /** 可选的缩放档位。 */
  zoomPresets: readonly number[]
  /** 选中第 index 个顶层块。 */
  selectBlockAt: (index: number) => boolean
  /** 打开块操作面板。 */
  openBlockMenu: () => void
  /** 长按点在列表项上时，把手柄贴到这一项。 */
  attachNestedHandleAtPoint?: (index: number, x: number, y: number) => void
}) {
  let longPressTimer: ReturnType<typeof setTimeout> | null = null
  let pressStart: TouchPoint | null = null
  let pinchStartGap = 0
  let pinchStartZoom = 1
  let pinching = false

  function clearLongPress() {
    if (longPressTimer) {
      clearTimeout(longPressTimer)
      longPressTimer = null
    }
    pressStart = null
  }

  function topLevelBlocks(canvas: HTMLElement): HTMLElement[] {
    const prose = canvas.querySelector('.ProseMirror')
    if (!prose) return []
    return Array.from(prose.children).filter((el): el is HTMLElement => el instanceof HTMLElement)
  }

  function pointOf(touch: Touch): TouchPoint {
    return { x: touch.clientX, y: touch.clientY }
  }

  function fireLongPress(point: TouchPoint, canvas: HTMLElement) {
    const ed = deps.editor.value
    if (!ed || ed.isDestroyed) return
    if (deps.viewMode().value !== 'edit') return
    const index = blockIndexAtPoint(topLevelBlocks(canvas), point.x, point.y)
    if (index < 0) return
    if (!deps.selectBlockAt(index)) return
    deps.openBlockMenu()
    deps.attachNestedHandleAtPoint?.(index, point.x, point.y)
  }

  function onTouchStart(event: TouchEvent) {
    const canvas = event.currentTarget as HTMLElement
    if (event.touches.length >= 2) {
      // 双指：进入缩放，放弃长按。
      clearLongPress()
      pinching = true
      pinchStartGap = 0
      pinchStartZoom = deps.getZoom()
      const [a, b] = [event.touches[0]!, event.touches[1]!]
      pinchStartGap = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
      event.preventDefault()
      return
    }
    if (event.touches.length !== 1) return
    const touch = event.touches[0]!
    pressStart = pointOf(touch)
    if (longPressTimer) clearTimeout(longPressTimer)
    longPressTimer = setTimeout(() => {
      longPressTimer = null
      if (!pressStart) return
      fireLongPress(pressStart, canvas)
    }, LONG_PRESS_MS)
  }

  function onTouchMove(event: TouchEvent) {
    if (pinching && event.touches.length >= 2) {
      const [a, b] = [event.touches[0]!, event.touches[1]!]
      const gap = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
      if (pinchStartGap > 0) {
        const next = pinchZoom(pinchStartZoom, pinchStartGap, gap, deps.zoomPresets)
        if (next !== deps.getZoom()) deps.setZoom(next)
      }
      event.preventDefault()
      return
    }
    if (!pressStart || !event.touches.length) return
    if (movedBeyond(pressStart, pointOf(event.touches[0]!), MOVE_TOLERANCE_PX)) {
      // 判定为滚动，取消长按。
      clearLongPress()
    }
  }

  function onTouchEnd(event: TouchEvent) {
    if (event.touches.length < 2) pinching = false
    if (event.touches.length === 0) clearLongPress()
  }

  function attach(el: HTMLElement) {
    el.addEventListener('touchstart', onTouchStart, { passive: false })
    el.addEventListener('touchmove', onTouchMove, { passive: false })
    el.addEventListener('touchend', onTouchEnd)
    el.addEventListener('touchcancel', onTouchEnd)
  }

  function detach(el: HTMLElement) {
    el.removeEventListener('touchstart', onTouchStart)
    el.removeEventListener('touchmove', onTouchMove)
    el.removeEventListener('touchend', onTouchEnd)
    el.removeEventListener('touchcancel', onTouchEnd)
    clearLongPress()
    pinching = false
  }

  let bound: HTMLElement | null = null
  watch(
    () => deps.rteRootEl.value,
    (el, prev) => {
      if (prev) detach(prev)
      if (el) attach(el)
      bound = el
    },
    { immediate: true },
  )

  onBeforeUnmount(() => {
    if (bound) detach(bound)
    bound = null
  })

  return { onTouchStart, onTouchMove, onTouchEnd }
}
