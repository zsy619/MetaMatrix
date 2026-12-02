import { describe, expect, it, vi } from 'vitest'
import {
  applyToRanges,
  deleteCurrentSelection,
  describeRanges,
  hasRange,
  normalizeRanges,
  rangeFromSelection,
  toggleRange,
} from './rteMultiRanges'

describe('rteMultiRanges', () => {
  it('规范化会排序并合并相邻区间', () => {
    const out = normalizeRanges([
      { from: 10, to: 20 },
      { from: 0, to: 5 },
      { from: 5, to: 10 },
    ])
    expect(out).toEqual([{ from: 0, to: 20 }])
  })

  it('重叠区间会合并', () => {
    expect(
      normalizeRanges([
        { from: 0, to: 10 },
        { from: 5, to: 15 },
      ]),
    ).toEqual([{ from: 0, to: 15 }])
  })

  it('空区间（光标态）被丢弃', () => {
    expect(normalizeRanges([{ from: 3, to: 3 }])).toEqual([])
  })

  it('逆序区间会被纠正', () => {
    expect(normalizeRanges([{ from: 20, to: 10 }])).toEqual([{ from: 10, to: 20 }])
  })

  it('hasRange 命中已存在的区间', () => {
    const list = [{ from: 1, to: 5 }]
    expect(hasRange(list, { from: 1, to: 5 })).toBe(true)
    expect(hasRange(list, { from: 2, to: 5 })).toBe(false)
  })

  it('toggleRange 再次点击即移除', () => {
    const one = toggleRange([], { from: 1, to: 5 })
    expect(one).toEqual([{ from: 1, to: 5 }])
    const two = toggleRange(one, { from: 1, to: 5 })
    expect(two).toEqual([])
  })

  it('rangeFromSelection 处理锚点反向', () => {
    expect(rangeFromSelection({ anchor: 9, head: 2 })).toEqual({ from: 2, to: 9 })
    expect(rangeFromSelection({ anchor: 4, head: 4 })).toBeNull()
  })

  it('applyToRanges 从后往前执行并恢复原选区', () => {
    const order: number[] = []
    const setTextSelection = vi.fn((pos: { from: number; to: number }) => ({
      run: () => {
        order.push(pos.from)
        return true
      },
    }))
    const editor = {
      state: { selection: { anchor: 99, head: 99, from: 99, to: 99 } },
      commands: { setTextSelection },
    }
    applyToRanges(
      editor as never,
      [
        { from: 0, to: 5 },
        { from: 20, to: 30 },
      ],
      () => {},
    )
    expect(order).toEqual([20, 0, 99])
  })

  it('applyToRanges 优先走 chain（TipTap v3 的 setTextSelection 没有 .run）', () => {
    const calls: string[] = []
    const editor = {
      state: { selection: { anchor: 99, head: 99, from: 99, to: 99 } },
      commands: {
        setTextSelection: () => {
          calls.push('commands.setTextSelection')
          return true
        },
      },
      chain: () => {
        const chain = {
          focus: () => chain,
          setTextSelection: (pos: { from: number }) => {
            calls.push(`chain.setTextSelection:${pos.from}`)
            return chain
          },
          run: () => true,
        }
        return chain
      },
    }
    applyToRanges(editor as never, [{ from: 3, to: 9 }], () => {})
    expect(calls).toEqual(['chain.setTextSelection:3', 'chain.setTextSelection:99'])
    expect(calls.some((c) => c.startsWith('commands.'))).toBe(false)
  })

  it('deleteCurrentSelection 走 chain，不依赖 .run()', () => {
    const calls: string[] = []
    const editor = {
      state: { selection: {} },
      commands: {
        deleteSelection: () => {
          calls.push('commands.deleteSelection')
          return true
        },
      },
      chain: () => {
        const chain = {
          focus: () => chain,
          deleteSelection: () => {
            calls.push('chain.deleteSelection')
            return chain
          },
          run: () => true,
        }
        return chain
      },
    }
    deleteCurrentSelection(editor)
    expect(calls).toEqual(['chain.deleteSelection'])
  })

  it('deleteCurrentSelection 在没有 chain 时回退到 commands', () => {
    const calls: string[] = []
    const editor = {
      state: { selection: {} },
      commands: {
        deleteSelection: () => {
          calls.push('commands.deleteSelection')
          return true
        },
      },
    }
    deleteCurrentSelection(editor)
    expect(calls).toEqual(['commands.deleteSelection'])
  })

  it('describeRanges 汇总段数与字数', () => {
    expect(describeRanges([{ from: 0, to: 3 }, { from: 10, to: 14 }])).toBe('已选 2 段')
    expect(
      describeRanges([{ from: 0, to: 3 }, { from: 10, to: 14 }], (from, to) => to - from),
    ).toBe('已选 2 段 · 7 字')
  })
})
