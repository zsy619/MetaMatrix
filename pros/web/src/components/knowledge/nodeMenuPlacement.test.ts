import { describe, expect, it } from 'vitest'
import { placeNodeMenu } from './nodeMenuPlacement'

describe('知识树节点右键菜单视口定位', () => {
  it('空间足够时保持点击位置', () => {
    const p = placeNodeMenu({ x: 100, y: 120, menuWidth: 180, menuHeight: 500, viewportWidth: 1400, viewportHeight: 900 })
    expect(p.left).toBe(100)
    expect(p.top).toBe(120)
    expect(p.top + p.maxHeight).toBeLessThanOrEqual(900 - 8)
  })

  it('靠下打开、菜单高于旧的 340 预留时上移，底部不出视口', () => {
    const p = placeNodeMenu({ x: 1200, y: 560, menuWidth: 180, menuHeight: 620, viewportWidth: 1440, viewportHeight: 900 })
    expect(p.top).toBeGreaterThanOrEqual(8)
    expect(p.top + 620).toBeLessThanOrEqual(900 - 8)
  })

  it('菜单高于整个视口时贴顶，并限制高度以便内部滚动', () => {
    const p = placeNodeMenu({ x: 50, y: 300, menuWidth: 180, menuHeight: 900, viewportWidth: 1000, viewportHeight: 600 })
    expect(p.top).toBe(8)
    expect(p.maxHeight).toBe(600 - 16)
    expect(p.maxHeight).toBeLessThan(900)
  })

  it('靠右打开时菜单右边不出视口', () => {
    const p = placeNodeMenu({ x: 1300, y: 10, menuWidth: 200, menuHeight: 300, viewportWidth: 1400, viewportHeight: 900 })
    expect(p.left + 200).toBeLessThanOrEqual(1400 - 8)
  })
})
