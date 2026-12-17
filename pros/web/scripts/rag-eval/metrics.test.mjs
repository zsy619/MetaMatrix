import assert from 'node:assert/strict'
import test from 'node:test'

import {
  checkThresholds,
  degradedRate,
  evaluateCase,
  firstHitRank,
  hitAtK,
  matchedCount,
  mrr,
  precisionAtK,
  recallAtK,
  summarize,
} from './metrics.mjs'

const expected = [{ nodeId: 'n1', documentId: 'd1', title: '会议纪要' }]
const hitFirst = [
  { nodeId: 'n1', documentId: 'd1', title: '会议纪要' },
  { nodeId: 'n2', documentId: 'd2', title: '周报' },
]
const hitThird = [
  { nodeId: 'x1', documentId: 'x1', title: '无关' },
  { nodeId: 'x2', documentId: 'x2', title: '无关' },
  { nodeId: 'n1', documentId: 'd1', title: '会议纪要' },
]

test('nodeId 或 documentId 任一相同即算命中', () => {
  assert.equal(firstHitRank([{ nodeId: 'n1', documentId: 'zzz' }], expected), 1)
  assert.equal(firstHitRank([{ nodeId: 'zzz', documentId: 'd1' }], expected), 1)
  assert.equal(firstHitRank([{ nodeId: 'zzz', documentId: 'zzz' }], expected), Infinity)
})

test('没有 nodeId/documentId 时退回标题完全相等', () => {
  assert.equal(firstHitRank([{ title: '会议纪要' }], [{ title: '会议纪要' }]), 1)
  assert.equal(firstHitRank([{ title: '会议纪要（二）' }], [{ title: '会议纪要' }]), Infinity)
})

test('hitAtK 只看前 k 条', () => {
  assert.equal(hitAtK(hitThird, expected, 2), false)
  assert.equal(hitAtK(hitThird, expected, 3), true)
})

test('MRR 按名次取倒数', () => {
  assert.equal(mrr(hitFirst, expected), 1)
  assert.equal(mrr(hitThird, expected), 1 / 3)
  assert.equal(mrr([], expected), 0)
})

test('precision@k 分母是返回条数，不是 k', () => {
  assert.equal(precisionAtK(hitFirst, expected, 5), 0.5)
  assert.equal(precisionAtK(hitFirst.slice(0, 1), expected, 5), 1)
  assert.equal(precisionAtK([], expected, 5), 0)
})

test('recall@k 支持多期望项去重', () => {
  const multi = [{ nodeId: 'n1' }, { nodeId: 'n2' }, { nodeId: 'n3' }]
  const targets = [{ nodeId: 'n1' }, { nodeId: 'n2' }]
  assert.equal(recallAtK(multi, targets, 5), 1)
  assert.equal(recallAtK(multi.slice(0, 1), targets, 5), 0.5)
  assert.equal(matchedCount([{ nodeId: 'n1' }, { nodeId: 'n1' }], targets), 1)
})

test('degradedRate 按返回条数计算', () => {
  assert.equal(degradedRate([{ degraded: true }, { degraded: false }]), 0.5)
  assert.equal(degradedRate([]), 0)
})

test('summarize 汇总命中率与未命中列表', () => {
  const summary = summarize([
    { id: 'a', query: 'q1', expected, hits: hitFirst },
    { id: 'b', query: 'q2', expected, hits: [] },
  ])
  assert.equal(summary.total, 2)
  assert.equal(summary.hitRate, 0.5)
  assert.equal(summary.mrr, 0.5)
  assert.deepEqual(summary.missed.map((row) => row.id), ['b'])
})

test('checkThresholds 越大越好，degradedRate 越小越好', () => {
  const summary = { hitRate: 0.9, mrr: 0.5, degradedRate: 0.1 }
  assert.equal(checkThresholds(summary, { hitRate: 0.8, mrr: 0.4, degradedRate: 0.2 }).ok, true)
  const failed = checkThresholds(summary, { hitRate: 0.95, degradedRate: 0.05 })
  assert.equal(failed.ok, false)
  assert.deepEqual(failed.failures.map((row) => row.metric).sort(), ['degradedRate', 'hitRate'])
  assert.equal(checkThresholds({}, { hitRate: 0.8 }).failures[0].direction, 'missing')
})

test('evaluateCase 输出名次与各项指标', () => {
  const row = evaluateCase({ id: 'a', query: 'q', expected, hits: hitThird }, 5)
  assert.equal(row.hit, true)
  assert.equal(row.rank, 3)
  assert.equal(row.returned, 3)
})
