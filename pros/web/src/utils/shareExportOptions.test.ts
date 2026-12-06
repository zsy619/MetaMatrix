import { describe, expect, it } from 'vitest'
import {
  shareExportAllowed,
  shareExportFileName,
  shareExportFormats,
  shareExportLabel,
} from './shareExportOptions'

describe('分享页导出白名单', () => {
  it('完全禁止导出时不展示任何格式', () => {
    expect(shareExportFormats({ exportsBlocked: true, allowedExports: ['pdf'] })).toEqual([])
  })

  it('白名单为空时默认不提供导出入口', () => {
    expect(shareExportFormats({ allowedExports: [] })).toEqual([])
    expect(shareExportFormats(null)).toEqual([])
    expect(shareExportFormats(undefined)).toEqual([])
  })

  it('只给名单内的格式，并按固定顺序排列', () => {
    const got = shareExportFormats({ allowedExports: ['epub', 'pdf', 'pdf', 'none', 'xxx'] })
    expect(got).toEqual(['pdf', 'epub'])
    expect(shareExportAllowed({ allowedExports: ['pdf'] }, 'pdf')).toBe(true)
    expect(shareExportAllowed({ allowedExports: ['pdf'] }, 'docx')).toBe(false)
  })

  it('文件名去掉非法字符并补扩展名', () => {
    expect(shareExportFileName('季度/复盘:第一版', 'md')).toBe('季度_复盘_第一版.md')
    expect(shareExportFileName('  ', 'pdf')).toBe('未命名文档.pdf')
    expect(shareExportLabel('docx')).toBe('Word')
  })
})
