import { describe, expect, it } from 'vitest'
import { collectSensitiveHits, collectSensitiveHitsIn, RTE_SENSITIVE_WORDS } from './rteSensitiveWords'

/**
 * 清单 018 的收益验证：大文档下「只扫变更块」必须显著快于「整篇扫」。
 *
 * 用假 doc 而不是真 ProseMirror 文档：这里要压的是字符串扫描这一段（真正的开销），
 * 文档遍历本身两边都要做一次，与本次优化无关。
 * 600 块 × 200 字 ≈ 12 万字，接近「大文档」量级。
 */
function bigDoc(blocks: number, charsPerBlock: number) {
  const seed = '本文讨论预算与成本的平衡，并提到联系方式与身份证号等敏感信息。'
  const nodes: Array<{ pos: number; text: string }> = []
  let pos = 0
  for (let i = 0; i < blocks; i++) {
    const text = (seed + i).padEnd(charsPerBlock, '与').slice(0, charsPerBlock)
    nodes.push({ pos, text })
    pos += text.length + 2
  }
  return {
    nodeCount: nodes.length,
    doc: {
      descendants(f: (node: { isText?: boolean; text?: string }, pos: number) => void) {
        for (const n of nodes) f({ isText: true, text: n.text }, n.pos)
      },
    },
    /** 第 index 块的区间（取块内前 10 个字符，模拟块内一次改动）。 */
    blockRange(index: number) {
      const n = nodes[index]
      return { from: n.pos, to: n.pos + Math.min(10, n.text.length) }
    },
  }
}

function timeIt(fn: () => unknown, rounds = 20): number {
  fn() // 预热，避免把 JIT 编译算进去
  const start = performance.now()
  for (let i = 0; i < rounds; i++) fn()
  return (performance.now() - start) / rounds
}

/**
 * 这是**性能参考**而不是回归门禁：比值受测试机负载影响很大
 * （全量跑 487 个文件时会和其他用例抢 CPU，4~7x 的差距可能被压到 3x 以下）。
 * 需要看数据时显式打开：`RUN_PERF=1 npx vitest run src/utils/rteSensitiveWords.perf.test.ts`
 */
const PERF_ENABLED = process.env.RUN_PERF === '1'

describe.skipIf(!PERF_ENABLED)('敏感词装饰增量重建的收益', () => {
  it.each([600, 1800])('只扫一个变更块明显快于整篇扫（%i 块），且结果一致', (blocks) => {
    const { doc, blockRange } = bigDoc(blocks, 200)
    const ranges = [blockRange(Math.floor(blocks / 2))]

    const fullMs = timeIt(() => collectSensitiveHits(doc, RTE_SENSITIVE_WORDS))
    const incMs = timeIt(() => collectSensitiveHitsIn(doc, ranges, RTE_SENSITIVE_WORDS))

    const fullHits = collectSensitiveHits(doc, RTE_SENSITIVE_WORDS)
    const incHits = collectSensitiveHitsIn(doc, ranges, RTE_SENSITIVE_WORDS)
    const expected = fullHits.filter((h) => ranges.some((r) => h.from < r.to && h.to > r.from))
    expect(incHits).toEqual(expected)

    // eslint-disable-next-line no-console
    console.log(
      `[perf] 敏感词装饰 ${blocks} 块：整篇 ${fullMs.toFixed(3)}ms / 变更块 ${incMs.toFixed(3)}ms（${(fullMs / incMs).toFixed(1)}x）`,
    )
    expect(incMs).toBeLessThan(fullMs / 5)
  })

  it('没有变更区间时直接返回空，不做任何扫描', () => {
    let scanned = 0
    const doc = {
      descendants(f: (node: { isText?: boolean; text?: string }, pos: number) => void) {
        scanned += 1
        f({ isText: true, text: '预算' }, 0)
      },
    }
    expect(collectSensitiveHitsIn(doc, [], RTE_SENSITIVE_WORDS)).toEqual([])
    expect(scanned).toBe(0)
  })
})
