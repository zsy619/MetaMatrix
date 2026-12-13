import { describe, expect, it } from 'vitest'
import {
  KB_DSL_FIELDS,
  describeKbSearchDsl,
  parseKbSearchDsl,
  suggestKbSearchDsl,
} from './kbSearchDsl'

describe('检索 DSL 词法', () => {
  it('拆出字段条件与普通词', () => {
    const tokens = parseKbSearchDsl('tag:财务 预算')
    expect(tokens.map((t) => t.kind)).toEqual(['field', 'word'])
    expect(tokens[0].field).toBe('tag')
    expect(tokens[0].value).toBe('财务')
    expect(tokens[1].text).toBe('预算')
  })

  it('认 OR / NOT 与括号', () => {
    const tokens = parseKbSearchDsl('(预算 OR 合同) NOT 草稿')
    expect(tokens.map((t) => t.kind)).toEqual([
      'lparen',
      'word',
      'operator',
      'word',
      'rparen',
      'operator',
      'word',
    ])
  })

  it('引号里的空格算一个词', () => {
    const tokens = parseKbSearchDsl('title:"项目 计划"')
    expect(tokens).toHaveLength(1)
    expect(tokens[0].field).toBe('title')
    expect(tokens[0].value).toBe('项目 计划')
  })

  it('中文冒号也认，未知字段当普通词', () => {
    const tokens = parseKbSearchDsl('标签：重点 note:随手记')
    expect(tokens[0].field).toBe('tag')
    expect(tokens[0].value).toBe('重点')
    expect(tokens[1].kind).toBe('word')
    expect(tokens[1].text).toBe('note:随手记')
  })
})

describe('条件胶囊', () => {
  it('NOT 之后的条件标记为取反', () => {
    const items = describeKbSearchDsl('tag:财务 NOT 草稿')
    expect(items).toHaveLength(2)
    expect(items[0].negated).toBe(false)
    expect(items[1].negated).toBe(true)
  })
})

describe('语法补全', () => {
  it('输入字段前缀时给出字段建议', () => {
    const list = suggestKbSearchDsl('t', 1)
    const labels = list.map((s) => s.label)
    expect(labels).toContain('tag:')
    expect(labels).toContain('type:')
    expect(labels).toContain('title:')
  })

  it('输入字段值时给出候选值', () => {
    const list = suggestKbSearchDsl('tag:财', 5, { tag: ['财务', '法务'] })
    expect(list).toHaveLength(1)
    expect(list[0].insert).toBe('tag:财务')
  })

  it('字段说明覆盖全部可用字段', () => {
    expect(KB_DSL_FIELDS.map((f) => f.field)).toEqual([
      'tag',
      'type',
      'author',
      'space',
      'title',
      'folder',
      'from',
      'to',
    ])
  })

  // 条 051：竖线 OR 与 '-' 取反的前端识别。
  it('竖线单独成 token，不并进普通词', () => {
    const tokens = parseKbSearchDsl('预算 | 费用')
    expect(tokens.map((t) => t.kind)).toEqual(['word', 'pipe', 'word'])
    expect(tokens[1].text).toBe('|')
  })

  it('无空格的竖线也能识别', () => {
    const tokens = parseKbSearchDsl('预算|费用')
    expect(tokens.map((t) => t.kind)).toEqual(['word', 'pipe', 'word'])
  })

  it('普通词的 - 前缀标记为取反', () => {
    const described = describeKbSearchDsl('预算 -草稿')
    const negated = described.filter((t) => t.negated)
    expect(negated).toHaveLength(1)
    expect(negated[0].text).toBe('-草稿')
  })

  it('folder: 被识别为字段限定', () => {
    const tokens = parseKbSearchDsl('folder:产品手册')
    expect(tokens[0].kind).toBe('field')
    expect(tokens[0].field).toBe('folder')
    expect(tokens[0].value).toBe('产品手册')
  })
})
