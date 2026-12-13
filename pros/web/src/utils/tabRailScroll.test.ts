import { describe, expect, it } from 'vitest'
import {
  handleRailWheel,
  railEdgesOf,
  revealScrollLeft,
  wheelToScrollLeft,
} from './tabRailScroll'

describe('侧栏页签轨道横向滚动', () => {
  it('余量内滚动，越界夹紧', () => {
    expect(wheelToScrollLeft(0, 120, 400)).toBe(120)
    expect(wheelToScrollLeft(380, 120, 400)).toBe(400)
    expect(wheelToScrollLeft(20, -120, 400)).toBe(0)
  })

  it('两端渐隐只在对应方向还有内容时出现', () => {
    expect(railEdgesOf({ scrollLeft: 0, clientWidth: 300, scrollWidth: 900 })).toEqual({
      left: false,
      right: true,
    })
    expect(railEdgesOf({ scrollLeft: 300, clientWidth: 300, scrollWidth: 900 })).toEqual({
      left: true,
      right: true,
    })
    expect(railEdgesOf({ scrollLeft: 600, clientWidth: 300, scrollWidth: 900 })).toEqual({
      left: true,
      right: false,
    })
    // 不需要滚动时两端都不渐隐
    expect(railEdgesOf({ scrollLeft: 0, clientWidth: 900, scrollWidth: 900 })).toEqual({
      left: false,
      right: false,
    })
  })

  it('纵向滚轮转横向滚动，横向手势不抢', () => {
    const rail = { scrollLeft: 0, clientWidth: 300, scrollWidth: 900 }
    expect(handleRailWheel(rail, 0, 100)).toEqual({ handled: true, scrollLeft: 100 })
    // 横向手势交给浏览器
    expect(handleRailWheel(rail, 100, 10)).toEqual({ handled: false, scrollLeft: 0 })
    // 不可滚动时不拦截，页面正常滚
    expect(
      handleRailWheel({ scrollLeft: 0, clientWidth: 900, scrollWidth: 900 }, 0, 100),
    ).toEqual({ handled: false, scrollLeft: 0 })
    // 已到底再往下滚：交还页面
    expect(
      handleRailWheel({ scrollLeft: 600, clientWidth: 300, scrollWidth: 900 }, 0, 100),
    ).toEqual({ handled: false, scrollLeft: 600 })
  })

  it('激活页签不在可视区时居中，在可视区时不动', () => {
    // 评论页签在 900 处，容器 300 宽：
    expect(revealScrollLeft(900, 64, 0, 300, 664)).toBe(664)
    // 已经可见
    expect(revealScrollLeft(100, 64, 0, 300, 664)).toBe(0)
    // 部分可见 → 居中
    expect(revealScrollLeft(400, 64, 300, 300, 664)).toBe(300)
    expect(revealScrollLeft(560, 64, 300, 300, 664)).toBe(442)
  })
})
