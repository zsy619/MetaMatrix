import { describe, expect, it } from 'vitest'
import {
  installComputedStyleSanitizer,
  sanitizeComputedProperty,
  sanitizeCssColorValue,
  sanitizeFontStyleValue,
} from './rteExportCssSanitize'

describe('导出期计算样式消毒', () => {
  it('oblique 角度写法换成 html2canvas 能解析的 italic', () => {
    expect(sanitizeFontStyleValue('oblique 12deg')).toBe('italic')
    expect(sanitizeFontStyleValue('oblique -8deg')).toBe('italic')
    expect(sanitizeFontStyleValue('italic')).toBe('italic')
    expect(sanitizeFontStyleValue('normal')).toBe('normal')
  })

  it('color(srgb ...) 换成 rgba 写法', () => {
    expect(sanitizeCssColorValue('color(srgb 0.933333 0.945098 1)')).toBe(
      'rgba(93.33%, 94.51%, 100.00%, 1)',
    )
    expect(sanitizeCssColorValue('color(srgb 1 0 0 / 0.5)')).toBe(
      'rgba(100.00%, 0.00%, 0.00%, 0.5)',
    )
  })

  it('普通颜色写法保持不变', () => {
    expect(sanitizeCssColorValue('rgb(1, 2, 3)')).toBe('rgb(1, 2, 3)')
    expect(sanitizeCssColorValue('rgba(1, 2, 3, 0.5)')).toBe('rgba(1, 2, 3, 0.5)')
    expect(sanitizeCssColorValue('#fff')).toBe('#fff')
  })

  it('按属性名决定处理方式', () => {
    expect(sanitizeComputedProperty('fontStyle', 'oblique 12deg')).toBe('italic')
    expect(sanitizeComputedProperty('backgroundColor', 'color(srgb 0 0 1)')).toBe(
      'rgba(0.00%, 0.00%, 100.00%, 1)',
    )
    expect(sanitizeComputedProperty('fontSize', '16px')).toBe('16px')
  })

  it('接管 getComputedStyle 后只改写命中的属性，并在还原后恢复', () => {
    const style = {
      fontStyle: 'oblique 12deg',
      fontSize: '16px',
      color: 'color(srgb 0 0 0)',
      getPropertyValue(name: string) {
        return (this as Record<string, string>)[name] ?? ''
      },
    } as unknown as CSSStyleDeclaration
    const scope = {
      getComputedStyle: (() => style) as unknown as (
        element: Element,
        pseudo?: string | null,
      ) => CSSStyleDeclaration,
    }
    const restore = installComputedStyleSanitizer(scope)
    const patched = scope.getComputedStyle({} as Element)
    expect(patched.fontStyle).toBe('italic')
    expect(patched.fontSize).toBe('16px')
    expect(patched.color).toBe('rgba(0.00%, 0.00%, 0.00%, 1)')
    expect(patched.getPropertyValue('fontStyle')).toBe('italic')
    restore()
    expect(scope.getComputedStyle({} as Element).fontStyle).toBe('oblique 12deg')
  })
})
