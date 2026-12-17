import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  buildCanvasExportMatrix,
  classifyCanvasExport,
  parseRegistryTemplateFiles,
  summarizeCanvasExportMatrix,
} from './canvasExportMatrix'

const dir = join(__dirname)
const registrySource = readFileSync(join(dir, 'canvasRegistry.ts'), 'utf8')

describe('画布导出能力矩阵', () => {
  it('注册表里登记的模板都能被解析出来', () => {
    const files = parseRegistryTemplateFiles(registrySource)
    expect(files.length).toBeGreaterThan(50)
    expect(files).toContain('DualTriangleCanvas.vue')
  })

  it('按源码判定 SVG / PNG', () => {
    expect(classifyCanvasExport('<template><svg width="10"></svg></template>')).toBe('svg')
    expect(classifyCanvasExport('<template><div>纯 HTML</div></template>')).toBe('png')
  })

  it('每个登记模板都在磁盘上存在，且矩阵覆盖完整', () => {
    const files = parseRegistryTemplateFiles(registrySource)
    const onDisk = new Set(readdirSync(dir).filter((name) => name.endsWith('.vue')))
    for (const file of files) {
      expect(onDisk.has(file), `模板文件缺失：${file}`).toBe(true)
    }
    const rows = buildCanvasExportMatrix(files, (file) => readFileSync(join(dir, file), 'utf8'))
    expect(rows).toHaveLength(files.length)
    const summary = summarizeCanvasExportMatrix(rows)
    expect(summary.total).toBe(files.length)
    expect(summary.svg + summary.png).toBe(summary.total)
    // 现状：84 个模板里只有一部分自己画了矢量图（其余是 HTML/CSS 排版，只能导 PNG）。
    // 这里设一条下限，防止模板改动时把矢量能力整体丢掉。
    expect(summary.svg).toBeGreaterThanOrEqual(20)
  })
})
