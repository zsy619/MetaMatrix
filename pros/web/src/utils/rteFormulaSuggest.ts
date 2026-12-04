/**
 * 表格公式函数提示（纯逻辑，不依赖 DOM）。
 *
 * 函数清单**只收录 rteTableFormula.ts 里真正实现的函数**：
 * 未实现的函数进了提示面板，用户敲进去只会拿到 #NAME?，那是骗人。
 * 守卫测试会用真实求值器逐个验一遍（见 rteFormulaSuggest.test.ts）。
 */

/** 一个公式函数的描述。 */
export interface FormulaFunction {
  /** 函数名（大写）。 */
  name: string
  /** 分类。 */
  group: string
  /** 参数签名。 */
  signature: string
  /** 一句话说明。 */
  summary: string
  /** 示例公式。 */
  example: string
}

type Seed = [name: string, group: string, signature: string, summary: string, example: string]

const SEEDS: Seed[] = [
  ['SUM', '聚合', 'SUM(ABOVE | A1:B2 | A1,A2)', '把选区里的数字相加', '=SUM(B2:B9)'],
  ['AVERAGE', '聚合', 'AVERAGE(ABOVE | A1:B2)', '选区里数字的平均值', '=AVERAGE(B2:B9)'],
  ['COUNT', '聚合', 'COUNT(ABOVE | A1:B2)', '统计选区里数字的个数', '=COUNT(B2:B9)'],
  ['COUNTA', '聚合', 'COUNTA(ABOVE | A1:B2)', '统计选区里非空单元格的个数', '=COUNTA(B2:B9)'],
  ['MAX', '聚合', 'MAX(ABOVE | A1:B2)', '选区里最大的数', '=MAX(B2:B9)'],
  ['MIN', '聚合', 'MIN(ABOVE | A1:B2)', '选区里最小的数', '=MIN(B2:B9)'],
  ['PRODUCT', '聚合', 'PRODUCT(ABOVE | A1:B2)', '选区里数字的乘积', '=PRODUCT(B2:B9)'],
  ['MEDIAN', '聚合', 'MEDIAN(ABOVE | A1:B2)', '选区里数字的中位数', '=MEDIAN(B2:B9)'],
  [
    'SUMIF',
    '条件',
    'SUMIF(区域, 条件, [求和区域])',
    '按条件挑出行再求和',
    '=SUMIF(A2:A9,"苹果",B2:B9)',
  ],
  ['COUNTIF', '条件', 'COUNTIF(区域, 条件)', '按条件挑出行再计数', '=COUNTIF(A2:A9,"苹果")'],
  [
    'AVERAGEIF',
    '条件',
    'AVERAGEIF(区域, 条件, [求平均区域])',
    '按条件挑出行再求平均',
    '=AVERAGEIF(A2:A9,"苹果",B2:B9)',
  ],
  ['IF', '条件', 'IF(条件, 真值, 假值)', '按条件二选一', '=IF(B2>50,"达标","未达标")'],
  ['IFERROR', '条件', 'IFERROR(值, 出错时的值)', '公式出错时给出兜底值', '=IFERROR(B2/0,0)'],
  ['AND', '逻辑', 'AND(条件1, 条件2, ...)', '所有条件都为真才成立', '=AND(B2>0,C2>0)'],
  ['OR', '逻辑', 'OR(条件1, 条件2, ...)', '任一条件为真就成立', '=OR(B2>100,C2>100)'],
  ['NOT', '逻辑', 'NOT(条件)', '条件取反', '=NOT(B2>50)'],
  ['ABS', '数学', 'ABS(数)', '绝对值', '=ABS(B2-50)'],
  ['INT', '数学', 'INT(数)', '向下取整', '=INT(B2)'],
  ['MOD', '数学', 'MOD(被除数, 除数)', '取余', '=MOD(B2,3)'],
  ['POWER', '数学', 'POWER(底数, 指数)', '幂', '=POWER(B2,2)'],
  ['SQRT', '数学', 'SQRT(数)', '平方根', '=SQRT(B2)'],
  ['SIGN', '数学', 'SIGN(数)', '取符号：正数 1、负数 -1、零 0', '=SIGN(B2-50)'],
  ['CEILING', '数学', 'CEILING(数, [基数])', '按基数向上取整', '=CEILING(B2,10)'],
  ['FLOOR', '数学', 'FLOOR(数, [基数])', '按基数向下取整', '=FLOOR(B2,10)'],
  ['ROUND', '数学', 'ROUND(数, 位数)', '四舍五入', '=ROUND(B2,2)'],
  ['ROUNDUP', '数学', 'ROUNDUP(数, 位数)', '向上舍入', '=ROUNDUP(B2,2)'],
  ['ROUNDDOWN', '数学', 'ROUNDDOWN(数, 位数)', '向下舍入', '=ROUNDDOWN(B2,2)'],
  ['TRUNC', '数学', 'TRUNC(数, [位数])', '直接截断小数', '=TRUNC(B2,2)'],
  ['QUOTIENT', '数学', 'QUOTIENT(被除数, 除数)', '取整除的结果', '=QUOTIENT(B2,3)'],
  ['EVEN', '数学', 'EVEN(数)', '向上取到最近的偶数', '=EVEN(B2)'],
  ['ODD', '数学', 'ODD(数)', '向上取到最近的奇数', '=ODD(B2)'],
  ['PI', '数学', 'PI()', '圆周率', '=PI()'],
  ['EXP', '数学', 'EXP(数)', 'e 的幂', '=EXP(B2)'],
  ['LN', '数学', 'LN(数)', '自然对数', '=LN(B2)'],
  ['LOG', '数学', 'LOG(数, [底])', '对数，底默认为 10', '=LOG(B2,10)'],
  ['LOG10', '数学', 'LOG10(数)', '常用对数', '=LOG10(B2)'],
  ['FACT', '数学', 'FACT(数)', '阶乘', '=FACT(5)'],
  ['GCD', '数学', 'GCD(数1, 数2, ...)', '最大公约数', '=GCD(12,18)'],
  ['LCM', '数学', 'LCM(数1, 数2, ...)', '最小公倍数', '=LCM(4,6)'],
  ['COMBIN', '数学', 'COMBIN(总数, 选取数)', '组合数', '=COMBIN(5,2)'],
  ['PERMUT', '数学', 'PERMUT(总数, 选取数)', '排列数', '=PERMUT(5,2)'],
  ['DEGREES', '数学', 'DEGREES(弧度)', '弧度转角度', '=DEGREES(B2)'],
  ['RADIANS', '数学', 'RADIANS(角度)', '角度转弧度', '=RADIANS(B2)'],
  ['SIN', '三角', 'SIN(弧度)', '正弦', '=SIN(B2)'],
  ['COS', '三角', 'COS(弧度)', '余弦', '=COS(B2)'],
  ['TAN', '三角', 'TAN(弧度)', '正切', '=TAN(B2)'],
  ['ASIN', '三角', 'ASIN(数)', '反正弦', '=ASIN(B2)'],
  ['ACOS', '三角', 'ACOS(数)', '反余弦', '=ACOS(B2)'],
  ['ATAN', '三角', 'ATAN(数)', '反正切', '=ATAN(B2)'],
  ['ATAN2', '三角', 'ATAN2(y, x)', '两参数反正切', '=ATAN2(B2,C2)'],
  ['SINH', '三角', 'SINH(数)', '双曲正弦', '=SINH(B2)'],
  ['COSH', '三角', 'COSH(数)', '双曲余弦', '=COSH(B2)'],
  ['TANH', '三角', 'TANH(数)', '双曲正切', '=TANH(B2)'],
  ['ASINH', '三角', 'ASINH(数)', '反双曲正弦', '=ASINH(B2)'],
  ['ACOSH', '三角', 'ACOSH(数)', '反双曲余弦', '=ACOSH(B2)'],
  ['ATANH', '三角', 'ATANH(数)', '反双曲正切', '=ATANH(B2)'],
  ['COT', '三角', 'COT(弧度)', '余切', '=COT(B2)'],
  ['SEC', '三角', 'SEC(弧度)', '正割', '=SEC(B2)'],
  ['CSC', '三角', 'CSC(弧度)', '余割', '=CSC(B2)'],
  ['CSCH', '三角', 'CSCH(数)', '双曲余割', '=CSCH(B2)'],
  ['SECH', '三角', 'SECH(数)', '双曲正割', '=SECH(B2)'],
  ['COTH', '三角', 'COTH(数)', '双曲余切', '=COTH(B2)'],
  [
    'VLOOKUP',
    '查找',
    'VLOOKUP(查找值, 区域, 列号, [精确匹配])',
    '在区域首列找值，取同一行的第 n 列',
    '=VLOOKUP("苹果",A2:B9,2,FALSE)',
  ],
  ['DATE', '日期', 'DATE(年, 月, 日)', '拼出一个日期', '=DATE(2026,12,4)'],
  ['YEAR', '日期', 'YEAR(日期)', '取年份', '=YEAR(B2)'],
  ['MONTH', '日期', 'MONTH(日期)', '取月份', '=MONTH(B2)'],
  ['DAY', '日期', 'DAY(日期)', '取日', '=DAY(B2)'],
  ['WEEKDAY', '日期', 'WEEKDAY(日期, [类型])', '取星期几', '=WEEKDAY(B2)'],
  ['DAYS', '日期', 'DAYS(结束日期, 开始日期)', '相差天数', '=DAYS(B3,B2)'],
  ['TODAY', '日期', 'TODAY()', '今天', '=TODAY()'],
]

