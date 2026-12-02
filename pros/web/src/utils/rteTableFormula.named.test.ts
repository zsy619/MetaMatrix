import { describe, expect, it } from 'vitest'
import { evaluateFormula, evaluateTableFormulas } from './rteTableFormula'
import { buildNameMap } from './rteTableNamedRange'

const grid = [
  ['名称', '数量'],
  ['苹果', '3'],
  ['香蕉', '5'],
  ['合计', ''],
]

const names = buildNameMap([
  { name: '数量列', from: 'B2', to: 'B3' },
  { name: '首格', from: 'B2', to: 'B2' },
])

describe('公式里的命名区域', () => {
  it('聚合函数能引用命名区域', () => {
    const result = evaluateFormula('=SUM(数量列)', grid, 3, 1, names)
    expect(result.ok).toBe(true)
    expect(result.value).toBe('8')
  })

  it('命名区域可以参与算术', () => {
    const result = evaluateFormula('=SUM(数量列)*2', grid, 3, 1, names)
    expect(result.ok).toBe(true)
    expect(result.value).toBe('16')
  })

  it('命名区域能套进别的函数', () => {
    const result = evaluateFormula('=MAX(数量列)', grid, 3, 1, names)
    expect(result.ok).toBe(true)
    expect(result.value).toBe('5')
  })

  it('单格命名区域可以当标量用', () => {
    const result = evaluateFormula('=首格+1', grid, 3, 1, names)
    expect(result.ok).toBe(true)
    expect(result.value).toBe('4')
  })

  it('多格命名区域当标量用报 #VALUE!', () => {
    const result = evaluateFormula('=数量列', grid, 3, 1, names)
    expect(result.ok).toBe(false)
    expect(result.error).toBe('#VALUE!')
  })

  it('没定义的名字报 #NAME?', () => {
    const result = evaluateFormula('=SUM(不存在)', grid, 3, 1, names)
    expect(result.ok).toBe(false)
    expect(result.error).toBe('#NAME?')
  })

  it('没有传名字表时，名字同样报 #NAME?', () => {
    const result = evaluateFormula('=SUM(数量列)', grid, 3, 1)
    expect(result.ok).toBe(false)
    expect(result.error).toBe('#NAME?')
  })

  it('整表重算也认命名区域', () => {
    const source = grid.map((row) => [...row])
    source[3]![1] = '=SUM(数量列)'
    const { grid: computed, cells } = evaluateTableFormulas(source, names)
    expect(computed[3]![1]).toBe('8')
    expect(cells[0]!.error).toBeNull()
  })

  it('普通单元格地址不受影响', () => {
    const result = evaluateFormula('=SUM(B2:B3)', grid, 3, 1, names)
    expect(result.ok).toBe(true)
    expect(result.value).toBe('8')
  })
})
