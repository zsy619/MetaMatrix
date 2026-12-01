import { describe, expect, it } from 'vitest'
import { evaluateFormula } from './rteTableFormula'

const grid = [
  ['部门', '金额', '日期'],
  ['研发', '100', '2026-12-01'],
  ['市场', '40', '2026/12/25'],
  ['研发', '60', '2027年1月3日'],
  ['财务', '', '2026-02-30'],
]

const run = (formula: string, g: string[][] = grid) => evaluateFormula(formula, g, 9, 0)

describe('条件聚合', () => {
  it('SUMIF 按文本条件求和', () => {
    expect(run('=SUMIF(A2:A5,"研发",B2:B5)').value).toBe('160')
  })
  it('SUMIF 支持比较运算符', () => {
    expect(run('=SUMIF(B2:B5,">50")').value).toBe('160')
    expect(run('=SUMIF(B2:B5,"<=60")').value).toBe('100')
    expect(run('=SUMIF(A2:A5,"<>研发",B2:B5)').value).toBe('40')
  })
  it('COUNTIF 数文本与数字', () => {
    expect(run('=COUNTIF(A2:A5,"研发")').value).toBe('2')
    expect(run('=COUNTIF(B2:B5,100)').value).toBe('1')
    expect(run('=COUNTIF(B2:B5,">=40")').value).toBe('3')
  })
  it('AVERAGEIF 无命中时报 #DIV/0!', () => {
    expect(run('=AVERAGEIF(A2:A5,"研发",B2:B5)').value).toBe('80')
    expect(run('=AVERAGEIF(A2:A5,"法务",B2:B5)').error).toBe('#DIV/0!')
  })
  it('COUNTIF 不接受第三个参数', () => {
    expect(run('=COUNTIF(A2:A5,"研发",B2:B5)').error).toBe('#VALUE!')
  })
  it('字符串字面量不能当数字用', () => {
    expect(run('="研发"+1').error).toBe('#VALUE!')
    expect(run('=SUM("a")').ok).toBe(false)
  })
  it('未闭合的引号是非法公式', () => {
    expect(run('=COUNTIF(A2:A5,"研发)').ok).toBe(false)
  })
})

describe('VLOOKUP', () => {
  const table = [
    ['1', '苹果', '5'],
    ['2', '香蕉', '3'],
    ['5', '橙子', '8'],
  ]
  it('精确匹配返回指定列', () => {
    expect(evaluateFormula('=VLOOKUP(2,A1:C3,3)', table, 5, 0).value).toBe('3')
  })
  it('找不到返回 #REF!', () => {
    expect(evaluateFormula('=VLOOKUP(4,A1:C3,3)', table, 5, 0).error).toBe('#REF!')
  })
  it('近似匹配取不超过键的最大项', () => {
    expect(evaluateFormula('=VLOOKUP(4,A1:C3,3,1)', table, 5, 0).value).toBe('3')
  })
  it('列序号越界报 #REF!，取到文本列报 #VALUE!', () => {
    expect(evaluateFormula('=VLOOKUP(2,A1:C3,4)', table, 5, 0).error).toBe('#REF!')
    expect(evaluateFormula('=VLOOKUP(2,A1:C3,2)', table, 5, 0).error).toBe('#VALUE!')
  })
  it('文本键按文本匹配', () => {
    const g = [['甲', '10'], ['乙', '20']]
    expect(evaluateFormula('=VLOOKUP("乙",A1:B2,2)', g, 4, 0).value).toBe('20')
  })
})

describe('IFERROR', () => {
  it('出错时取备用值', () => {
    expect(run('=IFERROR(1/0,7)').value).toBe('7')
    expect(run('=IFERROR(B2/2,7)').value).toBe('50')
  })
})

describe('日期函数', () => {
  it('DATE / YEAR / MONTH / DAY 往返', () => {
    expect(run('=YEAR(DATE(2026,12,1))').value).toBe('2026')
    expect(run('=MONTH(DATE(2026,12,1))').value).toBe('12')
    expect(run('=DAY(DATE(2026,12,1))').value).toBe('1')
  })
  it('直接读单元格里的日期文本', () => {
    expect(run('=YEAR(C2)').value).toBe('2026')
    expect(run('=MONTH(C3)').value).toBe('12')
    expect(run('=DAY(C4)').value).toBe('3')
  })
  it('非法日历日期不是日期', () => {
    expect(run('=YEAR(C5)').ok).toBe(false)
  })
  it('DAYS 与 WEEKDAY', () => {
    expect(run('=DAYS(C3,C2)').value).toBe('24')
    expect(run('=WEEKDAY(DATE(2026,12,1))').value).toBe('3')
    expect(run('=WEEKDAY(DATE(2026,12,1),2)').value).toBe('2')
    expect(run('=WEEKDAY(DATE(2026,11,29),2)').value).toBe('7')
  })
  it('TODAY 不接受参数且返回正整数', () => {
    expect(run('=TODAY(1)').error).toBe('#VALUE!')
    const today = Number(run('=TODAY()').value)
    expect(Number.isInteger(today) && today > 46000).toBe(true)
  })
})
