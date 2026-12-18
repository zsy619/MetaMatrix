import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const css = readFileSync(
  new URL('../components/rte/styles/editor.global.css', import.meta.url),
  'utf8',
)

// 长文才开启离屏渲染裁剪：规则挂在 .rte-root.is-long-doc 上。
assert.ok(
  css.includes('.rte-root.is-long-doc .ProseMirror > *'),
  '缺少长文离屏渲染裁剪规则（.rte-root.is-long-doc）',
)
assert.ok(css.includes('content-visibility: auto'), '缺少 content-visibility: auto')
assert.ok(css.includes('contain-intrinsic-size: auto'), '缺少 contain-intrinsic-size 占位高度')

// 导出宿主必须关掉裁剪，否则离屏块在 PDF / 图片里会是空白。
assert.ok(
  css.includes('[data-rte-export-host] .ProseMirror > *'),
  '导出宿主缺少 content-visibility 豁免规则',
)
assert.ok(
  css.includes('@media print'),
  '缺少打印场景的渲染规则',
)

console.log('rteLongDocRendering ok')

