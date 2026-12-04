/**
 * 全站统一的时间格式化入口。
 *
 * 为什么要有这个文件：组件里散落的 `new Date(x).toLocaleString()` 有三个问题——
 * 1) 用的是**运行机器**的区域设置，同一份数据两台机器显示不同；
 * 2) 没有固定时区，跨时区协作者看到的时间对不上；
 * 3) 非法值会渲染成 "Invalid Date"，直接进 UI。
 *
 * 这里把「区域 + 时区 + 非法值兜底」收在一处，调用点只管挑样式。
 */

export type DateStyle = 'datetime' | 'date' | 'time'

export type FormatDateOptions = {
  /** 覆盖区域设置；默认取 `metamatrix:locale`，再退回 zh-CN。 */
  locale?: string
  /** 覆盖时区；默认取 `metamatrix:tz`，再退回运行机器时区。 */
  timeZone?: string
  /** 非法 / 空值时返回什么，默认空串。 */
  fallback?: string
}

const DEFAULT_LOCALE = 'zh-CN'

function readStored(key: string): string {
  if (typeof localStorage === 'undefined') return ''
  try {
    return localStorage.getItem(key) || ''
  } catch {
    // 隐私模式下 localStorage 会抛异常：时间格式化不能因此失败。
    return ''
  }
}

/** 解析输入；无法解析时返回 null，绝不返回 Invalid Date。 */
function toDate(value: unknown): Date | null {
  if (value == null || value === '') return null
  const date = value instanceof Date ? value : new Date(value as string | number)
  return Number.isNaN(date.getTime()) ? null : date
}

function resolveOptions(options?: FormatDateOptions) {
  return {
    locale: options?.locale || readStored('metamatrix:locale') || DEFAULT_LOCALE,
    timeZone: options?.timeZone || readStored('metamatrix:tz') || undefined,
  }
}

/** 日期 + 时间：`2026/12/4 17:07:24`。 */
export function formatDateTime(value: unknown, options?: FormatDateOptions): string {
  const date = toDate(value)
  if (!date) return options?.fallback ?? ''
  const { locale, timeZone } = resolveOptions(options)
  try {
    return new Intl.DateTimeFormat(locale, {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
      timeZone,
    }).format(date)
  } catch {
    // 时区标识非法时 Intl 会抛：退回不带时区的本地格式，不让调用点炸掉。
    return date.toLocaleString(locale)
  }
}

/** 只有日期：`2026/12/4`。 */
export function formatDate(value: unknown, options?: FormatDateOptions): string {
  const date = toDate(value)
  if (!date) return options?.fallback ?? ''
  const { locale, timeZone } = resolveOptions(options)
  try {
    return new Intl.DateTimeFormat(locale, {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      timeZone,
    }).format(date)
  } catch {
    return date.toLocaleDateString(locale)
  }
}

/** 只有时间：`17:07:24`。 */
export function formatTime(value: unknown, options?: FormatDateOptions): string {
  const date = toDate(value)
  if (!date) return options?.fallback ?? ''
  const { locale, timeZone } = resolveOptions(options)
  try {
    return new Intl.DateTimeFormat(locale, {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
      timeZone,
    }).format(date)
  } catch {
    return date.toLocaleTimeString(locale)
  }
}

const RELATIVE_UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 365 * 24 * 3600],
  ['month', 30 * 24 * 3600],
  ['day', 24 * 3600],
  ['hour', 3600],
  ['minute', 60],
]

/** 相对时间：`3 分钟前` / `2 天前`。超过一周退回绝对日期。 */
export function formatRelative(value: unknown, options?: FormatDateOptions & { now?: Date }): string {
  const date = toDate(value)
  if (!date) return options?.fallback ?? ''
  const now = options?.now ?? new Date()
  const diff = Math.round((date.getTime() - now.getTime()) / 1000)
  const abs = Math.abs(diff)
  if (abs > 7 * 24 * 3600) return formatDate(date, options)
  const { locale } = resolveOptions(options)
  try {
    const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
    for (const [unit, seconds] of RELATIVE_UNITS) {
      if (abs >= seconds) return rtf.format(Math.trunc(diff / seconds), unit)
    }
    return rtf.format(diff, 'second')
  } catch {
    return formatDateTime(date, options)
  }
}
