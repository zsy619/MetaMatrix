// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { debugFormula, findFormulaCycle, formulaDebugRefs } from './rteFormulaDebug'

const grid = [
  ['10', '20', '=SUM(A1:B1)'],
  ['5', '=', '=B2+1'],
]

describe('formulaDebugRefs', () => {
  it('列出单元格引用', () => {
    expect(formulaDebugRefs('=A1+B2')).toEqual(['A1', 'B2'])
  })

  it('列出区域引用', () => {
    expect(formulaDebugRefs('=SUM(A1:B2)')).toEqual(['A1:B2'])
  })

  it('认得 ABOVE / LEFT', () => {
    expect(formulaDebugRefs('=SUM(ABOVE)')).toEqual(['ABOVE'])
    expect(formulaDebugRefs('=SUM(LEFT)')).toEqual(['LEFT'])
  })
})

describe('debugFormula', () => {
  it('给出依赖与结果', () => {
    const report = debugFormula('=SUM(A1:B1)', grid, 0, 2)
    expect(report.ok).toBe(true)
    expect(report.result).toBe('30')
    expect(report.refs[0]?.cells.map((c) => c.address)).toEqual(['A1', 'B1'])
    expect(report.refs[0]?.cells.map((c) => c.value)).toEqual(['10', '20'])
  })

  it('嵌套公式显示求值后的值', () => {
    const report = debugFormula('=C1+1', grid, 1, 2)
    const ref = report.refs.find((item) => item.ref === 'C1')
    expect(ref?.cells[0]?.value).toBe('30')
  })

  it('错误带人话说明', () => {
    const report = debugFormula('=1/0', grid, 0, 0)
    expect(report.ok).toBe(false)
    expect(report.error).toBe('#DIV/0!')
    expect(report.errorText).toBe('除数为 0')
  })
})

describe('findFormulaCycle', () => {
  it('发现自引用', () => {
    const g = [['=A1+1']]
    const cycle = findFormulaCycle(g, 0, 0)
    expect(cycle).not.toBeNull()
    expect(cycle?.[0]).toBe('A1')
  })

  it('发现互相引用', () => {
    const g = [['=B1', '=A1']]
    const cycle = findFormulaCycle(g, 0, 0)
    expect(cycle).not.toBeNull()
    expect(cycle?.length).toBeGreaterThan(1)
  })

  it('没有循环时返回 null', () => {
    expect(findFormulaCycle([['1', '2']], 0, 0)).toBeNull()
  })
})
