import { describe, expect, it } from 'vitest'
import {
  describeFilter,
  filterOpNeedsValue,
  filterRows,
  inferColumnType,
  matchCell,
  parseFilterDate,
  parseFilterNumber,
  parseFilterValue,
  type FilterOp,
} from './rteTableFilterOps'

function hit(op: FilterOp, cell: string, raw: string, raw2?: string): boolean {
  return matchCell(op, cell, parseFilterValue(op, raw, raw2))
}

describe('表格筛选运算符', () => {
  it('等于 / 不等于：文本按文字比，数字按数值比', () => {
    expect(hit('eq', '苹果', '苹果')).toBe(true)
    expect(hit('eq', '苹果', '香蕉')).toBe(false)
    expect(hit('neq', '苹果', '香蕉')).toBe(true)
    // 50 与 50.00 是同一个数
    expect(hit('eq', '50.00', '50')).toBe(true)
    expect(hit('eq', '150', '50')).toBe(false)
  })

  it('大于 / 大于等于 / 小于 / 小于等于按数值比', () => {
    expect(hit('gt', '30', '10')).toBe(true)
    expect(hit('gt', '10', '10')).toBe(false)
    expect(hit('gte', '10', '10')).toBe(true)
    expect(hit('lt', '2', '10')).toBe(true)
    expect(hit('lte', '10', '10')).toBe(true)
    expect(hit('lte', '11', '10')).toBe(false)
  })

  it('数字带千分位、货币符号、全角数字时仍按数值比', () => {
    expect(hit('gt', '1,200', '1000')).toBe(true)
    expect(hit('gt', '￥1，２００', '1000')).toBe(true)
    expect(parseFilterNumber('¥1,200')).toBe(1200)
    expect(parseFilterNumber('abc')).toBeNull()
  })

  it('解析不出数字时退化成字符串比较（可解释，不抛错）', () => {
    expect(hit('gt', 'abd', 'abc')).toBe(true)
    expect(hit('gt', 'abc', 'abd')).toBe(false)
    // 单元格不是数字但值是数字 → 同样退化成字符串比较（'abc' > '10' 成立）
    expect(hit('gt', 'abc', '10')).toBe(true)
    expect(hit('gt', '10', 'abc')).toBe(false)
  })

  it('包含 / 不包含是文本匹配，数字不会被当成精确值', () => {
    expect(hit('contains', '香蕉苹果', '苹果')).toBe(true)
    expect(hit('contains', '香蕉苹果', '梨')).toBe(false)
    expect(hit('notContains', '香蕉苹果', '梨')).toBe(true)
    // 「50」按文本包含，150 也算命中
    expect(hit('contains', '150', '50')).toBe(true)
  })

  it('属于 / 不属于按集合匹配，逗号与顿号都能分隔', () => {
    expect(hit('in', '苹果', '香蕉,苹果')).toBe(true)
    expect(hit('in', '苹果', '香蕉、苹果')).toBe(true)
    expect(hit('in', '橙子', '香蕉,苹果')).toBe(false)
    expect(hit('notIn', '橙子', '香蕉,苹果')).toBe(true)
    // 集合里写 50，单元格 50.0 也算命中
    expect(hit('in', '50.0', '10,50')).toBe(true)
  })

  it('为空 / 不为空按有无内容判定', () => {
    expect(hit('empty', '', '任意')).toBe(true)
    expect(hit('empty', '  ', '任意')).toBe(true)
    expect(hit('empty', 'x', '任意')).toBe(false)
    expect(hit('notEmpty', 'x', '')).toBe(true)
    expect(filterOpNeedsValue('empty')).toBe(false)
    expect(filterOpNeedsValue('between')).toBe(true)
  })

  it('区间按闭区间比较数值', () => {
    expect(hit('between', '5', '1', '10')).toBe(true)
    expect(hit('between', '1', '1', '10')).toBe(true)
    expect(hit('between', '10', '1', '10')).toBe(true)
    expect(hit('between', '11', '1', '10')).toBe(false)
    expect(hit('between', '0', '1', '10')).toBe(false)
  })

  it('区间按闭区间比较日期', () => {
    expect(hit('between', '2026-06-01', '2026-01-01', '2026-12-31')).toBe(true)
    expect(hit('between', '2026-01-01', '2026-01-01', '2026-12-31')).toBe(true)
    expect(hit('between', '2025-12-31', '2026-01-01', '2026-12-31')).toBe(false)
    expect(hit('between', '2026年6月1日', '2026/01/01', '2026/12/31')).toBe(true)
    expect(parseFilterDate('2026-02-31')).toBeNull()
    expect(parseFilterDate('2026-12-04')).not.toBeNull()
  })

  it('区间只填一端时按单边约束处理', () => {
    expect(hit('between', '30', '10', '')).toBe(true)
    expect(hit('between', '5', '10', '')).toBe(false)
    expect(hit('between', '30', '', '10')).toBe(false)
  })

  it('值没填（未填写）时不命中任何行，也不抛错', () => {
    expect(hit('eq', '苹果', '')).toBe(false)
    expect(hit('contains', '苹果', '   ')).toBe(false)
    expect(hit('in', '苹果', ',,')).toBe(false)
    expect(hit('between', '苹果', '', '')).toBe(false)
    expect(hit('gt', '苹果', '')).toBe(false)
  })

  it('filterRows 保持原顺序并只留命中的行', () => {
    const rows = [{ text: '3' }, { text: '1' }, { text: '2' }]
    const kept = filterRows(rows, 'gt', parseFilterValue('gt', '1'))
    expect(kept.map((row) => row.text)).toEqual(['3', '2'])
    expect(filterRows(rows, 'empty', parseFilterValue('empty', ''))).toEqual([])
  })

  it('描述文案带上类型词与运算符符号', () => {
    expect(describeFilter('gt', parseFilterValue('gt', '50'), 'number')).toBe('数值 > 50')
    expect(describeFilter('contains', parseFilterValue('contains', '苹果'), 'text')).toBe(
      '文本 包含「苹果」',
    )
    expect(describeFilter('in', parseFilterValue('in', '苹果,香蕉'))).toBe('属于 苹果、香蕉')
    expect(describeFilter('between', parseFilterValue('between', '2026-01-01', '2026-12-31'))).toBe(
      '在 2026-01-01 ~ 2026-12-31 之间',
    )
    expect(describeFilter('empty', parseFilterValue('empty', ''))).toBe('为空')
    expect(describeFilter('eq', parseFilterValue('eq', ''))).toBe('等于（未填写）')
  })

  it('列类型推断：全数字 / 全日期 / 混合文本', () => {
    expect(inferColumnType(['1', '2', '30'])).toBe('number')
    expect(inferColumnType(['2026-01-01', '2026年2月3日'])).toBe('date')
    expect(inferColumnType(['1', '苹果'])).toBe('text')
    expect(inferColumnType([])).toBe('text')
    expect(inferColumnType(['', '  '])).toBe('text')
  })
})
