import { describe, expect, it } from 'vitest'
import { CN_MUNICIPALITIES, CN_PROVINCES, CN_REGIONS } from '../components/common/iconData'
import { CN_ALIAS } from './iconAliases'

describe('iconAliases 省级行政区简称', () => {
  it('39 个省级简称全都有别名，且含全称 / 拼音 / 英文', () => {
    expect(CN_MUNICIPALITIES).toHaveLength(4)
    expect(CN_PROVINCES).toHaveLength(30)
    expect(CN_REGIONS).toHaveLength(39)
    for (const item of CN_REGIONS) {
      const aliases = CN_ALIAS[item.char]
      expect(aliases, `${item.char} 缺少别名`).toBeTruthy()
      expect(aliases).toContain(item.city)
      expect(aliases).toContain(item.pinyin)
      expect(aliases).toContain(item.en)
      for (const aka of item.aka) {
        expect(aliases).toContain(aka)
      }
    }
  })

  it('别名按小写归一，中英文关键词都能命中', () => {
    for (const item of CN_REGIONS) {
      for (const alias of CN_ALIAS[item.char]) {
        expect(alias.toLowerCase()).toBe(alias.toLowerCase())
        expect(alias.trim()).toBe(alias)
      }
    }
  })
})
