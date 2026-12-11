// @vitest-environment happy-dom
/**
 * 导出宿主的测试锁住两条不变量：
 *
 1. 宿主必须保留 `.rte-root` 链路与它的 scoped 标记（`data-v-*`），
    否则编辑器的排版规则全部失效——标题退回浏览器默认 32px、字体栈与行高塌陷，
    导出的 PDF 与编辑器完全不像（这正是「导出是灾难」的根因）。
 2. 宿主与编辑器的排版不一致时必须**失败**，不能静默导出一份走样的文件。
 */
import { describe, expect, it } from 'vitest'
import {
  ExportStyleMismatchError,
  applyInheritedTypography,
  buildExportSurface,
  collectAncestorChain,
  compareSurfaceTypography,
  findEditorScopeAttribute,
  findEditorRoot,
  measureHorizontalContentWidth,
  planExportBands,
  synthesizeEditorChain,
} from './rteExportSurface'

function scopedStyle(selector: string): void {
  const style = document.createElement('style')
  style.textContent = `${selector} { color: red; }`
  document.head.appendChild(style)
}

function editorDom(html = '<p>正文</p>'): HTMLElement {
  const root = document.createElement('div')
  root.className = 'rte-root expanded mode-edit'
  root.setAttribute('data-v-8f9639ab', '')
  const body = document.createElement('div')
  body.className = 'rte-body'
  const prose = document.createElement('div')
  prose.className = 'tiptap ProseMirror rte-prose'
  prose.innerHTML = html
  body.appendChild(prose)
  root.appendChild(body)
  document.body.appendChild(root)
  return prose
}

describe('导出宿主的 scoped 标记', () => {
  it('从运行时样式表反查编辑器 scoped 标记', () => {
    scopedStyle('.rte-root[data-v-8f9639ab] .ProseMirror h1 { font-size: 26px; }')
    expect(findEditorScopeAttribute(document)).toBe('data-v-8f9639ab')
  })

  it('样式表里没有编辑器规则时返回 null', () => {
    document.head.innerHTML = ''
    document.body.innerHTML = ''
    expect(findEditorScopeAttribute(document)).toBeNull()
  })

  it('合成的编辑器链路带 .rte-root 类与 scoped 标记', () => {
    scopedStyle('.rte-root[data-v-8f9639ab] .ProseMirror h1 { font-size: 26px; }')
    const source = document.createElement('div')
    source.className = 'rte-doc-surface'
    source.innerHTML = '<h1>分享标题</h1>'
    const chain = synthesizeEditorChain(source)
    expect(chain).toHaveLength(2)
    expect(chain[0]!.classList.contains('rte-root')).toBe(true)
    expect(chain[0]!.hasAttribute('data-v-8f9639ab')).toBe(true)
    expect(chain[1]!.classList.contains('ProseMirror')).toBe(true)
    // 内容必须搬进正文节点，否则导出得到空白页。
    expect(chain[1]!.querySelector('h1')?.textContent).toBe('分享标题')
  })
})

describe('祖先链与继承排版', () => {
  it('只保留 .rte-root 往下的链路', () => {
    const prose = editorDom()
    const chain = collectAncestorChain(prose)
    expect(chain[0]!.classList.contains('rte-root')).toBe(true)
    expect(chain.at(-1)).toBe(prose)
    expect(chain.some(node => node.classList.contains('rte-body'))).toBe(true)
  })

  it('找不到 .rte-root 时退回最近两级祖先', () => {
    const wrapper = document.createElement('div')
    const inner = document.createElement('div')
    wrapper.appendChild(inner)
    document.body.appendChild(wrapper)
    const chain = collectAncestorChain(inner)
    expect(chain.at(-1)).toBe(inner)
    expect(chain.length).toBeGreaterThanOrEqual(1)
    expect(findEditorRoot(inner)).toBeNull()
  })

  it('把源元素继承到的字号与字体抄到目标节点', () => {
    const source = document.createElement('div')
    source.style.fontSize = '15px'
    source.style.fontFamily = 'Source Han Serif'
    document.body.appendChild(source)
    const target = document.createElement('div')
    applyInheritedTypography(source, target)
    expect(target.style.fontSize).toBe('15px')
    expect(target.style.fontFamily).toContain('Source Han Serif')
  })
})

