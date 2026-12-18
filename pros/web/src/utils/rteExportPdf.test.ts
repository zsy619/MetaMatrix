// @vitest-environment happy-dom
/**
 * 导出安全测试不创建数百页真实 Canvas：
 * - 分页算法用纯高度验证 200 / 201 页及剩余正文；
 * - 位图预算在调用 html2canvas 前验证；
 * - 取消用可控的延迟栅格化任务验证，覆盖“取消后底层才返回”的竞态。
 */
import { describe, expect, it, vi } from 'vitest'
import type html2canvas from 'html2canvas'
import {
  ExportPixelBudgetError,
  assertRasterPixelBudget,
  buildFallbackHost,
  pickSafeRasterScale,
  planPdfSlices,
  rasterizeElementForExport,
  splitElementIntoLines,
  type ExportProgress,
} from './rteExportPdf'

describe('栅格化缩放比例挑选', () => {
  it('预算内保持原比例', () => {
    expect(pickSafeRasterScale(800, 600, 2, 64_000_000)).toBe(2)
  })

  it('超预算时降到 1 倍', () => {
    // 2 倍需要 66677760 像素，超过 64M 预算；1 倍只有 16669440 像素。
    expect(pickSafeRasterScale(4000, 10417, 2, 64_000_000)).toBe(1)
  })

  it('1 倍也放不下时返回 null', () => {
    expect(pickSafeRasterScale(20_000, 20_000, 2, 64_000_000)).toBeNull()
  })
})

function fakeElement(width = 100, height = 100): HTMLElement {
  return {
    scrollWidth: width,
    scrollHeight: height,
    clientWidth: width,
    clientHeight: height,
  } as HTMLElement
}

function fakeCanvas(width = 200, height = 200): HTMLCanvasElement {
  return { width, height } as HTMLCanvasElement
}

describe('PDF 分页完整性', () => {
  it('200 页边界完整规划，不把页数当作成功截断条件', () => {
    const slices = planPdfSlices({ canvasHeight: 20_000, pagePx: 100 })
    expect(slices).toHaveLength(200)
    expect(slices.every(height => height === 100)).toBe(true)
    expect(slices.reduce((sum, height) => sum + height, 0)).toBe(20_000)
  })

  it('201 页边界继续导出最后一页', () => {
    const slices = planPdfSlices({ canvasHeight: 20_100, pagePx: 100 })
    expect(slices).toHaveLength(201)
    expect(slices[200]).toBe(100)
    expect(slices.reduce((sum, height) => sum + height, 0)).toBe(20_100)
  })

  it('超过 200 页且末尾有余量时保留剩余内容', () => {
    const slices = planPdfSlices({ canvasHeight: 20_050, pagePx: 100 })
    expect(slices).toHaveLength(201)
    expect(slices.at(-1)).toBe(50)
    expect(slices.reduce((sum, height) => sum + height, 0)).toBe(20_050)
  })

  it('保留强制分页与软分页，同时覆盖全部正文高度', () => {
    const slices = planPdfSlices({
      canvasHeight: 260,
      pagePx: 100,
      forcedBreaks: [80],
      softBreak: (_startY, preferredEndY) => preferredEndY - 10,
    })
    // 第一页走显式分页；第二页在 170 处软分页；最后的 90px 必须形成尾页。
    expect(slices).toEqual([80, 90, 90])
    expect(slices.reduce((sum, height) => sum + height, 0)).toBe(260)
  })

  it('页边界落在图片内部时把整图挪到下一页，不切开', () => {
    const slices = planPdfSlices({
      canvasHeight: 1000,
      pagePx: 200,
      // 图片从第 1 页中段（y=120）开始，到 y=320 结束，跨过了 200 的页边界。
      keepTogether: [{ top: 120, bottom: 320 }],
    })
    // 第 1 页在图片上沿（120）断开 → 整图落在第 2 页。
    expect(slices[0]).toBe(120)
    expect(slices.reduce((sum, height) => sum + height, 0)).toBe(1000)
  })

  it('图片在本页放得下时切到图片下沿，整图留在本页', () => {
    const slices = planPdfSlices({
      canvasHeight: 1000,
      pagePx: 400,
      // 软分页把边界提前到 250，落在图片（100~260）内部。
      softBreak: () => 250,
      keepTogether: [{ top: 100, bottom: 260 }],
    })
    expect(slices[0]).toBe(260)
    expect(slices.reduce((sum, height) => sum + height, 0)).toBe(1000)
  })

  it('高于一页的图片照常切开（放不下时无法避免）', () => {
    const slices = planPdfSlices({
      canvasHeight: 1000,
      pagePx: 200,
      keepTogether: [{ top: 50, bottom: 600 }],
    })
    expect(slices[0]).toBe(200)
    expect(slices.reduce((sum, height) => sum + height, 0)).toBe(1000)
  })

  it('图片不在边界附近时不影响分页', () => {
    const slices = planPdfSlices({
      canvasHeight: 600,
      pagePx: 200,
      keepTogether: [{ top: 10, bottom: 90 }],
    })
    expect(slices).toEqual([200, 200, 200])
  })

  it('页边界落在表格行内部时把整行挪到下一页，不拦腰切断', () => {
    const slices = planPdfSlices({
      canvasHeight: 1000,
      pagePx: 200,
      // 一行表格数据从 y=150 开始，到 y=230 结束，跨过了 200 的页边界。
      keepTogether: [{ top: 150, bottom: 230 }],
    })
    expect(slices[0]).toBe(150)
    expect(slices.reduce((sum, height) => sum + height, 0)).toBe(1000)
  })

  it('表格行在本页放得下时切到行下沿，整行留在本页', () => {
    const slices = planPdfSlices({
      canvasHeight: 1000,
      pagePx: 400,
      softBreak: () => 200,
      keepTogether: [{ top: 150, bottom: 230 }],
    })
    expect(slices[0]).toBe(230)
    expect(slices.reduce((sum, height) => sum + height, 0)).toBe(1000)
  })

  it('高于一页的表格行照常切开（放不下时无法避免）', () => {
    const slices = planPdfSlices({
      canvasHeight: 1000,
      pagePx: 200,
      keepTogether: [{ top: 50, bottom: 600 }],
    })
    expect(slices[0]).toBe(200)
    expect(slices.reduce((sum, height) => sum + height, 0)).toBe(1000)
  })
})

