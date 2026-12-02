import { describe, expect, it } from 'vitest'
import {
  CN_MUNICIPALITIES,
  ICON_GROUP_ORDER,
  ICON_GROUPS,
  ICON_SEARCH,
  ICON_TOTAL,
} from './iconData'

/** 归一化：忽略 VS16 / ZWJ 变体，🏳 与 🏳️ 视为同一个图标。 */
const normalize = (char: string) => char.replace(/[\uFE0E\uFE0F\u200D]/g, '')

describe('iconData', () => {
  it('图标总数与搜索索引一致', () => {
    expect(ICON_TOTAL).toBe(ICON_SEARCH.length)
    // 「数字与字母」引用了「符号与标记」里的原有图标，分组条目之和会大于去重后的总数
    expect(ICON_TOTAL).toBeLessThanOrEqual(
      ICON_GROUPS.reduce((sum, g) => sum + g.items.length, 0),
    )
    expect(ICON_TOTAL).toBe(3641)
  })

  it('不存在重复字符（跨分组、组内都不重复）', () => {
    const seen = new Set<string>()
    for (const item of ICON_SEARCH) {
      const key = normalize(item.char)
      expect(seen.has(key), `重复图标 ${item.char} (${item.name})`).toBe(false)
      seen.add(key)
    }
  })

  it('不存在重复名称（视觉等价符号只保留一个）', () => {
    const seen = new Set<string>()
    for (const item of ICON_SEARCH) {
      const key = item.name.trim().toLowerCase()
      expect(seen.has(key), `重复名称 ${item.name}`).toBe(false)
      seen.add(key)
    }
  })

  it('每个分组都有标签且不为空', () => {
    for (const group of ICON_GROUPS) {
      expect(group.label).toBeTruthy()
      expect(group.items.length).toBeGreaterThan(0)
    }
  })

  it('每个分组不少于 100 个图标', () => {
    for (const group of ICON_GROUPS) {
      expect(group.items.length, `分组 ${group.label} 数量不足 100`).toBeGreaterThanOrEqual(100)
    }
  })

  it('图标规模不低于 3000', () => {
    expect(ICON_TOTAL).toBeGreaterThanOrEqual(3000)
  })

  it('分类顺序遵循 ICON_GROUP_ORDER，「常用」置顶', () => {
    expect(ICON_GROUPS.map((group) => group.key)).toEqual([...ICON_GROUP_ORDER])
    expect(ICON_GROUPS[0].key).toBe('favorites')
  })

  it('「数字与字母」分组含 00~99 与 A~Z', () => {
    const group = ICON_GROUPS.find((item) => item.key === 'digits')
    expect(group).toBeTruthy()

    const numbers = group!.items.filter((item) => item.badge === 'number')
    expect(numbers).toHaveLength(100)
    expect(numbers[0].char).toBe('0')
    expect(numbers[99].char).toBe('99')
    // 数字必须按数值升序，避免网格里出现 10 排在 1 前面的情况
    expect(numbers.map((item) => Number(item.char))).toEqual(
      Array.from({ length: 100 }, (_, index) => index),
    )

    const letters = group!.items.filter((item) => item.badge === 'letter')
    expect(letters).toHaveLength(26)
    expect(letters.map((item) => item.char).join('')).toBe('ABCDEFGHIJKLMNOPQRSTUVWXYZ')
  })

  it('「方块字母 A–Z」一整排 26 个：A~Z 连续、原有 A/B/O/P 原样复用', () => {
    const digits = ICON_GROUPS.find((group) => group.key === 'digits')!
    const squares = digits.items.filter((item) => item.section === '方块字母 A–Z')
    expect(squares).toHaveLength(26)
    // A~Z 连成一排（码位连续 U+1F170~U+1F189）
    expect(
      squares.map((item) => item.char.codePointAt(0)),
    ).toEqual(Array.from({ length: 26 }, (_, index) => 0x1f170 + index))

    // 原有 4 个：字符与名称都不改
    const originalNames = ['a', 'b', 'o2', 'parking']
    squares.forEach((item, index) => {
      if ([0, 1, 14, 15].includes(index)) {
        expect(item.name).toBe(originalNames[[0, 1, 14, 15].indexOf(index)])
      }
    })
    expect(squares[0].name).toBe('a')
    expect(squares[1].name).toBe('b')
    expect(squares[14].name).toBe('o2')
    expect(squares[15].name).toBe('parking')
    // 新增的 C~N / Q~Z 用可检索的名称
    expect(squares[2].name).toBe('方块字母 C')
    expect(squares[25].name).toBe('方块字母 Z')
  })

  it('原有 keycap 数字与字母按钮：原位保留，且同时出现在「数字与字母」面板', () => {
    const digits = ICON_GROUPS.find((group) => group.key === 'digits')!
    const symbols = ICON_GROUPS.find((group) => group.key === 'symbols')!

    const keycaps = ['0️⃣', '1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣']
    const letterButtons = ['🅰️', '🅱️', '🅾️', '🅿️']

    for (const char of [...keycaps, ...letterButtons]) {
      // 原位保留：仍在「符号与标记」里
      expect(symbols.items.some((item) => item.char === char), `符号与标记缺少 ${char}`).toBe(true)
      // 同时出现在「数字与字母」面板顶部
      expect(digits.items.some((item) => item.char === char), `数字与字母缺少 ${char}`).toBe(true)
    }

    // 引用而非复制：全库扁平索引里每个字符仍只有一条
    const keycapInIndex = ICON_SEARCH.filter((item) => /^([0-9])\u20E3$/.test(normalize(item.char)))
    expect(keycapInIndex).toHaveLength(10)
  })

  it('「数字与字母」分组以原有图标开头，徽标数字与徽标字母在后', () => {
    const digits = ICON_GROUPS.find((group) => group.key === 'digits')!
    expect(digits.items[0].section).toBe('原有 · 键帽数字 0–9')
    expect(digits.items[10].section).toBe('方块字母 A–Z')
    expect(digits.items[35].section).toBe('方块字母 A–Z')
    expect(digits.items[36].badge).toBe('number')
    expect(digits.items[36].char).toBe('0')
    expect(digits.items[135].char).toBe('99')
    expect(digits.items[136].badge).toBe('letter')
    expect(digits.items.length).toBe(162)
  })

  it('徽标图标都带小节标题：数字按十位分段、字母独立成节', () => {
    const badges = ICON_SEARCH.filter(
      (item) => item.badge === 'number' || item.badge === 'letter',
    )
    expect(badges.length).toBe(126)
    for (const badge of badges) {
      expect(['number', 'letter']).toContain(badge.badge)
      expect(badge.section).toBeTruthy()
    }

    const numberSections = badges
      .filter((item) => item.badge === 'number')
      .map((item) => item.section)
    expect(new Set(numberSections).size).toBe(10)
    expect(numberSections[0]).toBe('0–9')
    expect(numberSections[9]).toBe('0–9')
    expect(numberSections[10]).toBe('10–19')
    expect(numberSections[99]).toBe('90–99')

    const letterSections = new Set(
      badges.filter((item) => item.badge === 'letter').map((item) => item.section),
    )
    expect([...letterSections]).toEqual(['A–Z'])
  })

  it('中国直辖市简称：京/沪/津/渝 一个不缺，在「旅行与地点」分组，格式为城市徽标', () => {
    const travel = ICON_GROUPS.find((group) => group.key === 'travel')!
    const cities = travel.items.filter((item) => item.badge === 'city')
    expect(cities.map((item) => item.char).join('')).toBe('京沪津渝')
    // 权威清单：4 个直辖市，一个都不能漏
    expect(CN_MUNICIPALITIES.map((item) => item.char).join('')).toBe('京沪津渝')
    expect(CN_MUNICIPALITIES.map((item) => item.city)).toEqual([
      '北京',
      '上海',
      '天津',
      '重庆',
    ])
    expect(cities.map((item) => item.section)).toEqual([
      '中国直辖市简称',
      '中国直辖市简称',
      '中国直辖市简称',
      '中国直辖市简称',
    ])
    // 每条都有全称、拼音、英文和别称，检索不会漏
    for (const item of CN_MUNICIPALITIES) {
      expect(item.pinyin).toMatch(/^[a-z]+$/)
      expect(item.en).toMatch(/^[a-z]+$/)
      expect(item.aka.length).toBeGreaterThan(0)
    }
    // 名称带城市全称，便于按「北京」等关键词检索
    expect(cities.map((item) => item.name)).toEqual([
      '北京 京',
      '上海 沪',
      '天津 津',
      '重庆 渝',
    ])
  })
})
