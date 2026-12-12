import type { FieldType } from '../modules/base/types'

function digitsOnly(v: string): string {
  return v.replace(/[\s-]/g, '')
}

function looksLikePhone(v: string): boolean {
  const d = digitsOnly(v)
  // 国内手机：可选 +86 / 86 前缀 + 1[3-9] 开头 11 位
  if (/^(?:\+?86)?1[3-9]\d{9}$/.test(d)) return true
  // 带 + 的国际号（避免把普通短数字当电话）
  if (/^\+[1-9]\d{7,14}$/.test(d)) return true
  return false
}

/** CSV 导入可选的 Base 字段类型（条 36：映射 UI 下拉）。 */
export const CSV_FIELD_TYPE_OPTIONS: { value: FieldType; label: string }[] = [
  { value: 'text', label: '文本' },
  { value: 'number', label: '数字' },
  { value: 'checkbox', label: '勾选' },
  { value: 'date', label: '日期' },
  { value: 'datetime', label: '日期时间' },
  { value: 'email', label: '邮箱' },
  { value: 'phone', label: '电话' },
  { value: 'url', label: '链接' },
]

const CSV_FIELD_TYPE_SET = new Set(CSV_FIELD_TYPE_OPTIONS.map((o) => o.value))

export function normalizeCsvFieldType(raw: string | undefined | null): FieldType | '' {
  const v = String(raw || '').trim() as FieldType
  return CSV_FIELD_TYPE_SET.has(v) ? v : ''
}

/** 根据一列样例值推断 Base 字段类型（条 36）。 */
export function inferCsvFieldType(samples: string[]): FieldType {
  const vals = samples.map((s) => s.trim()).filter(Boolean)
  if (!vals.length) return 'text'
  if (vals.every((v) => /^(true|false|是|否|Y|N|0|1)$/i.test(v))) return 'checkbox'
  // 电话优先于 number：11 位手机号也会匹配纯数字。
  if (vals.every(looksLikePhone)) return 'phone'
  if (vals.every((v) => /^-?\d+(\.\d+)?$/.test(v))) return 'number'
  if (vals.every((v) => /^\d{4}-\d{2}-\d{2}([ T]\d{2}:\d{2}(:\d{2})?)?$/.test(v))) {
    return vals.some((v) => /[T ]\d{2}:\d{2}/.test(v)) ? 'datetime' : 'date'
  }
  if (vals.every((v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v))) return 'email'
  if (vals.every((v) => /^https?:\/\//i.test(v))) return 'url'
  return 'text'
}

/** 字段映射行：CSV 列名 → 目标字段名 + 可选显式类型。 */
export type CsvFieldMapping = {
  csv: string
  field: string
  /** 用户在映射 UI 选定的类型；空则导入时再推断。 */
  type?: FieldType | ''
}

export type CsvSheetField = { id: string; name: string; type: FieldType }

/** 把映射与样例行收成 sheet/Base 字段定义（显式类型优先于推断）。 */
export function buildCsvSheetFields(
  mapping: CsvFieldMapping[],
  rows: Record<string, string>[],
): CsvSheetField[] {
  return mapping.map((m) => {
    const samples = rows.map((r) => String(r[m.field] ?? '')).slice(0, 30)
    const explicit = normalizeCsvFieldType(m.type)
    return {
      id: m.field,
      name: m.field,
      type: explicit || inferCsvFieldType(samples),
    }
  })
}

/** 预览阶段：用前几行样例给每列预填推断类型。 */
export function prefillCsvMappingTypes(
  mapping: CsvFieldMapping[],
  sampleRows: Record<string, string>[],
): CsvFieldMapping[] {
  return mapping.map((m) => {
    if (normalizeCsvFieldType(m.type)) return m
    const samples = sampleRows.map((r) => String(r[m.field] ?? '')).slice(0, 30)
    return { ...m, type: inferCsvFieldType(samples) }
  })
}
