import { describe, expect, it } from 'vitest'
import { formatDate, formatDateTime, formatRelative, formatTime } from './formatDate'

const AT = '2026-12-04T09:07:24.000Z'

describe('formatDate 家族', () => {
  it('空值与非法值返回兜底而不是 Invalid Date', () => {
    expect(formatDateTime(null)).toBe('')
    expect(formatDateTime(undefined)).toBe('')
    expect(formatDateTime('')).toBe('')
    expect(formatDateTime('not-a-date')).toBe('')
    expect(formatDateTime('not-a-date', { fallback: '—' })).toBe('—')
    expect(formatDate(null)).toBe('')
    expect(formatTime(null)).toBe('')
    expect(formatRelative(null)).toBe('')
  })

  it('固定时区后同一时刻的输出与运行机器时区无关', () => {
    const utc = formatDateTime(AT, { locale: 'zh-CN', timeZone: 'UTC' })
    const shanghai = formatDateTime(AT, { locale: 'zh-CN', timeZone: 'Asia/Shanghai' })
    expect(utc).toContain('09:07:24')
    expect(shanghai).toContain('17:07:24')
    expect(utc).not.toBe(shanghai)
  })

  it('三种样式各自只输出该有的部分', () => {
    const opts = { locale: 'zh-CN', timeZone: 'UTC' }
    expect(formatDate(AT, opts)).toBe('2026/12/04')
    expect(formatTime(AT, opts)).toBe('09:07:24')
    expect(formatDateTime(AT, opts)).toBe('2026/12/04 09:07:24')
  })

  it('非法时区不抛异常，退回本地格式', () => {
    expect(() => formatDateTime(AT, { timeZone: 'Not/AZone' })).not.toThrow()
    expect(formatDateTime(AT, { timeZone: 'Not/AZone' })).not.toBe('')
  })

  it('相对时间在一周内给相对值，超过一周退回绝对日期', () => {
    const now = new Date('2026-12-04T09:07:24.000Z')
    const threeMin = new Date(now.getTime() - 180_000)
    expect(formatRelative(threeMin, { now, locale: 'zh-CN' })).toContain('3')
    const tenDays = new Date(now.getTime() - 10 * 24 * 3600_000)
    expect(formatRelative(tenDays, { now, locale: 'zh-CN', timeZone: 'UTC' })).toBe('2026/11/24')
  })
})
