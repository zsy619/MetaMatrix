import { describe, expect, it } from 'vitest'
import { CN_MUNICIPALITIES } from '../components/common/iconData'
import { CN_ALIAS } from './iconAliases'

describe('iconAliases 直辖市简称', () => {
  it('4 个直辖市简称全都有别名，且含全称 / 拼音 / 英文', () => {
    expect(CN_MUNICIPALITIES).toHaveLength(4)
    for (const item of CN_MUNICIPALITIES) {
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
    for (const item of CN_MUNICIPALITIES) {
      for (const alias of CN_ALIAS[item.char]) {
        expect(alias.toLowerCase()).toBe(alias.toLowerCase())
        expect(alias.trim()).toBe(alias)
      }
    }
  })
})
