/**
 * 画布「导出能力矩阵」：逐模板回答「能不能导 SVG」。
 *
 * 外壳能力（导出 PNG / SVG）对全部模板生效，但 SVG 导出只对**自己画了矢量图**的模板有意义；
 * 纯 HTML 排版的模板导 SVG 只能给出一张没有样式的图，所以走 PNG。
 *
 * 这里不靠人工维护清单，而是从模板源码里判定：
 * 模板里出现 `<svg` → 可导 SVG；否则只能导 PNG。
 * 注册表里登记了哪些模板，也从注册表源码里读，避免「加了模板忘了登记」。
 */

/** 导出方式。 */
export type CanvasExportMode = 'svg' | 'png'

export type CanvasExportRow = {
  /** 模板 key（注册表里的标识）。 */
  key: string
  /** 模板组件文件名。 */
  file: string
  /** 可用的导出方式。 */
  mode: CanvasExportMode
}

/** 模板源码里出现 `<svg` 就认为可以导矢量。 */
export function classifyCanvasExport(source: string): CanvasExportMode {
  return /<svg[\s>]/i.test(source) ? 'svg' : 'png'
}

/** 从注册表源码里抽出登记过的模板组件文件名（`import('./Xxx.vue')`）。 */
export function parseRegistryTemplateFiles(registrySource: string): string[] {
  const out: string[] = []
  const re = /import\('\.\/([A-Za-z0-9_.-]+\.vue)'\)/g
  let match = re.exec(registrySource)
  while (match) {
    const file = match[1]!
    if (!out.includes(file)) out.push(file)
    match = re.exec(registrySource)
  }
  return out
}

/** 生成导出能力矩阵。 */
export function buildCanvasExportMatrix(
  files: string[],
  readSource: (file: string) => string,
): CanvasExportRow[] {
  return files.map((file) => ({
    key: file.replace(/\.vue$/, ''),
    file,
    mode: classifyCanvasExport(readSource(file)),
  }))
}

/** 矩阵摘要，给命令行脚本与测试用。 */
export function summarizeCanvasExportMatrix(rows: CanvasExportRow[]): {
  total: number
  svg: number
  png: number
} {
  return {
    total: rows.length,
    svg: rows.filter((row) => row.mode === 'svg').length,
    png: rows.filter((row) => row.mode === 'png').length,
  }
}
