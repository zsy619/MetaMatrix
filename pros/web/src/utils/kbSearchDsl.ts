// 知识库检索 DSL 的前端词法分析。
//
// 与后端 ParseSearchDSL（pros/api/internal/service/knowledge_search_query.go）
// 语法保持一致：前端只负责「提示与高亮」，真正的解析与过滤在服务端做。
//
// 支持：
//   关键词              普通词
//   title: / tag: / type: / author: / space: / folder: / from: / to:
//   OR / NOT / ( )      组合（大小写都认，中文 或 / 非 / 且 也认）
//   |                   二元 OR（"预算 | 费用"，条 051）
//   -词                  排除（等价于 NOT 词）
//   词*                  前缀匹配（条 051）
//   "短语"               引号内整体匹配

export type KbDslField = 'keyword' | 'title' | 'tag' | 'type' | 'author' | 'space' | 'folder' | 'from' | 'to'

export type KbDslTokenKind = 'word' | 'field' | 'operator' | 'lparen' | 'rparen' | 'pipe'

export type KbDslToken = {
  kind: KbDslTokenKind
  // 原始文本（含引号）。
  text: string
  // 字段名：kind 为 field 时有值。
  field?: Exclude<KbDslField, 'keyword'>
  // 字段值：kind 为 field 时有值（已去引号）。
  value?: string
  // 是否被 NOT / - 前缀取反。
  negated?: boolean
  // 在原始串里的起止位置。
  start: number
  end: number
}

export type KbDslFieldDoc = {
  field: Exclude<KbDslField, 'keyword'>
  label: string
  hint: string
  example: string
}

export type KbDslOperatorDoc = {
  token: string
  label: string
  hint: string
  // example 是插入搜索框的示例文本。
  // 大多数运算符就是 token 本身；竖线这种二元运算符需要带上下文。
  example?: string
}

// 可用字段说明：搜索框的「语法帮助」面板直接渲染它。
export const KB_DSL_FIELDS: KbDslFieldDoc[] = [
  { field: 'tag', label: '标签', hint: '按标签过滤，多个标签用逗号分隔表示任一命中', example: 'tag:财务,重要' },
  { field: 'type', label: '类型', hint: '按文档类型过滤', example: 'type:doc' },
  { field: 'author', label: '作者', hint: '按作者过滤，可写显示名或邮箱', example: 'author:张三' },
  { field: 'space', label: '知识库', hint: '按知识库过滤，可写名称或 id', example: 'space:产品手册' },
  { field: 'title', label: '标题', hint: '只在标题里找', example: 'title:周报' },
  { field: 'folder', label: '目录', hint: '按目录过滤，含该目录下所有子目录', example: 'folder:产品手册' },
  { field: 'from', label: '起始时间', hint: '更新时间不早于该日期', example: 'from:2026-01-01' },
  { field: 'to', label: '截止时间', hint: '更新时间不晚于该日期', example: 'to:2026-12-31' },
]

// 可用运算符说明。
export const KB_DSL_OPERATORS: KbDslOperatorDoc[] = [
  { token: 'AND', label: '且', hint: '同层默认就是 AND，可省略' },
  { token: 'OR', label: '或', hint: '任一条件命中即算命中' },
  { token: 'NOT', label: '非', hint: '取反后面的条件，也可写成 -tag:财务' },
  { token: '( )', label: '分组', hint: '改变 AND / OR 的优先级' },
  { token: '|', label: '或', hint: '二元 OR，夹在两个词之间', example: '预算 | 费用' },
]

const FIELD_NAMES: Record<string, Exclude<KbDslField, 'keyword'>> = {
  title: 'title',
  tag: 'tag',
  type: 'type',
  author: 'author',
  space: 'space',
  folder: 'folder',
  from: 'from',
  to: 'to',
}

// 中文字段名：与后端 searchFieldAlias 保持一致。
const FIELD_ALIASES: Record<string, Exclude<KbDslField, 'keyword'>> = {
  标题: 'title',
  标签: 'tag',
  类型: 'type',
  作者: 'author',
  知识库: 'space',
  空间: 'space',
  目录: 'folder',
  文件夹: 'folder',
  起始时间: 'from',
  开始时间: 'from',
  从: 'from',
  截止时间: 'to',
  结束时间: 'to',
  到: 'to',
}

// fieldNameOf 取字段名：先查英文，再查中文别名。
function fieldNameOf(key: string): Exclude<KbDslField, 'keyword'> | undefined {
  return FIELD_NAMES[key] ?? FIELD_ALIASES[key]
}

const OPERATOR_TOKENS = new Set(['OR', 'or', '或', 'NOT', 'not', '非', 'AND', 'and', '且'])

// stripQuotes 去掉两端的引号。
function stripQuotes(value: string): string {
  return value.replace(/^["“”]|["“”]$/g, '').trim()
}

