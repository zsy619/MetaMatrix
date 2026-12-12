import { describe, expect, it } from 'vitest'
import { laneKey, visibleFormFields } from './insight'

describe('visibleFormFields', () => {
  const branches = [{ whenField: 'a', equals: '是', show: ['b'] }]
  it('命中时显示被控制字段，未控制字段仍在', () => {
    expect(visibleFormFields(['a', 'b', 'c'], { a: '是' }, branches)).toEqual(['a', 'b', 'c'])
  })
  it('未命中时藏起被控制字段', () => {
    expect(visibleFormFields(['a', 'b', 'c'], { a: '否' }, branches)).toEqual(['a', 'c'])
  })
})

describe('laneKey', () => {
  it('空值归到未分组', () => {
    expect(laneKey('')).toBe('未分组')
    expect(laneKey('设计')).toBe('设计')
  })
})
