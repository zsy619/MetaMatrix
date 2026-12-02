import { describe, expect, it } from 'vitest'
import { ICON_BADGE_TOTAL, iconBadgeKind, iconBadgeText } from './iconBadge'

describe('iconBadge', () => {
  it('数字 0~99 判为 number 徽标', () => {
    expect(iconBadgeKind('0')).toBe('number')
    expect(iconBadgeKind('9')).toBe('number')
    expect(iconBadgeKind('42')).toBe('number')
    expect(iconBadgeKind('99')).toBe('number')
  })

  it('字母 A~Z 判为 letter 徽标', () => {
    expect(iconBadgeKind('A')).toBe('letter')
    expect(iconBadgeKind('M')).toBe('letter')
    expect(iconBadgeKind('Z')).toBe('letter')
  })

  it('非徽标字符返回 null', () => {
    expect(iconBadgeKind('📁')).toBeNull()
    expect(iconBadgeKind('0️⃣')).toBeNull()
    expect(iconBadgeKind('a')).toBeNull()
    expect(iconBadgeKind('')).toBeNull()
    expect(iconBadgeKind(null)).toBeNull()
    expect(iconBadgeKind(undefined)).toBeNull()
  })

  it('方块字母 A~Z 判为 square 徽标，且显示文本是纯字母', () => {
    for (let index = 0; index < 26; index++) {
      const char = String.fromCodePoint(0x1f170 + index)
      expect(iconBadgeKind(char)).toBe('square')
      expect(iconBadgeKind(char + '️')).toBe('square')
      expect(iconBadgeText(char, 'square')).toBe(String.fromCharCode(65 + index))
    }
  })

  it('中国直辖市简称判为 city 徽标', () => {
    for (const char of ['京', '沪', '津', '渝']) {
      expect(iconBadgeKind(char)).toBe('city')
      expect(iconBadgeText(char, 'city')).toBe(char)
    }
  })

  it('130 个徽标字符全部可判定，且没有把纯文本 emoji 误判进来', () => {
    const chars = [
      ...Array.from({ length: 100 }, (_, index) => String(index)),
      ...Array.from({ length: 26 }, (_, index) => String.fromCharCode(65 + index)),
    ]
    expect(chars.every((char) => iconBadgeKind(char) !== null)).toBe(true)
    expect(ICON_BADGE_TOTAL).toBe(130)
  })
})