// 把检索串切成 token。
//
// 引号内的空格与括号算字面量；括号只在引号外才是分组符。
export function parseKbSearchDsl(raw: string): KbDslToken[] {
  const tokens: KbDslToken[] = []
  let buffer = ''
  let start = 0
  let quoted = false
  const push = (end: number) => {
    if (!buffer) return
    const text = buffer
    const from = start
    buffer = ''
    if (OPERATOR_TOKENS.has(text)) {
      tokens.push({ kind: 'operator', text, start: from, end })
      return
    }
    const colon = text.indexOf(':')
    const fullColon = text.indexOf('：')
    const at = colon >= 0 ? colon : fullColon
    if (at > 0) {
      const key = text.slice(0, at).toLowerCase()
      const field = fieldNameOf(key)
      if (field) {
        tokens.push({
          kind: 'field',
          text,
          field,
          value: stripQuotes(text.slice(at + 1)),
          start: from,
          end,
        })
        return
      }
    }
    tokens.push({ kind: 'word', text, start: from, end })
  }
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i]
    if (ch === '"' || ch === '“' || ch === '”') {
      quoted = !quoted
      buffer += ch
      continue
    }
    if (!quoted && (ch === '(' || ch === ')')) {
      push(i)
      tokens.push({ kind: ch === '(' ? 'lparen' : 'rparen', text: ch, start: i, end: i + 1 })
      start = i + 1
      continue
    }
    // 条 051：竖线 OR 单独成 token，
    // 否则 "预算 | 费用" 会被拼成 "|" 一个普通词，与后端解析不一致。
    if (!quoted && ch === '|') {
      push(i)
      tokens.push({ kind: 'pipe', text: ch, start: i, end: i + 1 })
      start = i + 1
      continue
    }
    if (!quoted && /\s/.test(ch)) {
      push(i)
      start = i + 1
      continue
    }
    if (!buffer) start = i
    buffer += ch
  }
  push(raw.length)
  return tokens
}

// 解析出条件清单：用于把条件渲染成「条件胶囊」。
export function describeKbSearchDsl(raw: string): KbDslToken[] {
  const tokens = parseKbSearchDsl(raw)
  const out: KbDslToken[] = []
  let negateNext = false
  for (const token of tokens) {
    if (token.kind === 'pipe') continue
    if (token.kind === 'operator') {
      if (token.text === 'NOT' || token.text === 'not' || token.text === '非') negateNext = true
      continue
    }
    if (token.kind === 'field' || token.kind === 'word') {
      // 条 051：词首的 '-' 也是取反（"-草稿" 等价于 "NOT 草稿"）。
      // 后端早就支持 '-tag:财务'，但普通词的 '-' 前缀此前没在前端识别，
      // 条件胶囊上不会显示「非」标记。
      const dashNegated = token.text.startsWith('-') && token.text.length > 1
      out.push({ ...token, negated: negateNext || dashNegated })
      negateNext = false
    }
  }
  return out
}

export type KbDslSuggestion = {
  // 建议插入的文本（替换当前 token）。
  insert: string
  label: string
  hint: string
}

// 根据光标位置给出补全建议。
//
// 正在输入字段名（"ta"）时给字段建议；正在输入字段值时给该字段的候选值
// （候选值由调用方通过 values 提供）；其它时候给字段与运算符。
export function suggestKbSearchDsl(
  raw: string,
  caret: number,
  values: Partial<Record<Exclude<KbDslField, 'keyword'>, string[]>> = {},
): KbDslSuggestion[] {
  const before = raw.slice(0, Math.max(0, caret))
  const at = before.search(/[^\s()]+$/)
  const partial = at >= 0 ? before.slice(at) : ''
  const colon = partial.indexOf(':')
  if (colon > 0) {
    const key = partial.slice(0, colon).toLowerCase()
    const field = fieldNameOf(key)
    if (field) {
      const typed = partial.slice(colon + 1)
      const known = values[field] ?? []
      return known
        .filter((item) => item.toLowerCase().includes(typed.toLowerCase()))
        .map((item) => ({
          insert: `${key}:${item}`,
          label: item,
          hint: `按「${field}」过滤`,
        }))
    }
  }
  const out: KbDslSuggestion[] = []
  for (const doc of KB_DSL_FIELDS) {
    if (partial && !doc.field.startsWith(partial.toLowerCase())) continue
    out.push({ insert: `${doc.field}:`, label: `${doc.field}:`, hint: doc.hint })
  }
  for (const op of KB_DSL_OPERATORS) {
    if (op.token === '( )') continue
    if (partial && !op.token.toLowerCase().startsWith(partial.toLowerCase())) continue
    out.push({ insert: `${op.token} `, label: op.token, hint: op.hint })
  }
  return out
}