/** 全部可提示的函数。 */
export const FORMULA_FUNCTIONS: FormulaFunction[] = SEEDS.map(
  ([name, group, signature, summary, example]) => ({
    name,
    group,
    signature,
    summary,
    example,
  }),
)

/** 按名称排序（字母序）。 */
function byName(left: FormulaFunction, right: FormulaFunction): number {
  return left.name.localeCompare(right.name)
}

/**
 * 按前缀匹配函数。
 *
 * 排序规则：前缀命中在前，其次字母序。
 * 空前缀返回全部（用户刚敲完等号，需要看清单）。
 */
export function matchFormulaFunctions(prefix: string): FormulaFunction[] {
  const key = String(prefix ?? '').trim().toUpperCase()
  if (!key) return [...FORMULA_FUNCTIONS].sort(byName)
  const starts: FormulaFunction[] = []
  const contains: FormulaFunction[] = []
  FORMULA_FUNCTIONS.forEach((fn) => {
    const name = fn.name.toUpperCase()
    if (name.startsWith(key)) starts.push(fn)
    else if (name.includes(key)) contains.push(fn)
  })
  return [...starts.sort(byName), ...contains.sort(byName)]
}

/** 函数的完整描述（面板一行要显示的四段）。 */
export function describeFormulaFunction(fn: FormulaFunction): {
  name: string
  signature: string
  summary: string
  example: string
} {
  return {
    name: fn.name,
    signature: fn.signature,
    summary: fn.summary,
    example: fn.example,
  }
}

