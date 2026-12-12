import { describe, expect, it } from 'vitest'
import {
  buildCsvSheetFields,
  inferCsvFieldType,
  normalizeCsvFieldType,
  prefillCsvMappingTypes,
} from './csvFieldInfer'

describe('inferCsvFieldType', () => {
  it('infers checkbox / phone / number / date / email / url', () => {
    expect(inferCsvFieldType(['是', '否'])).toBe('checkbox')
    expect(inferCsvFieldType(['13800138000', '15912345678'])).toBe('phone')
    expect(inferCsvFieldType(['12', '3.5', '-1'])).toBe('number')
    expect(inferCsvFieldType(['2024-01-02', '2024-12-31'])).toBe('date')
    expect(inferCsvFieldType(['2024-01-02 10:00', '2024-01-02T11:00:00'])).toBe('datetime')
    expect(inferCsvFieldType(['a@b.com', 'c@d.org'])).toBe('email')
    expect(inferCsvFieldType(['https://a.com', 'http://b.cn'])).toBe('url')
    expect(inferCsvFieldType(['hello', 'world'])).toBe('text')
  })

  it('phone beats pure number for 11-digit mobiles', () => {
    expect(inferCsvFieldType(['13800138000'])).toBe('phone')
  })
})

describe('buildCsvSheetFields / prefill', () => {
  it('uses explicit type over inference', () => {
    const mapping = [
      { csv: '手机', field: 'mobile', type: 'text' as const },
      { csv: '年龄', field: 'age' },
    ]
    const rows = [{ mobile: '13800138000', age: '18' }]
    expect(buildCsvSheetFields(mapping, rows)).toEqual([
      { id: 'mobile', name: 'mobile', type: 'text' },
      { id: 'age', name: 'age', type: 'number' },
    ])
  })

  it('prefills inferred types when empty', () => {
    const mapping = [{ csv: '邮箱', field: 'email', type: '' as const }]
    const rows = [{ email: 'a@b.com' }]
    expect(prefillCsvMappingTypes(mapping, rows)[0].type).toBe('email')
    expect(normalizeCsvFieldType('phone')).toBe('phone')
    expect(normalizeCsvFieldType('nope')).toBe('')
  })
})
