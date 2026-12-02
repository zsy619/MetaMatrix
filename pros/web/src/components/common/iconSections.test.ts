import { describe, expect, it } from 'vitest'
import { GROUP_SECTIONS } from './iconSections'
import { ICON_GROUPS } from './iconData'
import { FLAG_CONTINENT, FLAG_CONTINENT_LABELS } from './flagContinents'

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
    expect(cn?.section).toBe('亚洲')
    expect(us?.section).toBe('美洲')
    expect(tw?.section).toBe('亚洲')
  })

  it('旗帜分组覆盖全部国家与地区，不留「其它旗帜」', () => {
    const flags = ICON_GROUPS.find((group) => group.key === 'flags')!
    const codeOf = (name: string) => name.replace(/^flag-/, '')
    // 国家 / 地区必须落到某个大洲；非国家的旗帜（海盗旗、彩虹旗等）落到「国际组织与其他旗帜」
    const missing = flags.items.filter((item) => {
      const code = codeOf(item.name)
      return !FLAG_CONTINENT[code] && code !== 'rainbow-flag'
        && !['crossed flags', 'transgender flag', 'waving white flag', 'pirate flag',
          'waving black flag', 'triangular flag on post'].includes(code)
    })
    expect(missing.map((item) => item.name), '有国家 / 地区没有归入大洲').toEqual([])
    const orphan = flags.items.filter((item) => item.section === '其它旗帜')
    expect(orphan.map((item) => item.name)).toEqual([])
  })

  it('五大洲小节顺序固定，每个小节都非空', () => {
    const flags = ICON_GROUPS.find((group) => group.key === 'flags')!
    const labels = flags.items.map((item) => item.section!)
    const order = FLAG_CONTINENT_LABELS.map((item) => item.label)
    const seen = labels.filter((label, index) => label !== labels[index - 1])
    expect(seen).toEqual(seen.slice().sort((a, b) => order.indexOf(a) - order.indexOf(b)))
    for (const label of order) {
      expect(labels.filter((item) => item === label).length, `小节 ${label} 是空的`).toBeGreaterThan(0)
    }
  })
})

