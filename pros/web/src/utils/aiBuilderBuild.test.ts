import { describe, expect, it } from 'vitest'
import {
  cleanTableName,
  inferFieldType,
  inferSelectOptions,
  planTableToFields,
  planTablesToFields,
} from './aiBuilderBuild'

describe('cleanTableName', () => {
  it('去掉英文标识只留中文名', () => {
    expect(cleanTableName('contracts 合同台账')).toBe('合同台账')
    expect(cleanTableName('audit_logs 审计日志')).toBe('审计日志')
  })

  it('纯中文名原样保留', () => {
    expect(cleanTableName('合同台账')).toBe('合同台账')
  })

  it('空名兜底', () => {
    expect(cleanTableName('   ')).toBe('未命名表')
  })
})

describe('inferFieldType', () => {
  it('日期 / 时间 → date', () => {
    expect(inferFieldType('签订日期')).toBe('date')
    expect(inferFieldType('操作时间')).toBe('date')
  })

  it('金额 / 数量 → number', () => {
    expect(inferFieldType('金额')).toBe('number')
    expect(inferFieldType('数量')).toBe('number')
  })

  it('状态 / 结果 → single_select', () => {
    expect(inferFieldType('状态')).toBe('single_select')
    expect(inferFieldType('审批结果')).toBe('single_select')
  })

  it('人员 / 审批人 → user', () => {
    expect(inferFieldType('审批人')).toBe('user')
    expect(inferFieldType('负责人')).toBe('user')
  })

  it('备注 / 说明 → long_text', () => {
    expect(inferFieldType('备注')).toBe('long_text')
    expect(inferFieldType('详情')).toBe('long_text')
  })

  it('认不出来一律 text（不猜错类型）', () => {
    expect(inferFieldType('合同编号')).toBe('text')
    expect(inferFieldType('乱七八糟')).toBe('text')
    expect(inferFieldType('')).toBe('text')
  })

  it('英文字段名按后缀 / 词根推断', () => {
    expect(inferFieldType('signed_date')).toBe('date')
    expect(inferFieldType('created_at')).toBe('date')
    expect(inferFieldType('amount')).toBe('number')
    expect(inferFieldType('quantity')).toBe('number')
    expect(inferFieldType('status')).toBe('single_select')
    expect(inferFieldType('approver')).toBe('user')
    expect(inferFieldType('remark')).toBe('long_text')
  })

  it('英文字段名里的 id / name / title / code 是文本', () => {
    expect(inferFieldType('id')).toBe('text')
    expect(inferFieldType('contract_no')).toBe('text')
    expect(inferFieldType('title')).toBe('text')
  })
})

describe('inferSelectOptions', () => {
  it('状态给四档', () => {
    expect(inferSelectOptions('状态')).toHaveLength(4)
    expect(inferSelectOptions('状态')).toContain('已完成')
  })

  it('结果给三档', () => {
    expect(inferSelectOptions('审批结果')).toEqual(['通过', '驳回', '待审核'])
  })

  it('未知给通用三档', () => {
    expect(inferSelectOptions('随便')).toHaveLength(3)
  })

  it('英文状态词也给常见档位', () => {
    expect(inferSelectOptions('status')).toContain('已完成')
    expect(inferSelectOptions('result')).toEqual(['通过', '驳回', '待审核'])
  })
})

describe('planTableToFields', () => {
  it('同名字段只保留一个', () => {
    const fields = planTableToFields({ name: 't', fields: ['合同编号', '合同编号', '金额'] })
    expect(fields.map((f) => f.name)).toEqual(['合同编号', '金额'])
  })

  it('空字段名丢掉', () => {
    const fields = planTableToFields({ name: 't', fields: ['', '  ', '金额'] })
    expect(fields).toHaveLength(1)
  })

  it('single_select 带 options 配置', () => {
    const fields = planTableToFields({ name: 't', fields: ['状态'] })
    expect(fields[0].type).toBe('single_select')
    expect(Array.isArray(fields[0].config?.options)).toBe(true)
  })

  it('普通文本字段不带 config', () => {
    const fields = planTableToFields({ name: 't', fields: ['合同编号'] })
    expect(fields[0].config).toBeUndefined()
  })
})

describe('planTablesToFields', () => {
  it('多张表全部翻译，表名去英文标识', () => {
    const out = planTablesToFields([
      { name: 'contracts 合同台账', fields: ['合同编号', '签订日期', '金额', '状态'] },
      { name: 'approvals 审批记录', fields: ['单据', '审批人', '审批结果'] },
    ])
    expect(out).toHaveLength(2)
    expect(out[0].name).toBe('合同台账')
    expect(out[0].fields.map((f) => f.type)).toEqual(['text', 'date', 'number', 'single_select'])
    expect(out[1].fields.map((f) => f.type)).toEqual(['text', 'user', 'single_select'])
  })

  it('空表列表返回空数组', () => {
    expect(planTablesToFields([])).toEqual([])
  })
})
