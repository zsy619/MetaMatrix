import { describe, expect, it } from 'vitest'
import { RRF_K, hybridKey, reorderByFusion, rrfFuse } from './kbHybridRank'

describe('混合检索 RRF 融合（条 056）', () => {
  it('两路都排第一的条目得分最高', () => {
    const fused = rrfFuse([['a', 'b'], ['a', 'c']])
    expect(fused[0]!.key).toBe('a')
    // a: 1/(61) + 1/(61)；b: 1/62；c: 1/62
    expect(fused[0]!.score).toBeCloseTo(2 / (RRF_K + 1), 10)
  })

  it('只在单路出现也能参与排序，不被整条链路压死', () => {
    // 关键词路 a,b；语义路 c,d
    const fused = rrfFuse([['a', 'b'], ['c']])
    const order = fused.map((f) => f.key)
    // a 与 c 都是各自第 1，应并列在 b 之前
    expect(order.indexOf('c')).toBeLessThan(order.indexOf('b'))
  })

  it('分数只用排名，不受量纲差异影响', () => {
    const fused = rrfFuse([['kw1', 'kw2'], ['sem1']])
    const byKey = new Map(fused.map((f) => [f.key, f.score]))
    // 两路第 1 的分数应相同（都是 1/61）
    expect(byKey.get('kw1')).toBeCloseTo(byKey.get('sem1')!, 12)
  })

  it('同一路里的重复 key 只按最好名次计一次', () => {
    const once = rrfFuse([['a', 'b']])
    const dup = rrfFuse([['a', 'a', 'b']])
    const scoreOf = (f: { key: string; score: number }[], k: string) =>
      f.find((x) => x.key === k)!.score
    expect(scoreOf(dup, 'a')).toBeCloseTo(scoreOf(once, 'a'), 12)
  })

  it('融合分相同时按首次出现顺序，结果稳定', () => {
    const one = rrfFuse([['x', 'y']])
    const two = rrfFuse([['x', 'y']])
    expect(one.map((f) => f.key)).toEqual(two.map((f) => f.key))
    expect(one.map((f) => f.key)).toEqual(['x', 'y'])
  })

  it('忽略空 key 与非数组输入', () => {
    const fused = rrfFuse([['a', '', 'b'], null as unknown as string[]])
    expect(fused.map((f) => f.key)).toEqual(['a', 'b'])
  })

  it('非法 k 退回默认值', () => {
    for (const bad of [0, -5, Number.NaN]) {
      const fused = rrfFuse([['a'], ['b']], bad)
      expect(fused.every((f) => f.score > 0)).toBe(true)
    }
  })

  it('ranks 记录各路名次', () => {
    const fused = rrfFuse([['a', 'b'], ['b', 'a']])
    const a = fused.find((f) => f.key === 'a')!
    expect(a.ranks[0]).toBe(0)
    expect(a.ranks[1]).toBe(1)
  })

  it('hybridKey 优先用 documentId，缺失时退回节点 key', () => {
    expect(hybridKey({ documentId: 'd1', nodeId: 'n1' })).toBe('doc:d1')
    expect(hybridKey({ nodeId: 'n1' })).toBe('node:n1')
    expect(hybridKey({ documentId: '  ', nodeId: 'n1' })).toBe('node:n1')
    expect(hybridKey({})).toBe('')
  })

  it('reorderByFusion 按融合顺序重排，未出现的保留在末尾', () => {
    const items = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
    const fused = rrfFuse([['c', 'a']])
    const out = reorderByFusion(items, fused, (it) => it.id)
    // 只有 c、a 参与融合；b 未出现 → 排在最后
    expect(out.map((i) => i.id)).toEqual(['c', 'a', 'b'])
  })

  it('reorderByFusion 不丢条目也不重复', () => {
    const items = [{ id: 'a' }, { id: 'b' }]
    const out = reorderByFusion(items, rrfFuse([['b'], ['a']]), (it) => it.id)
    expect(out).toHaveLength(2)
    expect(new Set(out.map((i) => i.id)).size).toBe(2)
  })
})