/**
 * TipTap CodeBlockLowlight + lowlight 公共语言包。
 * 与 StarterKit 共用时须关闭 StarterKit.codeBlock，避免重复注册。
 *
 * 行号和自动换行是节点属性（data-line-numbers / data-word-wrap），
 * 随正文 HTML 落库。缺省关闭，旧代码块外观不变。
 * 行号按逻辑行画在块内，不写入文档文本，复制代码不会带上行号。
 */
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight'
import { common, createLowlight } from 'lowlight'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { inlineEditHitsParent, transactionsAreInlineOnly } from './rteTypingFastPath'

export const rteLowlight = createLowlight(common)

const lineNumberKey = new PluginKey<DecorationSet>('rteCodeLineNumbers')
const syntaxKey = new PluginKey<DecorationSet>('rteCodeSyntax')

type HastNode = {
  value?: string
  properties?: { className?: string[] }
  children?: HastNode[]
}

function flattenHighlight(nodes: HastNode[], className: string[] = []): Array<{ text: string; classes: string[] }> {
  const out: Array<{ text: string; classes: string[] }> = []
  for (const node of nodes) {
    const classes = [...className, ...(node.properties?.className ?? [])]
    if (node.children?.length) out.push(...flattenHighlight(node.children, classes))
    else if (node.value) out.push({ text: node.value, classes })
  }
  return out
}

/** 只在代码块本身变化时整篇重算高亮。正文击键只平移已有装饰。 */
function syntaxDecorations(doc: PMNode): DecorationSet {
  const decorations: Decoration[] = []
  const languages = rteLowlight.listLanguages()
  doc.descendants((node, pos) => {
    if (node.type.name !== 'codeBlock') return
    const language = String(node.attrs.language || '')
    const result = language && languages.includes(language)
      ? rteLowlight.highlight(language, node.textContent)
      : rteLowlight.highlightAuto(node.textContent)
    const nodes = (result as { children?: HastNode[] }).children ?? []
    let from = pos + 1
    for (const piece of flattenHighlight(nodes)) {
      const to = from + piece.text.length
      if (piece.classes.length && to > from) {
        decorations.push(Decoration.inline(from, to, { class: piece.classes.join(' ') }))
      }
      from = to
    }
    return false
  })
  return DecorationSet.create(doc, decorations)
}

function reuseOrRebuild(tr: Transaction, old: DecorationSet, nextDoc: PMNode, rebuild: (doc: PMNode) => DecorationSet): DecorationSet {
  if (!tr.docChanged) return old
  const inline = transactionsAreInlineOnly([tr])
  if (inline && !inlineEditHitsParent([tr], ['codeBlock'])) {
    return old.find().length === 0 ? old : old.map(tr.mapping, tr.doc)
  }
  return rebuild(nextDoc)
}

export function codeBlockLineCount(text: string): number {
  if (!text) return 1
  return text.split('\n').length
}

function gutterText(lines: number): string {
  return Array.from({ length: lines }, (_, index) => String(index + 1)).join('\n')
}

function lineNumberDecorations(doc: PMNode) {
  const decorations: Decoration[] = []
  doc.descendants((node, pos) => {
    if (node.type.name !== 'codeBlock') return
    if (node.attrs.lineNumbers !== true) return false
    const lines = codeBlockLineCount(node.textContent)
    const text = gutterText(lines)
    decorations.push(
      Decoration.widget(
        pos + 1,
        () => {
          const gutter = document.createElement('div')
          gutter.className = 'rte-code-gutter'
          gutter.setAttribute('contenteditable', 'false')
          gutter.setAttribute('aria-hidden', 'true')
          gutter.textContent = text
          return gutter
        },
        { side: -1, ignoreSelection: true, key: `rte-ln-${lines}` },
      ),
    )
    return false
  })
  return decorations
}

function flagAttr(name: 'data-line-numbers' | 'data-word-wrap') {
  return {
    default: false,
    parseHTML: (element: HTMLElement) => element.getAttribute(name) === '1',
    renderHTML: (attrs: { lineNumbers?: boolean; wordWrap?: boolean }) => {
      const on = name === 'data-line-numbers' ? attrs.lineNumbers === true : attrs.wordWrap === true
      return on ? { [name]: '1' } : {}
    },
  }
}

export const RteCodeBlockLowlight = CodeBlockLowlight.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      lineNumbers: flagAttr('data-line-numbers'),
      wordWrap: flagAttr('data-word-wrap'),
      filename: {
        default: '',
        parseHTML: (element: HTMLElement) => element.getAttribute('data-filename') || '',
        renderHTML: (attrs: { filename?: string }) => {
          const name = String(attrs.filename || '').trim()
          return name ? { 'data-filename': name } : {}
        },
      },
    }
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: syntaxKey,
        state: {
          init: (_config, state) => syntaxDecorations(state.doc),
          apply: (tr, old, _prev, next) => reuseOrRebuild(tr, old, next.doc, syntaxDecorations),
        },
        props: {
          decorations(state) {
            return syntaxKey.getState(state) || null
          },
        },
      }),
      new Plugin({
        key: lineNumberKey,
        state: {
          init: (_config, state) => DecorationSet.create(state.doc, lineNumberDecorations(state.doc)),
          apply(tr, old, _prev, next) {
            return reuseOrRebuild(tr, old, next.doc, (doc) => DecorationSet.create(doc, lineNumberDecorations(doc)))
          },
        },
        props: {
          decorations(state) {
            return lineNumberKey.getState(state) || null
          },
        },
      }),
    ]
  },
}).configure({
  lowlight: rteLowlight,
  defaultLanguage: 'plaintext',
  HTMLAttributes: {
    class: 'rte-code-block',
  },
})

export const RTE_CODE_LANGUAGES = rteLowlight.listLanguages()
