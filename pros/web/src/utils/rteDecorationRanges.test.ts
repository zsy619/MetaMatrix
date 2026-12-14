import { describe, expect, it } from 'vitest'
import { blockRangesFromChanged, intersectsAny, memoByDoc } from './rteDecorationRanges'

/** 造一个假的 doc：3 个顶层块，每块 10 大小，doc 内容 30。 */
function fakeDoc() {
  const starts = [0, 10, 20]
  return {
    content: { size: 30 },
    resolve(pos: number) {
      const idx = Math.min(2, Math.max(0, Math.floor(pos / 10)))
      const start = starts[idx]
      return {
        depth: 1,
        before: (_d: number) => start,
        after: (_d: number) => start + 10,
      }
    },
  }
}

describe('装饰增量重建的区间工具', () => {
  it('变更区间扩到顶层块边界', () => {
    const doc = fakeDoc()
    expect(blockRangesFromChanged(doc, [{ from: 12, to: 13 }])).toEqual([{ from: 10, to: 20 }])
  })

  it('跨块变更合并成一个区间，相邻块区间合并', () => {
    const doc = fakeDoc()
    expect(blockRangesFromChanged(doc, [{ from: 2, to: 3 }, { from: 22, to: 23 }])).toEqual([
      { from: 0, to: 10 },
      { from: 20, to: 30 },
    ])
    // 第 1、2 块都动 → 合并成 0..20
    expect(blockRangesFromChanged(doc, [{ from: 2, to: 3 }, { from: 12, to: 13 }])).toEqual([
      { from: 0, to: 20 },
    ])
  })

  it('没有变更就没有区间', () => {
    expect(blockRangesFromChanged(fakeDoc(), [])).toEqual([])
  })

  it('相交判断用半开区间，边界相接不算相交', () => {
    expect(intersectsAny(5, 10, [{ from: 0, to: 5 }])).toBe(false)
    expect(intersectsAny(5, 10, [{ from: 9, to: 20 }])).toBe(true)
    expect(intersectsAny(5, 10, [])).toBe(false)
  })

  it('按 doc 引用缓存：同一个 doc 不重算，换 doc 才重算', () => {
    let calls = 0
    const run = memoByDoc(() => {
      calls += 1
      return calls
    })
    const a = { id: 'a' }
    const b = { id: 'b' }
    expect(run(a)).toBe(1)
    expect(run(a)).toBe(1)
    expect(calls).toBe(1)
    expect(run(b)).toBe(2)
    expect(run(a)).toBe(3)
  })
})
