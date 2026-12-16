// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import {
  describeFormulaError,
  explainFormulaError,
  findSuspiciousReference,
  isFormulaErrorCode,
} from './rteFormulaErrorText'

describe('isFormulaErrorCode', () => {
  it('认得五种错误码', () => {
    expect(isFormulaErrorCode('#REF!')).toBe(true)
    expect(isFormulaErrorCode('#DIV/0!')).toBe(true)
    expect(isFormulaErrorCode('#NOPE')).toBe(false)
    expect(isFormulaErrorCode('')).toBe(false)
  })
})

describe('explainFormulaError', () => {
  it('把错误码翻成人话', () => {
    expect(explainFormulaError('#DIV/0!')?.title).toBe('除数为 0')
    expect(explainFormulaError('#REF!')?.title).toBe('引用无效')
  })

  it('不是错误码时返回 null', () => {
    expect(explainFormulaError('abc')).toBeNull()
  })

  it('带上位置说明', () => {
    const out = explainFormulaError('#REF!', '可疑位置：B7')
    expect(out?.detail).toBe('可疑位置：B7')
  })
})

describe('findSuspiciousReference', () => {
  it('优先命名区域', () => {
    expect(findSuspiciousReference('=SUM(销售额)')).toBe('销售额')
  })

  it('命名区域里是函数名时退回单元格地址', () => {
    expect(findSuspiciousReference('=SUM(B7)')).toBe('B7')
  })

  it('没有引用时返回 null', () => {
    expect(findSuspiciousReference('=1+1')).toBeNull()
  })
})

describe('describeFormulaError', () => {
  it('组合错误码与可疑位置', () => {
    const out = describeFormulaError('=SUM(B7)', '#REF!')
    expect(out?.code).toBe('#REF!')
    expect(out?.detail).toContain('B7')
  })

  it('没有错误码返回 null', () => {
    expect(describeFormulaError('=1+1', null)).toBeNull()
  })
})
