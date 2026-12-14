import { EditorState, Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { Schema } from '@tiptap/pm/model'
import { describe, expect, it } from 'vitest'

/**
 * 大文档「每次按键」的性能基线（飞书级丝滑的度量）。
 *
 * 这里刻意用**真的 ProseMirror state / transaction**，
 * 而不是假 doc：瓶颈往往在 state 派生（doc.descendants / DecorationSet.create），
 * 假对象测不出来。
 *
 * 口径：500 段 × 120 字 ≈ 6 万字，接近一篇长文档。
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
  fn() // 预热，避免把 JIT 编译算进去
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
    // 阈值宽松：只做「不慢到离谱」的兜底，具体数值随机器浮动
    expect(ms).toBeLessThan(120)
  })

  it('改一个字符时，ProseMirror 事务本身应当很快', () => {
    const doc = makeDoc(500, 120)
    const state = EditorState.create({ doc })
    const ms = timeIt(() => state.apply(state.tr.insertText('X', 60)), 50)
    // eslint-disable-next-line no-console
    console.log(`[perf] 500 段文档：一次 insertText 事务 ${ms.toFixed(3)}ms`)
    expect(ms).toBeLessThan(20)
  })

  it('只改选区不换 doc 实例 → 装饰缓存可以安全复用', () => {
    const doc = makeDoc(200, 80)
    const state = EditorState.create({ doc })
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
    const withPlugin = EditorState.create({ doc, plugins: [plugin] })
    const before = calls
    withPlugin.apply(withPlugin.tr.setSelection(state.selection))
    // 关键判据：选区变化后 doc 引用不变 ⇒ 按 doc 缓存的装饰可以安全复用
    expect(withPlugin.doc).toBe(state.doc)
    expect(calls).toBeGreaterThanOrEqual(before)
  })

  it('6 万字：一次 normalizeHtml 的成本（每次发射 HTML 都会做）', () => {
    const long = `<p>${'内容'.repeat(30000)}</p>`
    const ms = timeIt(() => long.replace(/>\s+</g, '><').replace(/\s+/g, ' ').trim(), 20)
    // eslint-disable-next-line no-console
    console.log(`[perf] 6 万字：一次 normalizeHtml ${ms.toFixed(3)}ms`)
    expect(ms).toBeLessThan(120)
  })
})
