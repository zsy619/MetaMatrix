/**
 * TipTap CodeBlockLowlight + 代码语言的按需加载。
 *
 * 语言定义原先通过 `lowlight` 的 `common` 集合整包静态引入（36 种语言 ≈ 296 KB 源码），
 * 会全部进编辑器首屏 chunk。现在改为**每种语言一个动态 import**：
 * 只有文档里真的出现该语言的代码块时才下载对应语法定义，下载完即时重新着色。
 *
 * 与 StarterKit 共用时须关闭 StarterKit.codeBlock，避免重复注册。
 *
 * 行号和自动换行是节点属性（data-line-numbers / data-word-wrap），
 * 随正文 HTML 落库。缺省关闭，旧代码块外观不变。
 * 行号按逻辑行画在块内，不写入文档文本，复制代码不会带上行号。
 */
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight'
import { createLowlight } from 'lowlight'
import plaintext from 'highlight.js/lib/languages/plaintext'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { EditorView } from '@tiptap/pm/view'
import { inlineEditHitsParent, transactionsAreInlineOnly } from './rteTypingFastPath'
import {
  isSupportedCodeLanguage,
  registerCodeLanguage,
  SUPPORTED_CODE_LANGUAGES,
} from './codeLanguages'

/**
 * 同步可用的 lowlight 实例：初始只注册 plaintext，
 * 保证「代码块刚打开、语法包还没下载完」时也有确定行为（纯文本显示）。
 */
export const rteLowlight = createLowlight({ plaintext })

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

/**
 * 文档里出现某种语言的代码块时，按需下载该语言的语法定义。
 * 下载完成后重建装饰：用一个 meta 事务通知所有活着的编辑器重算。
 */
const SYNTAX_REBUILD_META = 'rteCodeSyntaxRebuild'

/** 活着的编辑器视图（语言到位后向它们派发一次重绘事务）。 */
const liveViews = new Set<EditorView>()

function requestLanguageForDoc(doc: PMNode): void {
  doc.descendants((node) => {
    if (node.type.name !== 'codeBlock') return
    const language = String(node.attrs.language || '').toLowerCase()
    if (!language || language === 'plaintext') return
    if (!isSupportedCodeLanguage(language)) return
    void registerCodeLanguage(language, (name, grammar) => {
      rteLowlight.register({ [name]: grammar } as never)
    }, () => {
      liveViews.forEach((view) => {
        try {
          view.dispatch(view.state.tr.setMeta(SYNTAX_REBUILD_META, true))
        } catch {
          /* 视图可能已卸载 */
        }
      })
    })
    return false
  })
}

/** 语言包到位时用这个 meta 强制重建装饰（事务本身不改文档）。 */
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
    // 注意：这里**不**调 this.parent?.()，所以上游 CodeBlockLowlight 自带的低亮插件
    // 不参与（它会在每次 docChanged 时重算整篇代码块装饰）。
    // 本扩展的 syntaxKey 插件已提供 decorations prop，且带「正文击键只平移装饰」的快速路径。
    return [
      new Plugin({
        key: syntaxKey,
        state: {
          init: (_config, state) => {
            requestLanguageForDoc(state.doc)
            return syntaxDecorations(state.doc)
          },
          apply: (tr, old, _prev, next) => {
            // 语言刚到位：强制重算装饰（文档没变也要重建）。
            if (tr.getMeta(SYNTAX_REBUILD_META)) return syntaxDecorations(next.doc)
            const result = reuseOrRebuild(tr, old, next.doc, syntaxDecorations)
            if (tr.docChanged) requestLanguageForDoc(next.doc)
            return result
          },
        },
        view: (editorView) => {
          liveViews.add(editorView)
          return {
            destroy: () => {
              liveViews.delete(editorView)
            },
          }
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

/** 代码块可选语言（与 lowlight common 集合一致）。 */
export const RTE_CODE_LANGUAGES: string[] = [...SUPPORTED_CODE_LANGUAGES]
