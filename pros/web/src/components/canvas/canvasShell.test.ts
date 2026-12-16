// @vitest-environment jsdom
/**
 * 画布外壳能力单测：缩放计算 / 适应视图 / 导出。
 */
import { describe, expect, it, vi } from 'vitest'
import {
  buildSvgMarkup,
  clampZoom,
  exportCanvas,
  fitScale,
  measureContent,
  safeFileName,
} from './canvasShell'

describe('clampZoom', () => {
  it('把缩放夹在 0.4 ~ 2 之间', () => {
    expect(clampZoom(3)).toBe(2)
    expect(clampZoom(0.1)).toBe(0.4)
    expect(clampZoom(1.25)).toBe(1.25)
  })

  it('非法值回落到 100%', () => {
    expect(clampZoom(Number.NaN)).toBe(1)
    expect(clampZoom(0)).toBe(1)
    expect(clampZoom(-2)).toBe(1)
  })
})

describe('fitScale', () => {
  it('内容比视口大时缩小到刚好塞下', () => {
    const scale = fitScale({ width: 1600, height: 900 }, { width: 800, height: 600 })
    expect(scale).toBeLessThan(1)
    expect(scale).toBeGreaterThan(0.4)
  })

  it('内容很小时不放大超过上限', () => {
    expect(fitScale({ width: 100, height: 100 }, { width: 1200, height: 900 })).toBe(2)
  })

  it('内边距会吃掉可用空间', () => {
    const tight = fitScale({ width: 800, height: 600 }, { width: 800, height: 600 }, { padding: 0 })
    const padded = fitScale({ width: 800, height: 600 }, { width: 800, height: 600 }, { padding: 40 })
    expect(padded).toBeLessThan(tight)
  })
})

describe('measureContent', () => {
  it('取 scroll 与 offset 的较大值', () => {
    const el = document.createElement('div')
    Object.defineProperty(el, 'scrollWidth', { value: 900 })
    Object.defineProperty(el, 'offsetWidth', { value: 400 })
    Object.defineProperty(el, 'scrollHeight', { value: 300 })
    Object.defineProperty(el, 'offsetHeight', { value: 200 })
    expect(measureContent(el)).toEqual({ width: 900, height: 300 })
  })

  it('没有元素时返回 0', () => {
    expect(measureContent(null)).toEqual({ width: 0, height: 0 })
  })
})

describe('safeFileName', () => {
  it('去掉路径分隔符与非法字符', () => {
    expect(safeFileName('漫剧/拆解:5d')).toBe('漫剧_拆解_5d')
  })

  it('空名回落默认名', () => {
    expect(safeFileName('   ')).toBe('画布')
  })
})

describe('buildSvgMarkup', () => {
  it('把容器里的 SVG 序列化并带上页面样式', () => {
    const root = document.createElement('div')
    root.innerHTML = '<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>'
    const markup = buildSvgMarkup(root, '.a{fill:red}')
    expect(markup).toContain('<svg')
    expect(markup).toContain('.a{fill:red}')
    expect(markup).toContain('width=')
  })

  it('容器里没有 SVG 时返回 null', () => {
    const root = document.createElement('div')
    root.innerHTML = '<div>纯 HTML</div>'
    expect(buildSvgMarkup(root)).toBeNull()
  })
})

describe('exportCanvas', () => {
  it('SVG 导出走下载通道', async () => {
    const createObjectURL = vi.fn(() => 'blob:mock')
    const revokeObjectURL = vi.fn()
    Object.assign(URL, { createObjectURL, revokeObjectURL })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const root = document.createElement('div')
    root.innerHTML = '<svg viewBox="0 0 10 10"></svg>'
    await exportCanvas(root, { format: 'svg', filename: '测试' })
    expect(createObjectURL).toHaveBeenCalled()
    expect(click).toHaveBeenCalled()
    click.mockRestore()
  })

  it('PNG 导出交给 html2canvas', async () => {
    const createObjectURL = vi.fn(() => 'blob:mock')
    const revokeObjectURL = vi.fn()
    Object.assign(URL, { createObjectURL, revokeObjectURL })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const toBlob = vi.fn((cb: (b: Blob | null) => void) => cb(new Blob(['x'])))
    const loadHtml2Canvas = vi.fn(async () =>
      ((el: HTMLElement, opts: unknown) => {
        expect(el).toBeTruthy()
        expect(opts).toMatchObject({ scale: 2 })
        return { toBlob } as unknown as HTMLCanvasElement
      }) as unknown as typeof import('html2canvas')['default'],
    )
    const root = document.createElement('div')
    await exportCanvas(root, { format: 'png', filename: '画布', loadHtml2Canvas })
    expect(loadHtml2Canvas).toHaveBeenCalled()
    expect(toBlob).toHaveBeenCalled()
    click.mockRestore()
  })

  it('SVG 导出但模板没有 SVG 时给出可读报错', async () => {
    const root = document.createElement('div')
    await expect(exportCanvas(root, { format: 'svg' })).rejects.toThrow(/PNG/)
  })
})
