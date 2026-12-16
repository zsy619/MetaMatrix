/**
 * 公式错误「人话化」与定位。
 *
 * 单元格与公式栏只显示 `#REF!` / `#DIV/0!` 这类机器码，
 * 用户看不出到底哪里错了、错在哪一格。
 * 这里把错误码翻译成一句话说明，并尽量指出是哪个引用出的问题。
 */
import { FORMULA_ERROR_CODES, type FormulaErrorCode } from './rteTableFormula'

export interface FormulaErrorExplanation {
  /** 原始错误码。 */
  code: FormulaErrorCode
  /** 一句话标题：这是什么错。 */
  title: string
  /** 可选的具体位置：出错的引用 / 单元格。 */
  detail?: string
}

const TITLES: Record<FormulaErrorCode, string> = {
  '#REF!': '引用无效',
  '#VALUE!': '公式无法计算',
  '#DIV/0!': '除数为 0',
  '#NUM!': '数值超出允许范围',
  '#NAME?': '函数名不认识',
}

/** 判断一段文本是不是公式错误码。 */
export function isFormulaErrorCode(text: string): text is FormulaErrorCode {
  return FORMULA_ERROR_CODES.includes(String(text ?? '').trim() as FormulaErrorCode)
}

/**
 * 把错误码翻译成人话。
 * `detail` 传入出错的那个引用（如 `B7`）就能指出具体位置。
 */
export function explainFormulaError(
  code: string,
  detail?: string,
): FormulaErrorExplanation | null {
  const key = String(code ?? '').trim() as FormulaErrorCode
  if (!isFormulaErrorCode(key)) return null
  const title = TITLES[key]
  const out: FormulaErrorExplanation = { code: key, title }
  if (detail) out.detail = detail
  return out
}

/**
 * 从公式原文里找出「最像出错点」的引用地址。
 * 规则：优先第一个具名区域 / 单元格引用；`ABOVE` / `LEFT` 这类区域参数不算地址。
 */
export function findSuspiciousReference(formula: string): string | null {
  const text = String(formula ?? '')
  if (!text) return null
  // 函数调用里的标识符参数：=SUM(销售额) → 销售额（命名区域）
  const call = /=\s*[A-Za-z]+\s*\(\s*([^),]+)/.exec(text)
  const arg = call?.[1]?.trim()
  if (arg && !/^(ABOVE|LEFT|RIGHT)$/i.test(arg) && !/^\$?[A-Za-z]{1,3}\$?\d{1,7}$/.test(arg)) {
    return arg
  }
  // 命名区域直接当函数用：=销售额(...)
  const named = /=\s*([A-Za-z\u4e00-\u9fa5][\w\u4e00-\u9fa5]{0,30})\s*\(/.exec(text)
  if (named && named[1] && !/^(SUM|AVERAGE|COUNT|MAX|MIN|ROUND|ABS|IF)$/i.test(named[1])) {
    return named[1]
  }
  const cell = /(?<![A-Za-z0-9])(\$?[A-Za-z]{1,3}\$?\d{1,7})(?![A-Za-z0-9])/.exec(text)
  if (cell) return cell[1]
  return null
}

/**
 * 公式错误的完整说明：错误码 + 人话 + 位置。
 * 没有错误码时返回 null。
 */
export function describeFormulaError(formula: string, code?: string | null): FormulaErrorExplanation | null {
  const raw = String(code ?? '').trim()
  if (!raw) return null
  const reference = findSuspiciousReference(formula)
  return explainFormulaError(raw, reference ? `可疑位置：${reference}` : undefined)
}
