/**
 * 知识库冷启动裁剪决策层测试。
 */
import { describe, expect, it } from 'vitest'
import {
  COLD_START_DEFERRED,
  COLD_START_IMMEDIATE,
  planColdStart,
  shouldLoadNow,
} from './knowledgeColdStart'

describe('知识库冷启动计划', () => {
  it('首屏只要求概览、目录树与最近打开', () => {
    expect(COLD_START_IMMEDIATE).toEqual(['summary', 'tree', 'recent'])
  })

  it('图谱 / 成员 / 模板 / 体检等都在延后清单里', () => {
    for (const resource of ['graph', 'members', 'templates', 'quality', 'similar', 'events', 'board', 'dict']) {
      expect(COLD_START_DEFERRED).toContain(resource)
    }
  })

  it('默认计划：首屏资源立即加载，其余延后', () => {
    const plan = planColdStart()
    expect(plan.immediate).toEqual(['summary', 'tree', 'recent'])
    expect(plan.deferred).toContain('graph')
    expect(plan.deferred).toContain('quality')
    expect(plan.immediate).not.toContain('quality')
  })

  it('scope 可以只看概览页关心的资源', () => {
    const plan = planColdStart({ scope: ['summary', 'events', 'quality'] })
    expect(plan.immediate).toEqual(['summary'])
    expect(plan.deferred).toEqual(['events', 'quality'])
  })

  it('已经加载过的资源不会再出现在计划里', () => {
    const plan = planColdStart({ loaded: ['summary', 'tree'] })
    expect(plan.immediate).toEqual(['recent'])
  })

  it('可见的面板资源提到立即加载，避免空面板突然填充', () => {
    const plan = planColdStart({ visible: ['quality', 'events'] })
    expect(plan.immediate).toContain('quality')
    expect(plan.immediate).toContain('events')
    expect(plan.deferred).not.toContain('quality')
    expect(plan.deferred).not.toContain('events')
  })

  it('shouldLoadNow：首屏资源恒为 true，已加载的为 false', () => {
    expect(shouldLoadNow('summary')).toBe(true)
    expect(shouldLoadNow('summary', { loaded: ['summary'] })).toBe(false)
    expect(shouldLoadNow('graph')).toBe(false)
  })

  it('shouldLoadNow：延后资源只有可见时才为 true', () => {
    expect(shouldLoadNow('graph', { visible: ['graph'] })).toBe(true)
    expect(shouldLoadNow('graph', { loaded: ['graph'], visible: ['graph'] })).toBe(false)
  })

  it('切换知识库后 loaded 清空，首屏资源重新变成立即加载', () => {
    const first = planColdStart({ loaded: ['summary', 'tree', 'recent', 'quality'] })
    expect(first.immediate).toEqual([])
    expect(first.deferred).toContain('graph')
    const second = planColdStart({ loaded: [] })
    expect(second.immediate).toEqual(['summary', 'tree', 'recent'])
  })
})
