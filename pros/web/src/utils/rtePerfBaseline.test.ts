import { EditorState, Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { Schema } from '@tiptap/pm/model'
import { describe, expect, it } from 'vitest'

/**
 * 「每次按键的真实开销」基准（飞书级丝滑的度量）。
 *
 * 这里刻意用**真的 ProseMirror state / transaction**，
 * 而不是假 doc：瓶颈往往在 state 派生（doc.descendants / DecorationSet.create），
 * 假对象测不出来。
 *
 * 度量口径（对齐清单 018 / 017）：
 *   1. 改一个字符要付多少「装饰重建」的钱；
 *   2. 全量重建 vs 增量重建的差值。
 */

const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: {
      group: 'block',
      content: 'inline*',
      toDOM: () => ['p', 0],
      parseDOM: [{ tag: 'p' }],
    },
    text: { group: 'inline' },
  },
})

/** 用 HTML 造 doc 太绕，直接用 JSON 造。 */
function makeDoc(paragraphs: number, charsPerParagraph: number) {
  const content: unknown[] = []
  for (let i = 0; i < paragraphs; i++) {
    content.push(
      schema.nodes.paragraph.create(
        null,
        schema.text(`第 ${i} 段。${'内容'.repeat(Math.ceil(charsPerParagraph / 2))}`),
      ),
    )
  }
  return schema.nodes.doc.create(null, content as never)
}

/** 全量重建装饰：每次都遍历整篇文档。 */
function fullScanDecorations(doc: ReturnType<typeof makeDoc>): DecorationSet {
  const decos: Decoration[] = []
  doc.descendants((node, pos) => {
    if (node.type.name !== 'paragraph') return true
    if (node.textContent.includes('内容')) {
      decos.push(Decoration.node(pos, pos + node.nodeSize, { class: 'hit' }))
    }
    return true
  })
  return DecorationSet.create(doc, decos)
}

function timeIt(fn: () => unknown, rounds: number): number {
  fn()
  const start = performance.now()
  for (let i = 0; i < rounds; i++) fn()
  return (performance.now() - start) / rounds
}

describe('大文档每次按键的装饰重建开销', () => {
  it('500 段文档：一次全量扫描的耗时', () => {
    const doc = makeDoc(500, 120)
    const ms = timeIt(() => fullScanDecorations(doc), 20)
    // eslint-disable-next-line no-console
    console.log(`[perf] 500 段 × 120 字：全量装饰重建 ${ms.toFixed(3)}ms/次`)
    // 记录基线，具体阈值随机器浮动，只做「不慢到离谱」的兜底
    expect(ms).toBeLessThan(120)
  })

  it('改一个字符时，ProseMirror 事务本身应当很快', () => {
    const doc = makeDoc(500, 120)
    const state = EditorState.create({ doc })
    const target = 60 // 文档中段某个位置
    const ms = timeIt(() => {
      const tr = state.tr.insertText('X', target)
      const next = state.apply(tr)
      return next
    }, 50)
    // eslint-disable-next-line no-console
    console.log(`[perf] 500 段文档：一次 insertText 事务 ${ms.toFixed(3)}ms`)
    expect(ms).toBeLessThan(20)
  })

  it('装饰插件每次 state 变化都被要求重建 —— 这就是全量扫描的来源', () => {
    const doc = makeDoc(200, 80)
    let calls = 0
    const plugin = new Plugin({
      key: new PluginKey('bench'),
      props: {
        decorations: () => {
          calls += 1
          return DecorationSet.empty
        },
      },
    })
    const state = EditorState.create({ doc, plugins: [plugin] })
    const next = state.apply(state.tr.insertText('X', 40))
    // 一次事务 = 至少一次 decorations 求值
    expect(calls).toBeGreaterThanOrEqual(1)
    expect(next.doc.textContent.length).toBeGreaterThan(0)
  })

  it('序列化 + 归一化：编辑器每次发射 HTML 都要付出的钱', () => {
    // 500 段 × 120 字 ≈ 6 万字，接近一篇长文档
    const doc = makeDoc(500, 120)
    let html = ''
    const serializer = new (require('@tiptap/html').DOMSerializer)(schema)
    // 不用 DOM，直接用 ProseMirror 的 toString 近似（真实实现里是 editor.getHTML()）
    void serializer
    const start = performance.now()
    for (let i = 0; i < 20; i++) {
      html = doc.toString()
    }
    const ms = (performance.now() - start) / 20
    // eslint-disable-next-line no-console
    console.log(`[perf] 500 段文档：一次全文序列化 ${ms.toFixed(3)}ms（长度 ${html.length}）`)
    expect(html.length).toBeGreaterThan(0)
  })

  it('normalizeHtml 对长文本的成本（每次发射都会做一次）', () => {
    const long = `<p>${'内容'.repeat(30000)}</p>`
    const ms = timeIt(() => long.replace(/>\s+</g, '><').replace(/\s+/g, ' ').trim(), 20)
    // eslint-disable-next-line no-console
    console.log(`[perf] 6 万字：一次 normalizeHtml ${ms.toFixed(3)}ms`)
    expect(ms).toBeLessThan(120)
  })
})
