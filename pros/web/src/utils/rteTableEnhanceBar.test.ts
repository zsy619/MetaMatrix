import { describe, expect, it } from 'vitest'
import {
  conditionFromInput,
  describeTableEnhanceState,
  filterValueOf,
  sortButtonActive,
  tableColumnLabel,
} from './rteTableEnhanceBar'

describe('rteTableEnhanceBar', () => {
  it('列标签用 1 基序号', () => {
    expect(tableColumnLabel(0)).toBe('第 1 列')
    expect(tableColumnLabel(2)).toBe('第 3 列')
  })

  it('取本列的筛选文本', () => {
    const conditions = [
      { col: 1, op: 'contains' as const, value: '张' },
      { col: 2, op: 'empty' as const },
    ]
    expect(filterValueOf(conditions, 1)).toBe('张')
    expect(filterValueOf(conditions, 2)).toBe('')
    expect(filterValueOf(conditions, 5)).toBe('')
    expect(filterValueOf(undefined, 0)).toBe('')
  })

  it('输入框回车只替换本列条件，其它列保留', () => {
    const conditions = [
      { col: 0, op: 'contains' as const, value: '旧' },
      { col: 2, op: 'contains' as const, value: '保留' },
    ]
    const next = conditionFromInput(conditions, 0, 'contains', '新')
    expect(next).toEqual([
      { col: 2, op: 'contains', value: '保留' },
      { col: 0, op: 'contains', value: '新' },
    ])
  })

  it('输入框清空等于清掉本列筛选', () => {
    const conditions = [
      { col: 0, op: 'contains' as const, value: '旧' },
      { col: 2, op: 'contains' as const, value: '保留' },
    ]
    expect(conditionFromInput(conditions, 0, 'contains', '   ')).toEqual([
      { col: 2, op: 'contains', value: '保留' },
    ])
  })

  it('排序按钮只在「本列 + 同方向」时高亮', () => {
    const target = { colIndex: 1, dir: 'asc' as const }
    expect(sortButtonActive('asc', 1, target)).toBe(true)
    expect(sortButtonActive('desc', 1, target)).toBe(false)
    expect(sortButtonActive('asc', 2, target)).toBe(false)
    expect(sortButtonActive(null, 1, target)).toBe(false)
  })

  it('状态描述把排序与筛选说清楚', () => {
    expect(
      describeTableEnhanceState({
        colIndex: 1,
        sortDir: 'desc',
        filterOp: 'contains',
        filterValue: '张',
        filterActive: true,
      }),
    ).toBe('表格增强 · 第 2 列按降序 · 已筛选：张')
    expect(
      describeTableEnhanceState({
        colIndex: 0,
        sortDir: null,
        filterOp: 'contains',
        filterValue: '',
        filterActive: false,
      }),
    ).toBe('表格增强')
  })
})
