import { describe, expect, it } from 'vitest'
import { GROUP_SECTIONS } from './iconSections'
import { ICON_GROUPS } from './iconData'

describe('iconSections 图标小节细分', () => {
  it('每个主分组都配置了小节规则，且小节名不重复', () => {
    const groups = ['favorites', 'smileys', 'people', 'animals', 'food', 'travel', 'activities', 'objects', 'symbols', 'arrows', 'shapes', 'status', 'tech', 'math', 'office', 'finance']
    for (const key of groups) {
      const rules = GROUP_SECTIONS[key]
      expect(rules, `分组 ${key} 缺少小节规则`).toBeTruthy()
      expect(rules.length, `分组 ${key} 的小节太少`).toBeGreaterThanOrEqual(3)
      const labels = rules.map((rule) => rule.label)
      expect(new Set(labels).size, `分组 ${key} 存在重复小节名`).toBe(labels.length)
      for (const rule of rules) {
        expect(rule.keywords.length, `小节 ${rule.label} 没有关键词`).toBeGreaterThan(0)
      }
    }
  })

  it('分组里的图标全部落在某个小节，且同小节连续排列', () => {
    for (const group of ICON_GROUPS) {
      if (!GROUP_SECTIONS[group.key]) continue
      for (const item of group.items) {
        expect(item.section, `${group.key} / ${item.name} 没有小节`).toBeTruthy()
      }
      const labels = group.items.map((item) => item.section)
      const runs = labels.filter((label, index) => label !== labels[index - 1]).length
      expect(runs, `分组 ${group.key} 的小节不连续`).toBe(new Set(labels).size)
    }
  })

  it('小节里不残留「其它」兜底（说明规则覆盖到位）', () => {
    const detailed = ['favorites', 'smileys', 'people', 'animals', 'food', 'travel', 'activities', 'objects', 'symbols', 'arrows', 'shapes', 'status', 'tech', 'math', 'office', 'finance']
    for (const key of detailed) {
      const group = ICON_GROUPS.find((item) => item.key === key)!
      const rest = group.items.filter((item) => item.section === '其它')
      expect(rest.map((item) => item.name), `分组 ${key} 还有未归类图标`).toEqual([])
    }
  })

  it('旗帜按大洲归类：中国国旗在亚洲，美国在美洲', () => {
    const flags = ICON_GROUPS.find((group) => group.key === 'flags')!
    const cn = flags.items.find((item) => item.name === 'cn')
    const us = flags.items.find((item) => item.name === 'us')
    const tw = flags.items.find((item) => item.name === 'flag-tw')
    expect(cn?.section).toBe('亚洲旗帜')
    expect(us?.section).toBe('美洲旗帜')
    expect(tw?.section).toBe('亚洲旗帜')
  })
})

