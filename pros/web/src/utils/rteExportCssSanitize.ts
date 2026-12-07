/**
 * 导出期的「计算样式消毒」：把 html2canvas 解析不了的现代 CSS 换成像样的等价写法。
 *
 * 背景：html2canvas 自带的 CSS 解析器只认老语法，两个写法会直接让它抛错：
 * - `font-style: oblique 12deg` —— 它的 font-style 是 IDENT_VALUE 类型，多值即报
 *   “multiple values found when expecting only one”；
 * - `color-mix(...)` —— Chrome 的计算值是 `color(srgb ...)`，它的颜色解析器不认，
 *   会报 “unsupported color function "color"”。
 *
 * 任何一个元素命中这两条，整篇导出都会失败（PNG / PDF 都是整篇栅格化）。
 * 这里不去改编辑器的样式（编辑器里 12° 斜体是有意的设计），而是在栅格化期间
 * 临时接管 `getComputedStyle`，把取不到的值换成 html2canvas 能解析的等价写法。
 */

/** `oblique 12deg` → `italic`；其余原样返回。 */
export function sanitizeFontStyleValue(value: string): string {
  if (typeof value !== 'string') return value
  const trimmed = value.trim()
  if (/^oblique\s+[-\d.]+(deg|rad|grad|turn)$/i.test(trimmed)) return 'italic'
  return trimmed
}

/** `color(srgb .9 .9 1)` → `rgba(90%, 90%, 100%, 1)`；其余原样返回。 */
export function sanitizeCssColorValue(value: string): string {
  if (typeof value !== 'string') return value
  const trimmed = value.trim()
  if (!/^color\(/i.test(trimmed)) return trimmed
  const match = /^color\(\s*([a-z0-9-]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*(?:\/\s*([\d.]+)\s*)?\)$/i.exec(
    trimmed,
  )
  if (!match) return trimmed
  const space = match[1]!.toLowerCase()
  const alpha = match[5] == null ? 1 : Number(match[5])
  // srgb / srgb-linear 的通道是 0..1；display-p3 同为 0..1，只是色域不同，
  // 这里不做色域转换（导出只是图片，不追求绝对色彩管理），按数值近似即可。
  if (space !== 'srgb' && space !== 'srgb-linear' && space !== 'display-p3') return trimmed
  const channel = (raw: string) => Math.max(0, Math.min(100, Number(raw) * 100))
  const r = channel(match[2]!)
  const g = channel(match[3]!)
  const b = channel(match[4]!)
  return `rgba(${r.toFixed(2)}%, ${g.toFixed(2)}%, ${b.toFixed(2)}%, ${alpha})`
}

/** 需要按「颜色」语义处理的属性。 */
const COLOR_PROPERTIES = new Set([
  'color',
  'backgroundColor',
  'borderTopColor',
  'borderRightColor',
  'borderBottomColor',
  'borderLeftColor',
  'borderBlockStartColor',
  'borderBlockEndColor',
  'borderInlineStartColor',
  'borderInlineEndColor',
  'textDecorationColor',
  'textEmphasisColor',
  'outlineColor',
  'caretColor',
  'columnRuleColor',
  'accentColor',
])

/** 按属性名把计算值换成 html2canvas 能解析的写法。 */
export function sanitizeComputedProperty(property: string, value: string): string {
  if (typeof property !== 'string' || typeof value !== 'string') return value
  if (property === 'fontStyle') return sanitizeFontStyleValue(value)
  if (COLOR_PROPERTIES.has(property)) return sanitizeCssColorValue(value)
  return value
}

/** 被消毒的属性名集合（测试用）。 */
export function sanitizedPropertyNames(): string[] {
  return [...COLOR_PROPERTIES]
}

type StyleLike = Record<string, unknown>

/**
 * 临时接管 `window.getComputedStyle`，返回还原函数。
 *
 * html2canvas 在克隆文档后用 `window.getComputedStyle(element, null)` 读取计算样式，
 * 因此在它运行期间替换这个方法即可让所有元素都拿到「可解析」的值，
 * 不用逐个元素去猜哪条规则命中了现代 CSS。
 */
export function installComputedStyleSanitizer(scope?: {
  getComputedStyle: (element: Element, pseudo?: string | null) => CSSStyleDeclaration
}): () => void {
  const target = scope ?? (typeof window === 'undefined' ? null : window)
  if (!target) return () => {}
  const original = target.getComputedStyle
  const patched = (element: Element, pseudo?: string | null) => {
    const style = original.call(target, element, pseudo as never)
    return new Proxy(style as unknown as StyleLike, {
      get(raw, prop) {
        if (typeof prop === 'string') {
          const value = Reflect.get(raw, prop)
          if (typeof value === 'string') {
            const next = sanitizeComputedProperty(prop, value)
            if (next !== value) return next
          }
          if (prop === 'getPropertyValue' && typeof value === 'function') {
            const getPropertyValue = value as (name: string) => string
            return (name: string) => sanitizeComputedProperty(name, getPropertyValue.call(raw, name))
          }
          // 原生方法（item / getPropertyPriority 等）必须绑到真实声明对象上，
          // 否则通过 Proxy 调用会抛 “Illegal invocation”。
          if (typeof value === 'function') {
            return (value as (...args: unknown[]) => unknown).bind(raw)
          }
        }
        return Reflect.get(raw, prop)
      },
    }) as unknown as CSSStyleDeclaration
  }
  target.getComputedStyle = patched as typeof target.getComputedStyle
  return () => {
    target.getComputedStyle = original
  }
}
