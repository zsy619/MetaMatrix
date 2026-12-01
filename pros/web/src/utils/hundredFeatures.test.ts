import { describe, expect, it } from 'vitest'
import { HUNDRED_TITLES, runHundred, sampleHundredCtx } from './hundredFeatures'
import { mergeThreeWay, openShare, createShare, emptyKbState } from './kbHundred'
import { ooxmlHeading, previewHtml } from './rteHundred'

describe('一百项补齐', () => {
  it('正好一百项，标题不重复', () => {
    expect(HUNDRED_TITLES).toHaveLength(100)
    expect(new Set(HUNDRED_TITLES).size).toBe(100)
  })

  it('每一项都能执行并留下说明', () => {
    for (let id = 1; id <= 100; id += 1) {
      const out = runHundred(id, sampleHundredCtx())
      expect(out.ok, HUNDRED_TITLES[id - 1]).toBe(true)
      expect(out.summary.length).toBeGreaterThan(0)
    }
  })

  it('分享口令错误时打不开', () => {
    const state = createShare(emptyKbState(), 'doc-1', { expires: '2099-01-01', password: '4821' })
    expect(openShare(state, state.shares[0].token, '0000', '2026-12-01').ok).toBe(false)
  })

  it('三方合并保留未改的行，并标出冲突', () => {
    const merged = mergeThreeWay('相同\n旧', '相同\n我的', '相同\n云端')
    expect(merged.conflicts).toBe(1)
    expect(merged.text.startsWith('相同')).toBe(true)
  })

  it('编号域和脚注是 Word 标记，预览会去掉脚本', () => {
    expect(ooxmlHeading('标题', 1)).toContain('w:numPr')
    expect(previewHtml('<p onclick="x">甲</p><script>alert(1)</script>')).not.toContain('script')
  })
})
