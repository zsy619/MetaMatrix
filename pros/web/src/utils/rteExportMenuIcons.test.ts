import { describe, expect, it } from 'vitest'
import { ICON_SEARCH } from '../components/common/iconData'
import {
  EXPORT_MENU_ICONS,
  IMPORT_MENU_ICONS,
  RTE_MENU_ICON_SIZE,
} from './rteExportMenuIcons'

const library = new Set(ICON_SEARCH.map(item => item.char))

describe('导入 / 导出菜单图标', () => {
  it('每个图标都真实存在于系统图标库（不会渲染成豆腐块）', () => {
    for (const [key, char] of Object.entries({ ...EXPORT_MENU_ICONS, ...IMPORT_MENU_ICONS })) {
      expect(library.has(char), `${key} 的图标 ${char} 不在系统图标库里`).toBe(true)
    }
  })

  it('同一菜单内图标不重复，避免「看着一样不知道选哪个」', () => {
    const exportChars = Object.values(EXPORT_MENU_ICONS)
    expect(new Set(exportChars).size).toBe(exportChars.length)
    const importChars = Object.values(IMPORT_MENU_ICONS)
    expect(new Set(importChars).size).toBe(importChars.length)
  })

  it('图标尺寸为正整数，便于直接作为行内尺寸使用', () => {
    expect(Number.isInteger(RTE_MENU_ICON_SIZE)).toBe(true)
    expect(RTE_MENU_ICON_SIZE).toBeGreaterThan(0)
  })
})