describe('排版保真自检', () => {
  it('字号一致时不报差异', () => {
    const source = editorDom('<p>正文</p>')
    const surface = editorDom('<p>正文</p>')
    source.querySelector('p')!.style.fontSize = '18px'
    surface.querySelector('p')!.style.fontSize = '18px'
    expect(compareSurfaceTypography(source, surface)).toEqual([])
  })

  it('字号被样式表改掉时能定位到具体块', () => {
    const source = editorDom('<p>正文</p><p>第二段</p>')
    const surface = editorDom('<p>正文</p><p>第二段</p>')
    surface.querySelectorAll('p')[1]!.style.fontSize = '32px'
    const mismatches = compareSurfaceTypography(source, surface)
    expect(mismatches.length).toBeGreaterThan(0)
    expect(mismatches[0]!.index).toBe(1)
    expect(mismatches[0]!.property).toBe('font-size')
    expect(mismatches[0]!.actual).toBe('32px')
  })

  it('差异会抛出可读的错误，并且不生成文件', () => {
    const error = new ExportStyleMismatchError([
      { index: 0, property: 'font-size', expected: '26px', actual: '32px' },
    ])
    expect(error.name).toBe('ExportStyleMismatchError')
    expect(error.message).toContain('已停止导出')
    expect(error.mismatches).toHaveLength(1)
  })
})

describe('分带规划', () => {
  it('按像素上限把顶层块切成若干带', () => {
    const bands = planExportBands(
      [
        { top: 0, height: 100, marginTop: 0 },
        { top: 120, height: 100, marginTop: 20 },
        { top: 240, height: 100, marginTop: 20 },
      ],
      250,
    )
    expect(bands.length).toBeGreaterThan(1)
    expect(bands[0]!.start).toBe(0)
    expect(bands.at(-1)!.end).toBe(3)
  })

  it('没有块时不产生带', () => {
    expect(planExportBands([], 500)).toEqual([])
  })
})

describe('导出宿主里的正文排版', () => {
  it('宿主的标题沿用编辑器的 scoped 排版规则', () => {
    document.head.innerHTML =
      '<style>.rte-root[data-v-8f9639ab] .ProseMirror h1 { font-size: 26px; }</style>'
    const prose = editorDom('<h1>标题</h1><p>正文</p>')
    const surface = buildExportSurface(prose, { contentWidth: 640 })
    try {
      const heading = surface.surface.querySelector('h1')!
      expect(heading).toBeTruthy()
      expect(getComputedStyle(heading).fontSize).toBe('26px')
    } finally {
      surface.dispose()
    }
  })

  it('宿主保留 .rte-root 的 scoped 标记，正文内容完整', () => {
    document.head.innerHTML = ''
    const prose = editorDom('<p>第一段</p><p>第二段</p>')
    const surface = buildExportSurface(prose, { contentWidth: 640 })
    try {
      const root = surface.host.querySelector('.rte-root')!
      expect(root.hasAttribute('data-v-8f9639ab')).toBe(true)
      expect(surface.surface.querySelectorAll('p')).toHaveLength(2)
      expect(surface.surface.textContent).toContain('第二段')
    } finally {
      surface.dispose()
    }
  })

  it('宿主释放后从文档里移除', () => {
    const prose = editorDom('<p>正文</p>')
    const surface = buildExportSurface(prose, { contentWidth: 640 })
    expect(document.body.contains(surface.host)).toBe(true)
    surface.dispose()
    expect(document.body.contains(surface.host)).toBe(false)
  })
})

describe('横向内容宽度', () => {
  it('子节点向右溢出时取子节点右缘，而不是边框盒宽度', () => {
    const root = document.createElement('div')
    const child = document.createElement('div')
    root.appendChild(child)
    document.body.appendChild(root)
    root.getBoundingClientRect = () => ({ width: 400, height: 20, top: 0, left: 0, right: 400, bottom: 20, x: 0, y: 0, toJSON() { return {} } })
    child.getBoundingClientRect = () => ({ width: 900, height: 20, top: 0, left: 0, right: 900, bottom: 20, x: 0, y: 0, toJSON() { return {} } })
    Object.defineProperty(root, 'scrollWidth', { configurable: true, get: () => 400 })
    Object.defineProperty(child, 'scrollWidth', { configurable: true, get: () => 900 })
    expect(measureHorizontalContentWidth(root)).toBe(900)
    root.remove()
  })
})
