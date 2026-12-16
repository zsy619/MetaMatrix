// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import {
  CANVAS_CHROME,
  canvasDensity,
  canvasFontScale,
  canvasChromeStyle,
  normalizeCanvasTheme,
} from './canvasChrome'

describe('canvasFontScale', () => {
  it('认得四档字号', () => {
    expect(canvasFontScale(0.9)).toBe(0.9)
    expect(canvasFontScale(1.1)).toBe(1.1)
    expect(canvasFontScale(1.2)).toBe(1.2)
  })

  it('非法值回落 100%', () => {
    expect(canvasFontScale(undefined)).toBe(1)
    expect(canvasFontScale(3)).toBe(1.2)
    expect(canvasFontScale('abc')).toBe(1)
  })
})

describe('canvasDensity', () => {
  it('认得三档间距', () => {
    expect(canvasDensity('compact')).toBe('compact')
    expect(canvasDensity('roomy')).toBe('roomy')
    expect(canvasDensity('cozy')).toBe('cozy')
  })

  it('非法值回落标准', () => {
    expect(canvasDensity('huge')).toBe('cozy')
    expect(canvasDensity(undefined)).toBe('cozy')
  })
})

describe('canvasChromeStyle', () => {
  it('下发页面 / 强调色 / 字号 / 间距令牌', () => {
    const style = canvasChromeStyle({
      paper: '#ffffff',
      accent: '#d93025',
      fontScale: 1.1,
      density: 'roomy',
    })
    expect(style['--cv-page']).toBe('#ffffff')
    expect(style['--cv-accent']).toBe('#d93025')
    expect(style['--cv-font-scale']).toBe('1.1')
    expect(style['--cv-gap']).toBe('24px')
  })

  it('用户指定的底色不走历史浅色回落', () => {
    const style = canvasChromeStyle({ page: '#ffffff' })
    expect(style['--cv-page']).toBe('#f4f0e8')
    expect(canvasChromeStyle({ paper: '#ffffff' })['--cv-page']).toBe('#ffffff')
  })

  it('缺省值有兜底', () => {
    const style = canvasChromeStyle(null)
    expect(style['--cv-accent']).toBe(CANVAS_CHROME.accent)
    expect(style['--cv-font-scale']).toBe('1')
    expect(style['--cv-gap']).toBe('16px')
  })
})

describe('normalizeCanvasTheme', () => {
  it('把新增令牌补齐', () => {
    const theme = normalizeCanvasTheme({ accent: '#0f9d58', fontScale: 1.2, density: 'compact' })
    expect(theme.accent).toBe('#0f9d58')
    expect(theme.fontScale).toBe(1.2)
    expect(theme.density).toBe('compact')
  })
})
