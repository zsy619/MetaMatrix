import { Node, mergeAttributes } from '@tiptap/core'
import { ensureKatex, getKatex, onKatexReady } from './katexLoader'

/**
 * 公式节点用 TeX 原文兜底：katex 还没下载完（或加载失败）时至少显示公式内容，
 * 不留空白。katex 到位后节点视图会原地重绘。
 */
function texFallback(tex: string, displayMode: boolean): string {
  const src = (tex || '').trim()
  if (!src) return displayMode ? '〔空公式〕' : '〔空〕'
  return src
}

/** 非法 TeX 返回第一行说明；合法返回 null。确认前用它拦住，不把错误公式写进正文。 */
export function formulaTexIssue(tex: string): string | null {
  const src = (tex || '').trim()
  if (!src) return '请输入 TeX 公式'
  const katex = getKatex()
  if (!katex) {
    // katex 未加载时无法判定语法，先放行；确认插入时 katex 已在面板打开期间加载完成，
    // 那时再校验（见 confirmInsertFormula）。
    return null
  }
  try {
    katex.renderToString(src, {
      throwOnError: true,
      displayMode: false,
      strict: 'ignore',
      output: 'html',
    })
    return null
  } catch (err) {
    const message = err instanceof Error ? err.message : '公式无法解析'
    return message.split('\n')[0]?.slice(0, 180) || '公式无法解析'
  }
}

export function renderKatex(tex: string, displayMode: boolean): string {
  const src = (tex || '').trim()
  if (!src) return ''
  const katex = getKatex()
  if (!katex) return texFallback(src, displayMode)
  try {
    return katex.renderToString(src, {
      throwOnError: false,
      displayMode,
      strict: 'ignore',
      output: 'html',
    })
  } catch {
    return src
  }
}

/** 校验 TeX；katex 未就绪时先加载再校验（供「确认插入」这类必须同步拿到结论的场景）。 */
export async function ensureFormulaTexIssue(tex: string): Promise<string | null> {
  const src = (tex || '').trim()
  if (!src) return '请输入 TeX 公式'
  let katex = getKatex()
  if (!katex) {
    try {
      katex = await ensureKatex()
    } catch {
      return '公式渲染组件加载失败，请检查网络后重试'
    }
  }
  try {
    katex.renderToString(src, {
      throwOnError: true,
      displayMode: false,
      strict: 'ignore',
      output: 'html',
    })
    return null
  } catch (err) {
    const message = err instanceof Error ? err.message : '公式无法解析'
    return message.split('\n')[0]?.slice(0, 180) || '公式无法解析'
  }
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    mathInline: {
      insertMathInline: (attrs: { tex: string }) => ReturnType
    }
    mathDisplay: {
      insertMathDisplay: (attrs: { tex: string }) => ReturnType
    }
  }
}

function mountKatex(dom: HTMLElement, tex: string, displayMode: boolean) {
  dom.setAttribute('data-tex', tex)
  const src = (tex || '').trim()
  if (!src) {
    dom.replaceChildren()
    dom.textContent = displayMode ? '〔空公式〕' : '〔空〕'
    return
  }
  const katex = getKatex()
  if (!katex) {
    // 先写 TeX 原文，katex 到位后由 onKatexReady 回调原地重绘。
    dom.replaceChildren()
    dom.textContent = src
    return
  }
  dom.replaceChildren()
  try {
    katex.render(src, dom, {
      throwOnError: false,
      displayMode,
      strict: 'ignore',
      output: 'html',
    })
  } catch {
    dom.textContent = src
  }
}

/**
 * 节点视图的挂载逻辑。
 * katex 未就绪时先显示 TeX 原文，等 katex 下载完再原地替换成排版结果。
 */
function createMathNodeView(nodeName: 'mathInline' | 'mathDisplay', displayMode: boolean) {
  return ({ node }: { node: { attrs: Record<string, unknown> } }) => {
    const dom = document.createElement(nodeName === 'mathInline' ? 'span' : 'div')
    dom.className = displayMode ? 'rte-math rte-math-display' : 'rte-math rte-math-inline'
    dom.setAttribute('data-type', displayMode ? 'math-display' : 'math-inline')
    dom.contentEditable = 'false'
    const tex = String(node.attrs.tex ?? '')
    mountKatex(dom, tex, displayMode)

    let currentTex = tex
    let ready = false

    const paint = () => {
      mountKatex(dom, currentTex, displayMode)
    }

    onKatexReady(() => {
      if (ready) return
      ready = true
      paint()
    })
    // 文档里确实有公式才去下载 katex。
    void ensureKatex().catch(() => undefined)

    return {
      dom,
      update: (updated: { type: { name: string }; attrs: Record<string, unknown> }) => {
        if (updated.type.name !== nodeName) return false
        const nextTex = String(updated.attrs.tex ?? '')
        if (nextTex === currentTex) return true
        currentTex = nextTex
        paint()
        return true
      },
    }
  }
}

/** 行内公式 $...$ */
export const MathInline = Node.create({
  name: 'mathInline',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      tex: {
        default: '',
        parseHTML: (el: HTMLElement) =>
          el.getAttribute('data-tex') || el.textContent || '',
        renderHTML: (attrs: { tex: string }) => ({
          'data-tex': attrs.tex || '',
        }),
      },
    }
  },

  parseHTML() {
    return [
      { tag: 'span[data-type="math-inline"]' },
      { tag: 'span.rte-math-inline' },
    ]
  },

  renderHTML({ node, HTMLAttributes }) {
    const tex = (node.attrs.tex as string) || ''
    return [
      'span',
      mergeAttributes(HTMLAttributes, {
        'data-type': 'math-inline',
        'data-tex': tex,
        class: 'rte-math rte-math-inline',
      }),
      tex ? `$${tex}$` : '',
    ]
  },

  addNodeView() {
    return createMathNodeView('mathInline', false)
  },

  addCommands() {
    return {
      insertMathInline:
        (attrs) =>
        ({ chain }) =>
          chain()
            .focus()
            .insertContent({
              type: this.name,
              attrs: { tex: attrs.tex || '' },
            })
            .run(),
    }
  },
})

/** 行间（块级）公式 $$...$$ */
export const MathDisplay = Node.create({
  name: 'mathDisplay',
  group: 'block',
  atom: true,
  defining: true,
  selectable: true,

  addAttributes() {
    return {
      tex: {
        default: '',
        parseHTML: (el: HTMLElement) =>
          el.getAttribute('data-tex') || el.textContent || '',
        renderHTML: (attrs: { tex: string }) => ({
          'data-tex': attrs.tex || '',
        }),
      },
    }
  },

  parseHTML() {
    return [
      { tag: 'div[data-type="math-display"]' },
      { tag: 'div.rte-math-display' },
    ]
  },

  renderHTML({ node, HTMLAttributes }) {
    const tex = (node.attrs.tex as string) || ''
    return [
      'div',
      mergeAttributes(HTMLAttributes, {
        'data-type': 'math-display',
        'data-tex': tex,
        class: 'rte-math rte-math-display',
      }),
      tex ? `$$${tex}$$` : ' ',
    ]
  },

  addNodeView() {
    return createMathNodeView('mathDisplay', true)
  },

  addCommands() {
    return {
      insertMathDisplay:
        (attrs) =>
        ({ chain }) =>
          chain()
            .focus()
            .insertContent({
              type: this.name,
              attrs: { tex: attrs.tex || '' },
            })
            .run(),
    }
  },
})
