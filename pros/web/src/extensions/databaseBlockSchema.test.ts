import { describe, expect, it } from 'vitest'
import type { SheetData, SheetField } from '../components/knowledge/sheetModel'
import {
  coerceSheetCellValue,
  describeSheetSchemaChange,
  detectSheetSchemaChange,
  hasSheetSchemaChange,
  reconcileSheetCells,
} from './databaseBlockSchema'

function field(id: string, name: string, type: SheetField['type']): SheetField {
  return { id, name, type }
}

describe('detectSheetSchemaChange', () => {
  it('识别新增 / 删除 / 改名 / 改类型', () => {
    const prev = [field('f1', '名称', 'text'), field('f2', '金额', 'number')]
    const next = [field('f1', '标题', 'text'), field('f2', '金额', 'progress'), field('f3', '备注', 'longtext')]
    const change = detectSheetSchemaChange(prev, next)
    expect(change.added).toEqual([{ id: 'f3', name: '备注' }])
    expect(change.removed).toEqual([])
    expect(change.renamed).toEqual([{ id: 'f1', from: '名称', to: '标题' }])
    expect(change.retyped).toEqual([{ id: 'f2', name: '金额', from: 'number', to: 'progress' }])
    expect(hasSheetSchemaChange(change)).toBe(true)
  })

  it('字段被删除时能识别出来', () => {
    const change = detectSheetSchemaChange([field('f1', '名称', 'text')], [field('f2', '金额', 'number')])
    expect(change.removed).toEqual([{ id: 'f1', name: '名称' }])
    expect(change.added).toEqual([{ id: 'f2', name: '金额' }])
  })

  it('结构未变时不算变更', () => {
    const fields = [field('f1', '名称', 'text')]
    expect(hasSheetSchemaChange(detectSheetSchemaChange(fields, fields))).toBe(false)
    expect(describeSheetSchemaChange(detectSheetSchemaChange(fields, fields))).toBe('表结构未变更')
  })

  it('描述文案列出各类变更数量', () => {
    const change = detectSheetSchemaChange(
      [field('f1', '名称', 'text'), field('f2', '金额', 'number')],
      [field('f1', '标题', 'text'), field('f3', '备注', 'longtext')],
    )
    expect(describeSheetSchemaChange(change)).toContain('新增字段 1 个')
    expect(describeSheetSchemaChange(change)).toContain('删除字段 1 个')
    expect(describeSheetSchemaChange(change)).toContain('改名 1 个')
  })
})

describe('coerceSheetCellValue', () => {
  it('number 字段遇到非法值归零', () => {
    expect(coerceSheetCellValue(field('f', '金额', 'number'), 'abc')).toBe(0)
    expect(coerceSheetCellValue(field('f', '金额', 'number'), '12.5')).toBe(12.5)
  })

  it('checkbox 字段接受历史写法', () => {
    expect(coerceSheetCellValue(field('f', '完成', 'checkbox'), 'true')).toBe(true)
    expect(coerceSheetCellValue(field('f', '完成', 'checkbox'), '否')).toBe(false)
  })

  it('多选字段接受字符串并拆开', () => {
    expect(coerceSheetCellValue(field('f', '标签', 'multiSelect'), '甲、乙')).toEqual(['甲', '乙'])
  })

  it('空值语义不变', () => {
    expect(coerceSheetCellValue(field('f', '名称', 'text'), null)).toBeNull()
  })
})

describe('reconcileSheetCells', () => {
  it('丢弃字段已删除的孤儿单元格', () => {
    const sheet: SheetData = {
      fields: [field('f1', '名称', 'text')],
      rows: [{ id: 'r1', cells: { f1: '保留', f9: '孤儿' } }],
      views: [],
    }
    const result = reconcileSheetCells(sheet)
    expect(result.droppedCells).toBe(1)
    expect(result.coercedCells).toBe(0)
    expect(result.sheet.rows[0].cells).toEqual({ f1: '保留' })
  })

  it('字段改类型后改写不兼容的存量值', () => {
    const sheet: SheetData = {
      fields: [field('f1', '金额', 'number')],
      rows: [{ id: 'r1', cells: { f1: 'abc' } }],
      views: [],
    }
    const result = reconcileSheetCells(sheet)
    expect(result.coercedCells).toBe(1)
    expect(result.sheet.rows[0].cells.f1).toBe(0)
  })

  it('类型兼容的值不被改写', () => {
    const sheet: SheetData = {
      fields: [field('f1', '金额', 'number')],
      rows: [{ id: 'r1', cells: { f1: 12 } }],
      views: [],
    }
    const result = reconcileSheetCells(sheet)
    expect(result.coercedCells).toBe(0)
    expect(result.droppedCells).toBe(0)
  })
})
