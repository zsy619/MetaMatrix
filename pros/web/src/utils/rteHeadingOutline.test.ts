// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import {
  describeHeadingJumps,
  detectHeadingLevelJumps,
  planHeadingLevelFix,
} from './rteHeadingOutline'

describe('detectHeadingLevelJumps', () => {
  it('H1 直接到 H3 算跳级', () => {
    const jumps = detectHeadingLevelJumps([
      { level: 1, text: '一' },
      { level: 3, text: '三' },
    ])
    expect(jumps).toHaveLength(1)
    expect(jumps[0]).toMatchObject({ from: 1, to: 3, expected: 2, text: '三' })
  })

  it('逐级递进不算跳级', () => {
    expect(
      detectHeadingLevelJumps([
        { level: 1 },
        { level: 2 },
        { level: 3 },
      ]),
    ).toHaveLength(0)
  })

  it('由深到浅（回到上级）不算跳级', () => {
    expect(
      detectHeadingLevelJumps([
        { level: 2 },
        { level: 1 },
      ]),
    ).toHaveLength(0)
  })

  it('第一条标题不受约束', () => {
    expect(detectHeadingLevelJumps([{ level: 3, text: '起手' }])).toHaveLength(0)
  })

  it('期望层级是上一条 + 1', () => {
    const jumps = detectHeadingLevelJumps([
      { level: 4 },
      { level: 6, text: '深' },
    ])
    expect(jumps[0]?.expected).toBe(5)
  })
})

describe('planHeadingLevelFix', () => {
  it('给出跳级标题的期望层级', () => {
    const jumps = detectHeadingLevelJumps([
      { level: 1 },
      { level: 3 },
      { level: 2 },
    ])
    expect(planHeadingLevelFix(jumps)).toEqual([{ index: 1, level: 2 }])
  })
})

describe('describeHeadingJumps', () => {
  it('生成可读提示', () => {
    const jumps = detectHeadingLevelJumps([
      { level: 1 },
      { level: 3, text: '背景' },
    ])
    expect(describeHeadingJumps(jumps)).toContain('背景')
    expect(describeHeadingJumps(jumps)).toContain('H2')
  })
})
