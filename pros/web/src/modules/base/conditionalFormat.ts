/** 视图上的条件格式：某格的值满足规则时染上颜色。 */

export type FormatRule = {
  fieldId: string
  operator: 'eq' | 'neq' | 'contains' | 'empty' | 'gt' | 'lt'
  value?: string
  color: string
}

export function cellFormatColor(rules: FormatRule[] | undefined, fieldId: string, value: unknown): string {
  if (!rules?.length) return ''
  const text = value == null ? '' : String(value)
  for (const rule of rules) {
    if (rule.fieldId !== fieldId || !rule.color) continue
    const expect = rule.value ?? ''
    const hit =
      rule.operator === 'empty'
        ? text.trim() === ''
        : rule.operator === 'contains'
          ? text.includes(expect)
          : rule.operator === 'neq'
            ? text !== expect
            : rule.operator === 'gt'
              ? Number(text) > Number(expect)
              : rule.operator === 'lt'
                ? Number(text) < Number(expect)
                : text === expect
    if (hit) return rule.color
  }
  return ''
}