/**
 * 当前输入该提示哪个函数。
 *
 * - 不是公式（不以 = 开头）→ null，不提示；
 * - 刚敲完等号（后面是空的）→ ''，提示全部；
 * - 末尾是标识符（正在敲函数名）→ 该标识符作为前缀；
 * - 末尾是括号 / 运算符 / 数字（正在写参数）→ null，不提示；
 * - 末尾是单元格地址（A1 / BC12）→ null，不提示。
 */
export function formulaSuggestPrefix(text: string): string | null {
  const raw = String(text ?? '')
  const trimmed = raw.trimStart()
  if (!trimmed.startsWith('=')) return null
  const body = trimmed.slice(1)
  if (!body.length) return ''
  const hit = body.match(/([A-Za-z][A-Za-z0-9]*)$/)
  if (!hit) return null
  const token = hit[1]!
  // A1 / BC12 看着像函数名，其实是单元格地址。
  if (/^[A-Za-z]{1,3}\d+$/.test(token)) return null
  return token
}

/**
 * 把函数名插入公式串，并带上左括号。
 *
 * 正在敲的函数名（末尾的标识符）会被替换掉；
 * 没有标识符时（例如刚敲完等号）直接追加。
 */
export function applyFormulaFunction(text: string, fn: FormulaFunction): string {
  const raw = String(text ?? '')
  const hit = raw.match(/([A-Za-z][A-Za-z0-9]*)$/)
  if (hit && hit.index !== undefined) {
    return raw.slice(0, hit.index) + fn.name + '('
  }
  return raw + fn.name + '('
}
