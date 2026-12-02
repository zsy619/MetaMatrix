import { describe, expect, it } from 'vitest'
import {
  buildNameMap,
  describeNamedRange,
  draftError,
  draftForCell,
  draftToRange,
  isValidRangeName,
  normalizeNamedRanges,
  parseCellRef,
  parseNamedRanges,
  stringifyNamedRanges,
  withNamedRanges,
} from './rteTableNamedRange'

describe('rteTableNamedRange', () => {
  it('名字要合法，且不能长得像单元格地址', () => {
    expect(isValidRangeName('销售额')).toBe(true)
    expect(isValidRangeName('sales_total')).toBe(true)
    expect(isValidRangeName('A1')).toBe(false)
    expect(isValidRangeName('AB12')).toBe(false)
    expect(isValidRangeName('1月')).toBe(false)
    expect(isValidRangeName('  ')).toBe(false)
  })

  it('格号解析与格式化', () => {
    expect(parseCellRef('B2')).toEqual({ col: 1, row: 1 })
    expect(parseCellRef('XFD1048576')).toEqual({ col: 16383, row: 1048575 })
    expect(parseCellRef('2B')).toBeNull()
  })

  it('规范化：区域两端自动排序、同名覆盖、坏条目丢弃', () => {
    const list = normalizeNamedRanges([
      { name: '销售额', from: 'B9', to: 'B2' },
      { name: '销售额', from: 'C1', to: 'C3' },
      { name: 'A1', from: 'A1', to: 'A1' },
      { name: '坏区域', from: 'X', to: 'Y' },
    ])
    expect(list).toEqual([{ name: '销售额', from: 'C1', to: 'C3' }])
  })

  it('名字表：名字 → 1 基区域', () => {
    const map = buildNameMap([{ name: '销售额', from: 'B2', to: 'B9' }])
    expect(map.get('销售额')).toEqual({
      from: { col: 2, row: 2 },
      to: { col: 2, row: 9 },
    })
  })

  it('属性序列化能往返', () => {
    const raw = stringifyNamedRanges([{ name: '销售额', from: 'B2', to: 'B9' }])
    expect(parseNamedRanges(raw)).toEqual([{ name: '销售额', from: 'B2', to: 'B9' }])
    expect(parseNamedRanges('{bad json')).toEqual([])
    expect(parseNamedRanges(null)).toEqual([])
  })

  it('空列表写回属性时是 null（不落 HTML）', () => {
    expect(withNamedRanges([])).toBeNull()
    expect(withNamedRanges([{ name: 'a', from: 'A1', to: 'A2' }])).toEqual([
      { name: 'a', from: 'A1', to: 'A2' },
    ])
  })

  it('表单草稿：合法才转成区域', () => {
    const draft = { name: '销售额', from: 'B9', to: 'B2' }
    expect(draftError(draft)).toBeNull()
    expect(draftToRange(draft)).toEqual({ name: '销售额', from: 'B2', to: 'B9' })
  })

  it('表单草稿的错误提示', () => {
    expect(draftError({ name: '', from: 'B2', to: 'B9' })).toBe('给区域起个名字')
    expect(draftError({ name: 'A1', from: 'B2', to: 'B9' })).toBe(
      '名字不能长得像单元格地址（A1 / AB12）',
    )
    expect(draftError({ name: '销售额', from: 'X', to: 'B9' })).toBe('起始格格式不对（例：B2）')
    expect(draftError({ name: '销售额', from: 'B2', to: 'zz' })).toBe('结束格格式不对（例：B9）')
  })

  it('当前格草稿的起止是同一格', () => {
    expect(draftForCell(1, 2)).toEqual({ name: '', from: 'B3', to: 'B3' })
  })

  it('一句话描述', () => {
    expect(describeNamedRange({ name: '销售额', from: 'B2', to: 'B9' })).toBe('销售额 · B2:B9')
  })
})
