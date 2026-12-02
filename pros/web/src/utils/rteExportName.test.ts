import { describe, expect, it } from 'vitest'
import { exportFileBasename } from './rteExportName'

describe('导出文件名', () => {
  it('用当前名称，保留空格和中文', () => {
    expect(exportFileBasename('  项目 周报  ')).toBe('项目 周报')
  })

  it('去掉文件名里不能出现的字符', () => {
    expect(exportFileBasename('方案:甲/乙?')).toBe('方案 甲 乙')
  })

  it('没有名称时用未命名文档', () => {
    expect(exportFileBasename('   ')).toBe('未命名文档')
  })
})
