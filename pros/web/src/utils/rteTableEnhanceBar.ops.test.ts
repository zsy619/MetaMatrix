import { describe, expect, it } from 'vitest'
import {
  conditionFromInput,
  filterConditionOf,
  filterOpOf,
  filterValueOf,
  filterValuePairOf,
} from './rteTableEnhanceBar'

describe('表格增强条 · 运算符筛选接线', () => {
  it('取本列生效的条件与运算符', () => {
    const conditions = [
      { col: 0, op: 'gt' as const, value: '50' },
      { col: 2, op: 'between' as const, value: '1', value2: '9' },
    ]
    expect(filterConditionOf(conditions, 0)).toEqual({ col: 0, op: 'gt', value: '50' })
    expect(filterConditionOf(conditions, 1)).toBeUndefined()
    expect(filterOpOf(conditions, 0)).toBe('gt')
    expect(filterOpOf(conditions, 2)).toBe('between')
    expect(filterOpOf(conditions, 5)).toBe('contains')
    expect(filterOpOf(undefined, 0)).toBe('contains')
  })

  it('取本列的取值（区间返回两端）', () => {
    const conditions = [{ col: 2, op: 'between' as const, value: '1', value2: '9' }]
    expect(filterValuePairOf(conditions, 2)).toEqual({ value: '1', value2: '9' })
    expect(filterValuePairOf(conditions, 3)).toEqual({ value: '', value2: '' })
    expect(filterValueOf(conditions, 2)).toBe('1')
  })

  it('「为空 / 不为空」不需要输入框文本，选了运算符就成立', () => {
    const next = conditionFromInput([], 0, 'empty', '')
    expect(next).toEqual([{ col: 0, op: 'empty' }])
    expect(conditionFromInput([], 0, 'notEmpty', '')).toEqual([{ col: 0, op: 'notEmpty' }])
  })

  it('区间要两端都填了才成立', () => {
    expect(conditionFromInput([], 0, 'between', '1', '9')).toEqual([
      { col: 0, op: 'between', value: '1', value2: '9' },
    ])
    expect(conditionFromInput([], 0, 'between', '1', '')).toEqual([])
    expect(conditionFromInput([], 0, 'between', '', '9')).toEqual([])
  })

  it('换运算符只替换本列，其它列的条件原样保留', () => {
    const conditions = [
      { col: 0, op: 'contains' as const, value: '旧' },
      { col: 2, op: 'contains' as const, value: '保留' },
    ]
    const next = conditionFromInput(conditions, 0, 'gt', '50')
    expect(next).toEqual([
      { col: 2, op: 'contains', value: '保留' },
      { col: 0, op: 'gt', value: '50' },
    ])
  })
})
