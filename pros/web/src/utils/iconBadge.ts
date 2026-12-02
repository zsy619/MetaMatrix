/**
 * 徽标型图标判定。
 *
 * 「数字与字母」分组里的数字 0~99、字母 A~Z 不是 Unicode 字形，
 * 而是由 CSS 徽标渲染（数字＝品牌蓝圆角方块，字母＝靛紫圆形）。
 * 它们存进库的就是普通文本（"A" / "42"），
 * 所以**任何**展示位都必须先过这里判定，
 * 否则选择器里看着是彩色徽标，选完落到页面上就退化成白底黑字纯文本。
 */

import { ICON_SEARCH } from '../components/common/iconData'

export type IconBadgeKind = 'number' | 'letter' | 'square' | 'city' | 'text'

/** 字符 → 徽标类型（构建期一次建表，运行时 O(1)）。 */
const BADGE_BY_CHAR: Map<string, IconBadgeKind> = new Map(
  ICON_SEARCH.filter((item) => item.badge).map((item) => [item.char, item.badge as IconBadgeKind]),
)

/** 原生方块字母家族起点：U+1F170 = NEGATIVE SQUARED LATIN CAPITAL LETTER A。 */
const NATIVE_SQUARE_START = 0x1f170

/**
 * 原生方块字母（🅐~🅩）在系统 emoji 字体里只有 A/B/O/P 是彩色方块，
 * C~Z 是黑底白字，格式不统一；这里统一改走 CSS 方块徽标渲染，
 * 26 个字母格式完全一致。判断只看码点，与是否带变体选择符无关。
 */
function nativeSquareLetter(char: string): string | null {
  const code = char.codePointAt(0) ?? 0
  if (code < NATIVE_SQUARE_START || code > NATIVE_SQUARE_START + 25) return null
  return String.fromCharCode(65 + (code - NATIVE_SQUARE_START))
}

/**
 * 判断一个图标值是否是徽标型（数字 / 字母）。
 *
 * @param char 图标值（库里存的原始字符串）
 * @returns 徽标类型；不是徽标型返回 null
 */
export function iconBadgeKind(char: string | null | undefined): IconBadgeKind | null {
  if (!char) return null
  return BADGE_BY_CHAR.get(char) ?? (nativeSquareLetter(char) ? 'square' : null)
}

/**
 * 徽标里要显示的文本。
 *
 * 数字 / 字母徽标的文本就是图标值本身；
 * 方块字母要显示的是纯字母（A~Z），不能把 🅐 这类字形再塞进方块里。
 */
export function iconBadgeText(char: string | null | undefined, kind: IconBadgeKind): string {
  if (!char) return ''
  if (kind === 'square') return nativeSquareLetter(char) ?? char
  return char
}

/** 徽标型图标数量（自测用：与「数字与字母」分组的徽标条目数一致）。 */
export const ICON_BADGE_TOTAL = BADGE_BY_CHAR.size
