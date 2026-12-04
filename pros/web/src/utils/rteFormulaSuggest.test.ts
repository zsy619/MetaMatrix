import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { evaluateFormula } from './rteTableFormula'
import {
  applyFormulaFunction,
  describeFormulaFunction,
  FORMULA_FUNCTIONS,
  formulaSuggestPrefix,
  matchFormulaFunctions,
} from './rteFormulaSuggest'

const GRID = [
  ['品名', '数量'],
  ['香蕉', '10'],
  ['苹果', '20'],
]

/** 每个函数一条能跑起来的样例（参数不合法也无所谓，只要不是 #NAME?）。 */
const SAMPLES: Record<string, string> = {
  SUM: '=SUM(B2:B3)',
  AVERAGE: '=AVERAGE(B2:B3)',
  COUNT: '=COUNT(B2:B3)',
  COUNTA: '=COUNTA(B2:B3)',
  MAX: '=MAX(B2:B3)',
  MIN: '=MIN(B2:B3)',
  PRODUCT: '=PRODUCT(B2:B3)',
  MEDIAN: '=MEDIAN(B2:B3)',
  SUMIF: '=SUMIF(A2:A3,"香蕉",B2:B3)',
  COUNTIF: '=COUNTIF(A2:A3,"香蕉")',
  AVERAGEIF: '=AVERAGEIF(A2:A3,"香蕉",B2:B3)',
  IF: '=IF(B2>5,1,2)',
  IFERROR: '=IFERROR(B2,0)',
  AND: '=AND(B2>1,B3>1)',
  OR: '=OR(B2>1,B3>1)',
  NOT: '=NOT(B2>100)',
  ABS: '=ABS(B2)',
  INT: '=INT(B2)',
  MOD: '=MOD(B2,3)',
  POWER: '=POWER(B2,2)',
  SQRT: '=SQRT(B2)',
  SIGN: '=SIGN(B2)',
  CEILING: '=CEILING(B2,10)',
  FLOOR: '=FLOOR(B2,10)',
  ROUND: '=ROUND(B2,2)',
  ROUNDUP: '=ROUNDUP(B2,2)',
  ROUNDDOWN: '=ROUNDDOWN(B2,2)',
  TRUNC: '=TRUNC(B2,2)',
  QUOTIENT: '=QUOTIENT(B2,3)',
  EVEN: '=EVEN(B2)',
  ODD: '=ODD(B2)',
  PI: '=PI()',
  EXP: '=EXP(B2)',
  LN: '=LN(B2)',
  LOG: '=LOG(B2,10)',
  LOG10: '=LOG10(B2)',
  FACT: '=FACT(5)',
  GCD: '=GCD(12,18)',
  LCM: '=LCM(4,6)',
  COMBIN: '=COMBIN(5,2)',
  PERMUT: '=PERMUT(5,2)',
  DEGREES: '=DEGREES(B2)',
  RADIANS: '=RADIANS(B2)',
  SIN: '=SIN(B2)',
  COS: '=COS(B2)',
  TAN: '=TAN(B2)',
  ASIN: '=ASIN(0.5)',
  ACOS: '=ACOS(0.5)',
  ATAN: '=ATAN(B2)',
  ATAN2: '=ATAN2(B2,C2)',
  SINH: '=SINH(B2)',
  COSH: '=COSH(B2)',
  TANH: '=TANH(B2)',
  ASINH: '=ASINH(B2)',
  ACOSH: '=ACOSH(B2)',
  ATANH: '=ATANH(0.5)',
  COT: '=COT(B2)',
  SEC: '=SEC(B2)',
  CSC: '=CSC(B2)',
  CSCH: '=CSCH(B2)',
  SECH: '=SECH(B2)',
  COTH: '=COTH(B2)',
  VLOOKUP: '=VLOOKUP("香蕉",A2:B3,2,0)',
  DATE: '=DATE(2026,12,4)',
  YEAR: '=YEAR(DATE(2026,12,4))',
  MONTH: '=MONTH(DATE(2026,12,4))',
  DAY: '=DAY(DATE(2026,12,4))',
  WEEKDAY: '=WEEKDAY(DATE(2026,12,4))',
  DAYS: '=DAYS(DATE(2026,12,4),DATE(2026,12,1))',
  TODAY: '=TODAY()',
}

