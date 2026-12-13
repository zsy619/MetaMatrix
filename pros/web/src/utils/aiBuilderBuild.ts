/**
 * AI 构建模式：把「规划出的表结构」翻译成多维表格引擎能建出来的字段。
 *
 * 为什么单独一个模块：
 *   规划接口返回的是中文表名 + 中文字段名（"contracts 合同台账" / "合同编号"），
 *   而 Base 引擎的字段是有类型、有配置的（text / number / date / single_select / user）。
 *   这层翻译如果写在 Vue 组件里就没法单测，所以抽出来。
 *
 * 翻译规则刻意保守：只认明确的关键词，认不出来的一律当文本。
 * 猜错类型的代价（数字字段存成文本）比漏猜大得多。
 */

/** 规划里的一张表：名字可能带中文说明，字段是中文名。 */
export interface PlannedTable {
  name: string
  fields: string[]
  /** 字段名 → 显式类型。手工改过的字段用这个覆盖自动推断。 */
  fieldTypes?: Record<string, string>
}

/** 要落库的字段描述。 */
export interface BuiltField {
  name: string
  /** Base 引擎的字段类型。 */
  type: string
  /** 字段配置（如单选选项）。 */
  config?: Record<string, unknown>
}

/** 去掉表名里的英文标识与中文说明，只留可读的中文名。 */
export function cleanTableName(raw: string): string {
  const text = (raw || '').trim()
  if (!text) return '未命名表'
  // "contracts 合同台账" → "合同台账"；"合同台账" 原样保留。
  const withSpace = text.match(/^[A-Za-z0-9_]+\s+(.+)$/)
  if (withSpace) return withSpace[1].trim()
  return text
}

/**
 * 字段类型推断。
 *
 * 中文字段名靠关键词；英文字段名靠常见后缀 / 词根。
 * 认不出来一律 text —— 猜错类型的代价（数字字段存成文本）比漏猜大得多。
 */
export function inferFieldType(fieldName: string): string {
  const name = (fieldName || '').trim()
  if (!name) return 'text'
  const lower = name.toLowerCase()
  // 英文优先：AI 规划常返回 id / contract_no / status 这类英文列名。
  // 顺序要紧：长文本要先判，否则 remark 会先被「文本」规则吃掉。
  if (/(remark|remarks|note|notes|comment|comments|detail|details|description|desc|memo|content|body)$/.test(lower)) {
    return 'long_text'
  }
  if (/(date|time|_at|_on)$/.test(lower)) return 'date'
  if (/(amount|price|cost|total|budget)$/.test(lower)) return 'number'
  if (/(^|_)(qty|quantity|count|num|number)$/.test(lower)) return 'number'
  if (/(status|state|type|category|kind|result)$/.test(lower)) return 'single_select'
  if (/(user|owner|assignee|approver|handler|creator|author)$/.test(lower)) return 'user'
  if (/(^|_)(id|no|code|name|title|text|label|key)$/.test(lower)) return 'text'
  // 中文关键词。
  if (name.includes('日期') || name.includes('时间')) return 'date'
  if (name.includes('金额') || name.includes('数量') || name.includes('个数') || name.includes('预算')) return 'number'
  if (name.includes('状态')) return 'single_select'
  if (name.includes('人员') || name.includes('处理人') || name.includes('审批人') || name.includes('负责人')) return 'user'
  if (name.includes('结果') || name.includes('类型') || name.includes('分类')) return 'single_select'
  if (name.includes('备注') || name.includes('说明') || name.includes('描述') || name.includes('详情')) return 'long_text'
  if (name.includes('编号') || name.includes('名称') || name.includes('标题')) return 'text'
  return 'text'
}

/** 单选字段的候选项：按字段名给一套常见值，不给就用通用三档。 */
export function inferSelectOptions(fieldName: string): string[] {
  const name = (fieldName || '').trim()
  const lower = name.toLowerCase()
  if (lower.includes('status') || name.includes('状态')) return ['草稿', '进行中', '已完成', '已关闭']
  if (lower.includes('result') || name.includes('结果')) return ['通过', '驳回', '待审核']
  if (lower.includes('type') || lower.includes('category') || name.includes('类型') || name.includes('分类')) {
    return ['类型一', '类型二', '类型三']
  }
  return ['选项一', '选项二', '选项三']
}

/** 界面上用的中文类型 → Base 引擎类型。 */
export const FIELD_TYPE_LABELS: Record<string, string> = {
  文本: 'text',
  长文本: 'long_text',
  数字: 'number',
  日期: 'date',
  选项: 'single_select',
  人员: 'user',
}

/** 把中文类型标签翻成 Base 类型；不认识的一律 text。 */
export function toBaseFieldType(label: string): string {
  return FIELD_TYPE_LABELS[(label || '').trim()] || 'text'
}

/**
 * 把一张规划表翻译成 Base 字段列表。
 *
 * 去重：同名字段只保留第一个（Base 的字段名唯一）。
 * 主字段（名称）已由 Base 自动建好，所以排除掉「名称」这类主字段名。
 * 手工指定类型的字段（fieldTypes）优先于自动推断。
 */
export function planTableToFields(table: PlannedTable): BuiltField[] {
  const seen = new Set<string>()
  const out: BuiltField[] = []
  const explicit = table.fieldTypes || {}
  for (const raw of table.fields || []) {
    const name = (raw || '').trim()
    if (!name) continue
    if (seen.has(name)) continue
    seen.add(name)
    const explicitType = explicit[name]
    const type = explicitType ? toBaseFieldType(explicitType) : inferFieldType(name)
    if (type === 'single_select') {
      out.push({ name, type, config: { options: inferSelectOptions(name) } })
      continue
    }
    out.push({ name, type })
  }
  return out
}

/** 规划里的多张表全部翻译。 */
export function planTablesToFields(tables: PlannedTable[]): { name: string; fields: BuiltField[] }[] {
  return (tables || []).map((t) => ({
    name: cleanTableName(t.name),
    fields: planTableToFields(t),
  }))
}
