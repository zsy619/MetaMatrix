/** 必填校验：空值不能当「已经填过」。勾选为否是有效答案，不算空。 */

export type RequiredField = {
  id: string
  name: string
  type: string
  required?: boolean
}

export function isEmptyFieldValue(type: string, value: unknown): boolean {
  if (value === undefined || value === null) return true
  if (type === 'checkbox') return false
  if (typeof value === 'string') return value.trim() === ''
  if (typeof value === 'number') return !Number.isFinite(value)
  if (Array.isArray(value)) return value.length === 0
  return false
}

/** 返回还没填的必填字段。 */
export function missingRequiredFields(
  fields: RequiredField[],
  values: Record<string, unknown> | null | undefined,
): RequiredField[] {
  const data = values ?? {}
  return fields.filter(
    (field) => field.required && isEmptyFieldValue(field.type, data[field.id]),
  )
}