describe('公式函数提示', () => {
  it('前缀匹配：命中前缀的排在前面', () => {
    const names = matchFormulaFunctions('SU').map((fn) => fn.name)
    expect(names.slice(0, 2)).toEqual(['SUM', 'SUMIF'])
    expect(names).toContain('SUM')
  })

  it('前缀匹配：同一档内按字母序', () => {
    const names = matchFormulaFunctions('S').map((fn) => fn.name)
    // 前缀命中的一律排在前面，并且这一档内部按字母序。
    const prefixed = names.filter((name) => name.startsWith('S'))
    expect(prefixed).toEqual([...prefixed].sort((a, b) => a.localeCompare(b)))
    expect(prefixed).toContain('SUM')
    expect(prefixed).toContain('SIN')
    // 非前缀命中的排在后面，同样按字母序。
    const rest = names.filter((name) => !name.startsWith('S'))
    expect(rest).toEqual([...rest].sort((a, b) => a.localeCompare(b)))
  })

  it('空前缀返回全部函数（刚敲完等号）', () => {
    expect(matchFormulaFunctions('')).toHaveLength(FORMULA_FUNCTIONS.length)
    expect(matchFormulaFunctions('  ')).toHaveLength(FORMULA_FUNCTIONS.length)
  })

  it('大小写不敏感', () => {
    expect(matchFormulaFunctions('su').map((fn) => fn.name)).toContain('SUM')
  })

  it('插入函数名时替换掉正在敲的标识符，并补上左括号', () => {
    const sum = FORMULA_FUNCTIONS.find((fn) => fn.name === 'SUM')!
    const avg = FORMULA_FUNCTIONS.find((fn) => fn.name === 'AVERAGE')!
    expect(applyFormulaFunction('=SU', sum)).toBe('=SUM(')
    expect(applyFormulaFunction('=', sum)).toBe('=SUM(')
    expect(applyFormulaFunction('=SUM(A1)+AV', avg)).toBe('=SUM(A1)+AVERAGE(')
    // 末尾不是标识符时追加到末尾（这种输入下面板本来就不会弹出）。
    expect(applyFormulaFunction('=SUM(A1)', sum)).toBe('=SUM(A1)SUM(')
  })

  it('提示前缀：只认正在敲的函数名，不认地址与参数', () => {
    expect(formulaSuggestPrefix('=')).toBe('')
    expect(formulaSuggestPrefix('=SU')).toBe('SU')
    expect(formulaSuggestPrefix('=SUM(')).toBeNull()
    expect(formulaSuggestPrefix('=SUM(A1)')).toBeNull()
    expect(formulaSuggestPrefix('=A1')).toBeNull()
    expect(formulaSuggestPrefix('=BC12+')).toBeNull()
    expect(formulaSuggestPrefix('SUM(A1)')).toBeNull()
  })

  it('函数描述包含签名、说明与示例', () => {
    const sum = FORMULA_FUNCTIONS.find((fn) => fn.name === 'SUM')!
    const described = describeFormulaFunction(sum)
    expect(described.name).toBe('SUM')
    expect(described.signature).toContain('SUM(')
    expect(described.summary.length).toBeGreaterThan(0)
    expect(described.example.startsWith('=')).toBe(true)
  })

  it('只列已实现的函数：每个函数都能被求值器认出来', () => {
    FORMULA_FUNCTIONS.forEach((fn) => {
      const sample = SAMPLES[fn.name]
      expect(sample, `缺少 ${fn.name} 的样例公式`).toBeTruthy()
      const result = evaluateFormula(sample!, GRID, 0, 0)
      expect(result.error, `${fn.name} 未被求值器实现`).not.toBe('#NAME?')
    })
  })

  it('只列已实现的函数：清单与求值器的函数表完全一致', () => {
    const source = readFileSync(
      fileURLToPath(new URL('./rteTableFormula.ts', import.meta.url)),
      'utf8',
    )
    const matched = source.match(/const FUNC_NAMES = new Set\(\[(.*?)\]\)/s)
    expect(matched).toBeTruthy()
    const implemented = matched![1]!
      .split(',')
      .map((item) => item.trim().replace(/^'|'$/g, ''))
      .filter((item) => item.length > 0)
      .sort()
    const listed = FORMULA_FUNCTIONS.map((fn) => fn.name).sort()
    expect(listed).toEqual(implemented)
  })
})
