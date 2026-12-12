import { describe, expect, it } from 'vitest'
import {
  shouldUseVirtualTree,
  KB_TREE_VIRTUAL_THRESHOLD,
  computeVirtualWindow,
  sliceVirtualWindow,
  pageWindow,
  KB_SEARCH_HIT_PAGE,
} from './kbTreeVirtual'

describe('kbTreeVirtual', () => {
  it('switches on at threshold', () => {
    expect(shouldUseVirtualTree(KB_TREE_VIRTUAL_THRESHOLD - 1)).toBe(false)
    expect(shouldUseVirtualTree(KB_TREE_VIRTUAL_THRESHOLD)).toBe(true)
  })

  it('computeVirtualWindow caps DOM range with overscan', () => {
    const win = computeVirtualWindow(1000, 560, 280, 56, 2)
    expect(win.start).toBe(8)
    expect(win.end).toBeGreaterThan(win.start)
    expect(win.end - win.start).toBeLessThan(30)
    expect(win.offsetY).toBe(8 * 56)
    expect(win.totalHeight).toBe(1000 * 56)
  })

  it('sliceVirtualWindow respects bounds', () => {
    const items = Array.from({ length: 10 }, (_, i) => i)
    expect(sliceVirtualWindow(items, { start: 2, end: 5, offsetY: 0, totalHeight: 0 })).toEqual([2, 3, 4])
    expect(sliceVirtualWindow(items, { start: 8, end: 20, offsetY: 0, totalHeight: 0 })).toEqual([8, 9])
  })

  it('pageWindow matches load-more semantics', () => {
    const w = pageWindow(100, KB_SEARCH_HIT_PAGE, 1)
    expect(w.start).toBe(0)
    expect(w.end).toBe(40)
    const w2 = pageWindow(100, KB_SEARCH_HIT_PAGE, 2)
    expect(w2.end).toBe(80)
  })
})