describe('PNG / PDF 栅格化预算与取消', () => {
  it('预栅格化超预算时先降到 1 倍而不是直接失败', async () => {
    const rasterize = vi.fn(async (_element: HTMLElement, _options?: unknown) => fakeCanvas())
    await rasterizeElementForExport(
      fakeElement(1_000, 1_000),
      { scale: 2, maxPixels: 1_000_000 },
      rasterize as unknown as typeof html2canvas,
    )
    expect(rasterize).toHaveBeenCalledTimes(1)
    const usedOptions = rasterize.mock.calls[0]?.[1] as { scale: number } | undefined
    expect(usedOptions?.scale).toBe(1)
  })

  it('1 倍仍超预算时明确报错且不调用重型栅格化', async () => {
    const rasterize = vi.fn(async () => fakeCanvas())
    const promise = rasterizeElementForExport(
      fakeElement(2_000, 2_000),
      { scale: 2, maxPixels: 1_000_000 },
      rasterize as unknown as typeof html2canvas,
    )
    await expect(promise).rejects.toBeInstanceOf(ExportPixelBudgetError)
    await expect(promise).rejects.toThrow('未生成不完整文件')
    expect(rasterize).not.toHaveBeenCalled()
  })

  it('真实 Canvas 尺寸超过预算时同样拒绝，不静默缩小内容', () => {
    expect(() => assertRasterPixelBudget(2_001, 500, 1, 1_000_000)).toThrow(ExportPixelBudgetError)
  })

  it('底层栅格化在取消后才完成时仍返回 AbortError', async () => {
    const controller = new AbortController()
    let finishRasterize!: (canvas: HTMLCanvasElement) => void
    const rasterize = vi.fn(
      () => new Promise<HTMLCanvasElement>(resolve => {
        finishRasterize = resolve
      }),
    )
    const pending = rasterizeElementForExport(
      fakeElement(),
      { scale: 2, signal: controller.signal },
      rasterize as unknown as typeof html2canvas,
    )
    expect(rasterize).toHaveBeenCalledTimes(1)

    controller.abort()
    finishRasterize(fakeCanvas())
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('元素没有宽度时按纸宽栅格化，结果仍是 0 宽就改到离屏纸上再截', async () => {
    const el = document.createElement('div')
    el.textContent = '甲'
    Object.defineProperty(el, 'scrollWidth', { configurable: true, get: () => 0 })
    Object.defineProperty(el, 'clientWidth', { configurable: true, get: () => 0 })
    Object.defineProperty(el, 'offsetWidth', { configurable: true, get: () => 0 })
    el.getBoundingClientRect = () => ({ width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0, x: 0, y: 0, toJSON() { return {} } })
    const calls: number[] = []
    const rasterize = vi.fn(async () => {
      calls.push(1)
      return fakeCanvas(calls.length === 1 ? 0 : 120, 40)
    })
    const canvas = await rasterizeElementForExport(
      el,
      { scale: 1, maxPixels: 2_000_000 },
      rasterize as unknown as typeof html2canvas,
    )
    expect(canvas.width).toBe(120)
    expect(rasterize).toHaveBeenCalledTimes(2)
    const firstCall = rasterize.mock.calls[0] as unknown as [unknown, { windowWidth?: number }] | undefined
    expect(firstCall?.[1]?.windowWidth).toBe(794)
    expect(document.querySelector('[data-rte-export-host]')).toBeNull()
  })

  it('已取消任务不会启动栅格化，正常任务会报告实际阶段进度', async () => {
    const cancelled = new AbortController()
    cancelled.abort()
    const rasterize = vi.fn(async () => fakeCanvas())
    await expect(
      rasterizeElementForExport(
        fakeElement(),
        { signal: cancelled.signal },
        rasterize as unknown as typeof html2canvas,
      ),
    ).rejects.toMatchObject({ name: 'AbortError' })
    expect(rasterize).not.toHaveBeenCalled()

    const progress: ExportProgress[] = []
    await rasterizeElementForExport(
      fakeElement(),
      { scale: 2, maxPixels: 40_000, onProgress: value => progress.push(value) },
      rasterize as unknown as typeof html2canvas,
    )
    expect(progress.map(value => value.phase)).toEqual(['prepare', 'rasterize', 'rasterize'])
    expect(progress.at(-1)).toMatchObject({ completed: 1, percent: 90 })
  })
})

describe('PNG 横向完整宽度', () => {
  it('传入的内容宽会写进 html2canvas 的画布宽度', async () => {
    const rasterize = vi.fn(async () => fakeCanvas(1800, 200))
    await rasterizeElementForExport(
      fakeElement(700, 200),
      { scale: 1, captureWidth: 900 },
      rasterize as unknown as typeof html2canvas,
    )
    const used = (rasterize.mock.calls[0] as unknown as [unknown, { width?: number }] | undefined)?.[1]
    expect(used?.width).toBe(900)
  })
})

describe('零宽兜底宿主', () => {
  it('保留正文所在的排版链路，不会退化成裸 div', () => {
    const root = document.createElement('div')
    root.className = 'rte-root'
    root.setAttribute('data-v-8f9639ab', '')
    const prose = document.createElement('div')
    prose.className = 'tiptap ProseMirror rte-prose'
    prose.innerHTML = '<p>正文</p>'
    root.appendChild(prose)
    document.body.appendChild(root)

    const host = buildFallbackHost(prose, 794, 600)
    try {
      // 兜底宿主必须仍然带 .rte-root 与 scoped 标记，
      // 否则排版规则失效，标题会退回浏览器默认字号。
      expect(host.querySelector('.rte-root[data-v-8f9639ab]')).toBeTruthy()
      expect(host.querySelector('.ProseMirror')).toBeTruthy()
      expect(host.querySelector('.ProseMirror')!.textContent).toContain('正文')
    } finally {
      host.remove()
    }
  })
})

describe('文字层按行拆分', () => {
  it('把多行段落拆成行，且阅读顺序与原文一致', () => {
    const para = document.createElement('p')
    para.textContent = '第一行内容\n第二行内容\n第三行内容'
    document.body.appendChild(para)
    try {
      const lines = splitElementIntoLines(para)
      expect(lines.length).toBeGreaterThan(0)
      expect(lines.map(line => line.text).join('')).toContain('第一行内容')
      // 拆分不得丢字，也不得打乱顺序（行与行之间允许有空白分隔）。
      const joined = lines.map(line => line.text).join('')
      expect(joined.replace(/\s+/g, '')).toBe('第一行内容第二行内容第三行内容')
    } finally {
      para.remove()
    }
  })

  it('空段落不产生行', () => {
    const para = document.createElement('p')
    para.textContent = '   '
    document.body.appendChild(para)
    try {
      expect(splitElementIntoLines(para)).toEqual([])
    } finally {
      para.remove()
    }
  })

  it('行内混排（加粗 + 代码）时文字不丢、不乱序', () => {
    const para = document.createElement('p')
    const strong = document.createElement('strong')
    strong.textContent = '强调'
    const code = document.createElement('code')
    code.textContent = 'code'
    para.append('前文', strong, '中间', code, '后文')
    document.body.appendChild(para)
    try {
      const joined = splitElementIntoLines(para)
        .map(line => line.text)
        .join('')
      expect(joined).toContain('前文')
      expect(joined).toContain('强调')
      expect(joined).toContain('中间')
      expect(joined).toContain('code')
      expect(joined).toContain('后文')
      expect(joined.indexOf('前文')).toBeLessThan(joined.indexOf('强调'))
      expect(joined.indexOf('强调')).toBeLessThan(joined.indexOf('中间'))
      expect(joined.indexOf('中间')).toBeLessThan(joined.indexOf('code'))
      expect(joined.indexOf('code')).toBeLessThan(joined.indexOf('后文'))
    } finally {
      para.remove()
    }
  })
})
