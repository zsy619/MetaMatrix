import type {
  SheetCellValue,
  SheetData,
  SheetField,
  SheetFieldType,
} from '../components/knowledge/sheetModel'

/**
 * 关联多维表格的「表结构变更」检测与单元格修复。
 *
 * 背景：正文内嵌的数据库块保存的是一份快照。树上的表改了字段（新增 / 删除 / 改名 / 改类型）后，
 * 快照里的行仍然带着旧字段的单元格值：
 * - 字段被删 → 单元格里留着指向不存在字段的孤儿数据；
 * - 字段改类型 → 旧值与新类型不兼容（number 字段里存着 "abc"），渲染时出现 NaN / 空串。
 */

export type SheetSchemaFieldChange = {
  id: string
  name: string
}

export type SheetSchemaRename = {
  id: string
  from: string
  to: string
}

export type SheetSchemaRetype = {
  id: string
  name: string
  from: SheetFieldType
  to: SheetFieldType
}

export type SheetSchemaChange = {
  added: SheetSchemaFieldChange[]
  removed: SheetSchemaFieldChange[]
  renamed: SheetSchemaRename[]
  retyped: SheetSchemaRetype[]
}

export type SheetCellReconcileResult = {
  sheet: SheetData
  /** 因字段被删除而丢弃的单元格数量 */
  droppedCells: number
  /** 因字段改类型而被改写的单元格数量 */
  coercedCells: number
}

export function emptySheetSchemaChange(): SheetSchemaChange {
  return { added: [], removed: [], renamed: [], retyped: [] }
}

export function detectSheetSchemaChange(
  prevFields: SheetField[] | undefined,
  nextFields: SheetField[] | undefined,
): SheetSchemaChange {
  const change = emptySheetSchemaChange()
  const prev = new Map((prevFields || []).map((field) => [field.id, field]))
  const next = new Map((nextFields || []).map((field) => [field.id, field]))
  for (const field of next.values()) {
    const before = prev.get(field.id)
    if (!before) {
      change.added.push({ id: field.id, name: field.name })
      continue
    }
    if (before.name !== field.name) {
      change.renamed.push({ id: field.id, from: before.name, to: field.name })
    }
    if (before.type !== field.type) {
      change.retyped.push({ id: field.id, name: field.name, from: before.type, to: field.type })
    }
  }
  for (const field of prev.values()) {
    if (!next.has(field.id)) change.removed.push({ id: field.id, name: field.name })
  }
  return change
}

export function hasSheetSchemaChange(change: SheetSchemaChange | undefined | null): boolean {
  if (!change) return false
  return (
    change.added.length > 0 ||
    change.removed.length > 0 ||
    change.renamed.length > 0 ||
    change.retyped.length > 0
  )
}

export function describeSheetSchemaChange(change: SheetSchemaChange | undefined | null): string {
  if (!hasSheetSchemaChange(change)) return '表结构未变更'
  const parts: string[] = []
  if (change!.added.length) parts.push(`新增字段 ${change!.added.length} 个`)
  if (change!.removed.length) parts.push(`删除字段 ${change!.removed.length} 个`)
  if (change!.renamed.length) parts.push(`改名 ${change!.renamed.length} 个`)
  if (change!.retyped.length) parts.push(`改类型 ${change!.retyped.length} 个`)
  return `表结构已变更：${parts.join('、')}`
}

function sameValue(a: SheetCellValue, b: SheetCellValue): boolean {
  if (a === b) return true
  if (a === null || b === null) return false
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, index) => item === b[index])
  }
  return false
}

/** 把单元格值按字段当前类型归一。null 保留（空值语义不变）。 */
export function coerceSheetCellValue(field: SheetField, value: SheetCellValue): SheetCellValue {
  if (value === null || value === undefined) return null
  switch (field.type) {
    case 'checkbox':
      if (typeof value === 'boolean') return value
      return value === 'true' || value === '是' || value === 1 || value === '1'
    case 'number':
    case 'progress':
    case 'rating': {
      const n = Number(value)
      return Number.isFinite(n) ? n : 0
    }
    case 'multiSelect':
    case 'person': {
      if (Array.isArray(value)) return value.map((item) => String(item)).filter(Boolean)
      return String(value)
        .split(/[,、]/)
        .map((part) => part.trim())
        .filter(Boolean)
    }
    case 'select':
    case 'text':
    case 'longtext':
    case 'date':
    case 'link':
    default: {
      if (Array.isArray(value)) return value.join('、')
      if (typeof value === 'boolean') return value ? '是' : '否'
      if (typeof value === 'number') return String(value)
      return value
    }
  }
}

/**
 * 让快照与最终字段集合对齐：
 * - 字段已删除 → 丢弃对应单元格（不再保留指向不存在字段的孤儿数据）；
 * - 字段改类型 → 按新类型归一存量值。
 */
export function reconcileSheetCells(sheet: SheetData): SheetCellReconcileResult {
  const fields = sheet.fields || []
  const byId = new Map(fields.map((field) => [field.id, field]))
  let droppedCells = 0
  let coercedCells = 0
  const rows = (sheet.rows || []).map((row) => {
    const cells: Record<string, SheetCellValue> = {}
    for (const [key, value] of Object.entries(row.cells || {})) {
      const field = byId.get(key)
      if (!field) {
        droppedCells += 1
        continue
      }
      const next = coerceSheetCellValue(field, value)
      if (!sameValue(next, value)) coercedCells += 1
      cells[key] = next
    }
    const next = { id: row.id, cells } as typeof row
    if (row.visibility === 'restricted') next.visibility = 'restricted'
    return next
  })
  return {
    sheet: { ...sheet, fields, rows },
    droppedCells,
    coercedCells,
  }
}
