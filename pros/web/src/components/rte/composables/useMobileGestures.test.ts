// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'
import { defineComponent, h, ref, shallowRef } from 'vue'
import { mount } from '@vue/test-utils'
import { useMobileGestures } from './useMobileGestures'
import { LONG_PRESS_MS } from '../../../utils/rteMobileGestures'

function fakeRect(left: number, top: number, width = 200, height = 40): DOMRect {
  return {
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
    height,
    x: left,
    y: top,
    toJSON: () => ({}),
  } as DOMRect
}

function touchEvent(type: string, points: Array<{ x: number; y: number }>) {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'touches', {
    value: points.map((point) => ({ clientX: point.x, clientY: point.y })),
  })
  return event
}

function setup(
  overrides: Partial<{ zoom: number; viewMode: string; touchDrag: boolean }> = {},
) {
  const selected: number[] = []
  const menuOpens: number[] = []
  const zooms: number[] = []
  const dragStarts: number[] = []
  const dragMoves: number[] = []
  const dragEnds: number[] = []
  const root = document.createElement('div')
  const canvas = document.createElement('div')
  canvas.className = 'rte-canvas'
  const prose = document.createElement('div')
  prose.className = 'ProseMirror'
  const block = document.createElement('p')
  block.textContent = '长按我'
  block.getBoundingClientRect = () => fakeRect(0, 0)
  prose.appendChild(block)
  canvas.appendChild(prose)
  root.appendChild(canvas)
  document.body.appendChild(root)

  const editor = shallowRef({ isDestroyed: false } as never)
  const rteRootEl = ref<HTMLElement | null>(root)
  const viewMode = ref(overrides.viewMode ?? 'edit')
  let zoom = overrides.zoom ?? 1

  const Component = defineComponent({
    setup() {
      useMobileGestures({
        editor,
        viewMode: () => ({ value: viewMode.value }),
        rteRootEl,
        getZoom: () => zoom,
        setZoom: (value) => {
          zoom = value
          zooms.push(value)
        },
        zoomPresets: [0.75, 0.9, 1, 1.25, 1.5],
        selectBlockAt: (index) => {
          selected.push(index)
          return true
        },
        openBlockMenu: () => {
          menuOpens.push(selected.length)
        },
        touchDrag: overrides.touchDrag
          ? {
              start: (index: number) => {
                dragStarts.push(index)
              },
              move: (clientY: number) => {
                dragMoves.push(clientY)
              },
              end: () => {
                dragEnds.push(1)
              },
              cancel: () => {
                dragEnds.push(0)
              },
            }
          : undefined,
      })
      return () => h('div')
    },
  })

  const wrapper = mount(Component, { attachTo: root })
  return {
    wrapper,
    canvas,
    selected,
    menuOpens,
    zooms,
    dragStarts,
    dragMoves,
    dragEnds,
    getZoom: () => zoom,
    viewMode,
  }
}

describe('窄屏手势', () => {
  it('长按正文块会选中该块并打开块操作面板', () => {
    vi.useFakeTimers()
    const ctx = setup()
    ctx.canvas.dispatchEvent(touchEvent('touchstart', [{ x: 20, y: 20 }]))
    vi.advanceTimersByTime(LONG_PRESS_MS + 20)
    expect(ctx.selected).toEqual([0])
    expect(ctx.menuOpens.length).toBe(1)
    ctx.wrapper.unmount()
    vi.useRealTimers()
  })

  it('长按期间滑动（滚动）不算长按', () => {
    vi.useFakeTimers()
    const ctx = setup()
    ctx.canvas.dispatchEvent(touchEvent('touchstart', [{ x: 20, y: 20 }]))
    ctx.canvas.dispatchEvent(touchEvent('touchmove', [{ x: 20, y: 120 }]))
    vi.advanceTimersByTime(LONG_PRESS_MS + 20)
    expect(ctx.selected.length).toBe(0)
    expect(ctx.menuOpens.length).toBe(0)
    ctx.wrapper.unmount()
    vi.useRealTimers()
  })

  it('只读态不长按弹面板', () => {
    vi.useFakeTimers()
    const ctx = setup({ viewMode: 'preview' })
    ctx.canvas.dispatchEvent(touchEvent('touchstart', [{ x: 20, y: 20 }]))
    vi.advanceTimersByTime(LONG_PRESS_MS + 20)
    expect(ctx.menuOpens.length).toBe(0)
    ctx.wrapper.unmount()
    vi.useRealTimers()
  })

  it('双指张开把正文放大到最近档位', () => {
    const ctx = setup()
    ctx.canvas.dispatchEvent(
      touchEvent('touchstart', [
        { x: 100, y: 100 },
        { x: 200, y: 100 },
      ]),
    )
    ctx.canvas.dispatchEvent(
      touchEvent('touchmove', [
        { x: 40, y: 100 },
        { x: 260, y: 100 },
      ]),
    )
    expect(ctx.getZoom()).toBe(1.5)
    expect(ctx.zooms.length).toBeGreaterThan(0)
    ctx.wrapper.unmount()
  })

  it('长按后继续滑动 = 拖块排序（飞书式）', () => {
    vi.useFakeTimers()
    const ctx = setup({ touchDrag: true })
    ctx.canvas.dispatchEvent(touchEvent('touchstart', [{ x: 20, y: 20 }]))
    vi.advanceTimersByTime(LONG_PRESS_MS + 20)
    expect(ctx.selected).toEqual([0])
    ctx.canvas.dispatchEvent(touchEvent('touchmove', [{ x: 20, y: 180 }]))
    expect(ctx.dragStarts).toEqual([0])
    expect(ctx.dragMoves).toEqual([180])
    ctx.canvas.dispatchEvent(touchEvent('touchend', []))
    expect(ctx.dragEnds).toEqual([1])
    ctx.wrapper.unmount()
    vi.useRealTimers()
  })

  it('长按后不移动就松手：不触发拖拽', () => {
    vi.useFakeTimers()
    const ctx = setup({ touchDrag: true })
    ctx.canvas.dispatchEvent(touchEvent('touchstart', [{ x: 20, y: 20 }]))
    vi.advanceTimersByTime(LONG_PRESS_MS + 20)
    ctx.canvas.dispatchEvent(touchEvent('touchend', []))
    expect(ctx.dragStarts.length).toBe(0)
    expect(ctx.dragEnds).toEqual([0])
    ctx.wrapper.unmount()
    vi.useRealTimers()
  })
})
