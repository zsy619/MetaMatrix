// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

vi.mock('element-plus', () => ({
  ElMessage: {
    warning: () => {},
    info: () => {},
    success: () => {},
    error: () => {},
  },
}))

import { useBlockHandle } from './useBlockHandle'

function fakeRect(left: number, top: number, width = 600, height = 20): DOMRect {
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

/** 最小结构：一个画布 + 一段正文，足够跑悬停判定。 */
function setup(selectionBubbleActive: () => boolean) {
  const root = document.createElement('div')
  const canvas = document.createElement('div')
  canvas.className = 'rte-canvas'
  const prose = document.createElement('div')
  prose.className = 'ProseMirror'
  const block = document.createElement('p')
  block.textContent = '选中文字时不出「+」'
  prose.appendChild(block)
  canvas.appendChild(prose)
  root.appendChild(canvas)
  document.body.appendChild(root)

  canvas.getBoundingClientRect = () => fakeRect(0, 0, 900, 600)
  prose.getBoundingClientRect = () => fakeRect(60, 0, 700, 600)
  block.getBoundingClientRect = () => fakeRect(100, 10, 600, 20)

  const api = useBlockHandle({
    editor: ref(undefined),
    viewMode: () => ({ value: 'edit' }),
    rteRootEl: ref(root),
    selectionBubbleActive,
  })
  const hover = () =>
    api.onCanvasBlockHover({
      clientY: 15,
      clientX: 120,
      target: block,
      currentTarget: canvas,
    } as unknown as MouseEvent)
  return { api, hover }
}

describe('块手柄与选区字体菜单互斥', () => {
  it('没有选区时悬停照常出「+」', () => {
    const { api, hover } = setup(() => false)
    hover()
    expect(api.blockHandle.value.visible).toBe(true)
    expect(api.blockHandle.value.index).toBe(0)
  })

  it('有选区（字体菜单会出现）时悬停不出「+」', () => {
    const { api, hover } = setup(() => true)
    hover()
    expect(api.blockHandle.value.visible).toBe(false)
    expect(api.blockHandle.value.index).toBe(-1)
  })

  it('选区同步：无选区时不清掉已经显示的「+」', () => {
    const { api, hover } = setup(() => false)
    hover()
    api.syncBlockHandleForSelection()
    expect(api.blockHandle.value.visible).toBe(true)
  })

  it('选区同步：有选区时收起「+」并关掉块操作面板', () => {
    let active = false
    const { api, hover } = setup(() => active)
    hover()
    api.onBlockAddEnter()
    expect(api.blockHandle.value.visible).toBe(true)
    expect(api.blockMenuOpen.value).toBe(true)
    active = true
    api.syncBlockHandleForSelection()
    expect(api.blockHandle.value.visible).toBe(false)
    expect(api.blockMenuOpen.value).toBe(false)
  })
})
