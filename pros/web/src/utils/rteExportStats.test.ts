import assert from 'node:assert/strict'
import {
  buildExportStats,
  estimatePages,
  formatExportStats,
} from './rteExportStats.ts'

// 页数折算：正文 900 字一页，图半页，表格四分之一页。
assert.equal(estimatePages(0, 0, 0), 1, '空文档也按 1 页算')
assert.equal(estimatePages(900, 0, 0), 1)
assert.equal(estimatePages(901, 0, 0), 2)
assert.equal(estimatePages(0, 2, 0), 1)
assert.equal(estimatePages(0, 3, 0), 2, '三张图折半页 = 1.5 → 进位 2')
assert.equal(estimatePages(0, 0, 4), 1)
assert.equal(estimatePages(0, 0, 5), 2, '五个表格折 1.25 页 → 进位 2')

// buildExportStats：缺省值补 0，负数收敛到 0。
const empty = buildExportStats({})
assert.equal(empty.chars, 0)
assert.equal(empty.images, 0)
assert.equal(empty.tables, 0)
assert.equal(empty.paragraphs, 0)
assert.equal(empty.pages, 1)

const full = buildExportStats({ chars: 1800, images: 4, tables: 2, paragraphs: 12 })
assert.equal(full.chars, 1800)
assert.equal(full.images, 4)
assert.equal(full.tables, 2)
assert.equal(full.paragraphs, 12)
assert.equal(full.pages, 5, '2 页正文 + 2 页图 + 0.5 页表 = 4.5 → 进位 5')

// 摘要文案：图 / 表为 0 时不出现。
assert.equal(formatExportStats(full), '约 5 页 · 1800 字 · 4 图 · 2 表')
assert.equal(formatExportStats(empty), '约 1 页 · 0 字')

console.log('rteExportStats 测试通过')
