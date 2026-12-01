import { describe, expect, it } from 'vitest'
import {
  buildOrderedList,
  dropBefore,
  reorderIds,
  splitByPinned,
} from './projectOrder'

describe('项目列表排序', () => {
  it('拖到目标之前 / 之后', () => {
    expect(reorderIds(['a', 'b', 'c'], 'c', 'a', true)).toEqual(['c', 'a', 'b'])
    expect(reorderIds(['a', 'b', 'c'], 'a', 'c', false)).toEqual(['b', 'c', 'a'])
  })

  it('源与目标相同、或目标不在组内时保持原顺序', () => {
    expect(reorderIds(['a', 'b'], 'a', 'a', true)).toEqual(['a', 'b'])
    expect(reorderIds(['a', 'b'], 'a', 'z', true)).toEqual(['a', 'b'])
  })

  it('按固定状态拆成两段', () => {
    const { pinned, other } = splitByPinned([
      { id: 'a', pinned: false },
      { id: 'b', pinned: true },
      { id: 'c', pinned: false },
      { id: 'd', pinned: true },
    ])
    expect(pinned.map((item) => item.id)).toEqual(['b', 'd'])
    expect(other.map((item) => item.id)).toEqual(['a', 'c'])
  })

  it('重建列表：固定段在前，普通段在后', () => {
    const byId = new Map([
      ['a', { id: 'a' }],
      ['b', { id: 'b' }],
      ['c', { id: 'c' }],
    ])
    expect(buildOrderedList(byId, ['b'], ['c', 'a']).map((item) => item.id)).toEqual([
      'b',
      'c',
      'a',
    ])
    // 找不到的 id 直接跳过，不塞 undefined 进列表。
    expect(buildOrderedList(byId, ['x'], ['a']).map((item) => item.id)).toEqual(['a'])
  })

  it('落点判断：同行看左右，跨行看上下', () => {
    const rect = { left: 0, top: 0, width: 300, height: 100 }
    // 同一行（y 落在卡片中间带内）：左半边 → 落点在前
    expect(dropBefore(rect, { x: 100, y: 50 })).toBe(true)
    expect(dropBefore(rect, { x: 200, y: 50 })).toBe(false)
    // 跨行：y 在卡片下方 → 落点在后
    expect(dropBefore(rect, { x: 200, y: 200 })).toBe(false)
  })
})
