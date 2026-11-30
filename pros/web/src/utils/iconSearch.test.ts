import { describe, expect, it } from 'vitest'
import { ICON_SCORE, iconTextScore, rankIconResults } from './iconSearch'
import type { IconItem } from '../components/common/iconData'

const item = (char: string, name: string): IconItem => ({ char, name })

describe('iconSearch', () => {
  it('文本命中按「字符 > 名称」分档打分', () => {
    const star = item('⭐', 'star')
    expect(iconTextScore(star, '⭐')).toBe(ICON_SCORE.charExact)
    expect(iconTextScore(star, 'star')).toBe(ICON_SCORE.nameExact)
    expect(iconTextScore(star, 'sta')).toBe(ICON_SCORE.namePrefix)
    expect(iconTextScore(star, 'tar')).toBe(ICON_SCORE.nameIncludes)
    expect(iconTextScore(star, 'zzz')).toBe(0)
  })

  it('徽标图标支持按字符精确命中', () => {
    expect(iconTextScore(item('42', '数字 42'), '42')).toBe(ICON_SCORE.charExact)
    expect(iconTextScore(item('A', '字母 A'), 'a')).toBe(ICON_SCORE.charExact)
    expect(iconTextScore(item('07', '数字 07'), '数字')).toBe(ICON_SCORE.namePrefix)
  })

  it('排序把高分命中放前面，别名命中排在文本命中之后', () => {
    const result = rankIconResults(
      [
        { item: item('📄', 'page facing up'), aliasScore: 240 },
        { item: item('⭐', 'star') },
        { item: item('🌟', 'glowing star') },
      ],
      'star',
    )
    expect(result.map((entry) => entry.char)).toEqual(['⭐', '🌟', '📄'])
  })

  it('「常用」图标加权后压过同分的普通图标', () => {
    const result = rankIconResults(
      [
        { item: item('🌟', 'glowing star') },
        { item: item('⭐', 'star'), favorite: true },
      ],
      'star',
    )
    expect(result[0].char).toBe('⭐')
  })

  it('同分保持传入顺序（稳定排序）', () => {
    const result = rankIconResults(
      [
        { item: item('x', 'apple') },
        { item: item('y', 'avocado') },
        { item: item('z', 'apricot') },
      ],
      'a',
    )
    expect(result.map((entry) => entry.char)).toEqual(['x', 'y', 'z'])
  })

  it('空关键词不返回结果', () => {
    expect(rankIconResults([{ item: item('⭐', 'star') }], '  ')).toEqual([])
  })
})
