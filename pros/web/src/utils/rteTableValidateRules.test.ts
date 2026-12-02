import { describe, expect, it } from 'vitest'
import {
  columnLabel,
  describeValidationRule,
  draftError,
  draftFromRule,
  draftsFromRules,
  emptyDraft,
  removeRuleByKey,
  ruleFromDraft,
  rulesFromDrafts,
  upsertRule,
  validationRuleKey,
} from './rteTableValidateRules'

describe('rteTableValidateRules', () => {
  it('规则 key 由列号与类型拼成', () => {
    expect(validationRuleKey(0, 'required')).toBe('0:required')
    expect(validationRuleKey(3, 'range')).toBe('3:range')
  })

  it('列标签带列号兜底，标题重复也认得出来', () => {
    expect(columnLabel(['名称', '数量'], 0)).toBe('名称（第 1 列）')
    expect(columnLabel(['第 1 列'], 0)).toBe('第 1 列')
    expect(columnLabel([], 2)).toBe('第 3 列')
  })

  it('草稿与内核规则互相翻译', () => {
    const draft = draftFromRule({ col: 2, kind: 'range', min: 1, max: 9 })
    expect(draft).toMatchObject({ key: '2:range', col: 2, kind: 'range', min: '1', max: '9' })
    expect(ruleFromDraft(draft)).toEqual({ col: 2, kind: 'range', min: 1, max: 9 })
  })

  it('范围规则缺上下界要报错', () => {
    const draft = { ...emptyDraft(0), kind: 'range' as const }
    expect(draftError(draft)).toBe('范围规则要填下限或上限')
    expect(ruleFromDraft(draft)).toBeNull()
  })

  it('范围规则下限大于上限要报错', () => {
    const draft = { ...emptyDraft(0), kind: 'range' as const, min: '9', max: '1' }
    expect(draftError(draft)).toBe('下限不能大于上限')
  })

  it('格式规则必须填可编译的正则', () => {
    const empty = { ...emptyDraft(0), kind: 'pattern' as const }
    expect(draftError(empty)).toBe('格式规则要填正则')
    const bad = { ...empty, pattern: '([' }
    expect(draftError(bad)).toBe('正则表达式不合法')
    const good = { ...empty, pattern: '^[A-Z]\\d{3}$' }
    expect(draftError(good)).toBeNull()
    expect(ruleFromDraft(good)).toEqual({ col: 0, kind: 'pattern', pattern: '^[A-Z]\\d{3}$' })
  })

  it('自定义提示为空时不写进规则', () => {
    const draft = { ...emptyDraft(1), message: '   ' }
    expect(ruleFromDraft(draft)).toEqual({ col: 1, kind: 'required' })
  })

  it('批量草稿跳过填错的那条', () => {
    const good = { ...emptyDraft(0), kind: 'required' as const }
    const bad = { ...emptyDraft(1), kind: 'pattern' as const, pattern: '(' }
    expect(rulesFromDrafts([good, bad])).toEqual([{ col: 0, kind: 'required' }])
  })

  it('规则列表按列号与类型排序，界面顺序稳定', () => {
    const drafts = draftsFromRules([
      { col: 1, kind: 'pattern', pattern: 'x' },
      { col: 0, kind: 'range', min: 1 },
      { col: 0, kind: 'required' },
    ])
    expect(drafts.map((item) => item.key)).toEqual(['0:required', '0:range', '1:pattern'])
  })

  it('同一列同一类型只保留一条，新的覆盖旧的', () => {
    const rules = upsertRule([{ col: 0, kind: 'range', min: 1 }], { col: 0, kind: 'range', max: 9 })
    expect(rules).toEqual([{ col: 0, kind: 'range', max: 9 }])
  })

  it('按 key 删除规则', () => {
    const rules = [
      { col: 0, kind: 'required' as const },
      { col: 1, kind: 'required' as const },
    ]
    expect(removeRuleByKey(rules, '1:required')).toEqual([{ col: 0, kind: 'required' }])
    expect(removeRuleByKey(rules, 'bad-key')).toEqual(rules)
  })

  it('规则描述带列名', () => {
    expect(describeValidationRule({ col: 0, kind: 'required' }, ['名称'])).toBe('名称（第 1 列） · 必填')
    expect(describeValidationRule({ col: 1, kind: 'range', min: 1, max: 9 }, ['名称', '数量'])).toBe(
      '数量（第 2 列） · 取值 1 ~ 9',
    )
    expect(describeValidationRule({ col: 2, kind: 'pattern', pattern: '^A' }, [])).toBe(
      '第 3 列 · 匹配 ^A',
    )
  })
})
