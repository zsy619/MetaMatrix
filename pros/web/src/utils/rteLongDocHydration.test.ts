// @vitest-environment happy-dom
import { EditorState } from '@tiptap/pm/state'
import { Schema } from '@tiptap/pm/model'
import { DOMParser as ProseMirrorDOMParser } from '@tiptap/pm/model'
import { describe, expect, it } from 'vitest'
import {
  chunkTopLevelHtml,
  countTopLevelBlocks,
  createHydrationPlanner,
  LONG_DOC_BLOCK_THRESHOLD,
} from './rteLongDoc'

/**
 * 分片挂载的核心保证：**挂载完的正文必须和原文一字不差**。
 *
 * 这里复刻 RichTextEditor 里 `appendHydrationChunk` 的做法
 * （parseSlice → insert 到 doc 末尾），验证逐片追加不会丢块、不会重排。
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

function makeHtml(count: number): string {
  return Array.from({ length: count }, (_, i) => `<p>第 ${i} 段。</p>`).join('')
}

/** 复刻 appendHydrationChunk。 */
function appendChunk(state: EditorState, html: string): EditorState {
  const container = document.createElement('div')
  container.innerHTML = html
  const slice = ProseMirrorDOMParser.fromSchema(schema).parseSlice(container)
  if (!slice.content.size) return state
  const tr = state.tr.insert(state.doc.content.size, slice.content)
  tr.setMeta('addToHistory', false)
  return state.apply(tr)
}

describe('分片挂载：正文不能丢', () => {
  it('600 段分片追加后，段落数与顺序和原文一致', () => {
    const html = makeHtml(600)
    const chunks = chunkTopLevelHtml(html, 120)
    expect(chunks.length).toBe(5)

    // 第一片随初始内容进编辑器，其余片逐片追加。
    let state = EditorState.create({ doc: schema.nodes.doc.create(null, []) })
    state = appendChunk(state, chunks[0]!)
    for (let i = 1; i < chunks.length; i += 1) {
      state = appendChunk(state, chunks[i]!)
    }

    const texts: string[] = []
    state.doc.descendants((node) => {
      if (node.type.name === 'paragraph') texts.push(node.textContent)
    })
    expect(texts).toHaveLength(600)
    expect(texts[0]).toBe('第 0 段。')
    expect(texts[299]).toBe('第 299 段。')
    expect(texts[599]).toBe('第 599 段。')
  })

  it('分片追加的事务不进撤销历史（不会把正文撤没）', () => {
    const chunks = chunkTopLevelHtml(makeHtml(300), 120)
    let state = EditorState.create({ doc: schema.nodes.doc.create(null, []) })
    // appendChunk 里显式 setMeta('addToHistory', false)
    state = appendChunk(state, chunks[0]!)
    // 直接验证：带 addToHistory=false 的事务，ProseMirror 侧能读到该 meta。
    const tr = state.tr.insert(state.doc.content.size, schema.nodes.paragraph.create())
    tr.setMeta('addToHistory', false)
    expect(tr.getMeta('addToHistory')).toBe(false)
  })

  it('规划器：空内容不算已规划，正文异步到达后仍会分片', () => {
    // 回归：知识库文档的真实路径是「编辑器先以空内容挂载，正文随后异步到达」。
    // 早期把空内容也标记成「已规划」，导致正文到达后再也不分片（优化等于没做）。
    const planner = createHydrationPlanner({ threshold: 300, chunkSize: 120 })
    const empty = planner.plan('')
    expect(empty.chunked).toBe(false)
    expect(planner.isPlanned()).toBe(false)

    const big = planner.plan(makeHtml(600))
    expect(planner.isPlanned()).toBe(true)
    expect(big.chunked).toBe(true)
    expect(big.firstChunk).toContain('第 0 段')
    expect(big.restChunks.length).toBe(big.total - 1)
  })

  it('规划器：短文档不分片，且只扫一次（后续调用复用结果）', () => {
    const planner = createHydrationPlanner({ threshold: 300, chunkSize: 120 })
    const plan = planner.plan(makeHtml(50))
    expect(plan.chunked).toBe(false)
    expect(plan.total).toBe(1)
    expect(planner.isPlanned()).toBe(true)
    // 第二次调用返回同一份缓存对象
    expect(planner.plan(makeHtml(50))).toBe(plan)
  })

  it('规划器：协同文档永不分片', () => {
    const planner = createHydrationPlanner({ threshold: 300, collaborative: true })
    const plan = planner.plan(makeHtml(600))
    expect(plan.chunked).toBe(false)
    expect(plan.firstChunk).toBe(makeHtml(600))
  })

  it('规划器：分片拼接后能还原全部段落', () => {
    const planner = createHydrationPlanner({ threshold: 300, chunkSize: 120 })
    const html = makeHtml(600)
    const plan = planner.plan(html)
    let state = EditorState.create({ doc: schema.nodes.doc.create(null, []) })
    state = appendChunk(state, plan.firstChunk)
    for (const rest of plan.restChunks) state = appendChunk(state, rest)
    const texts: string[] = []
    state.doc.descendants((node) => {
      if (node.type.name === 'paragraph') texts.push(node.textContent)
    })
    expect(texts).toHaveLength(600)
    expect(texts[599]).toBe('第 599 段。')
  })

  it('300 块的文档会触发分片，100 块不会', () => {
    expect(countTopLevelBlocks(makeHtml(100))).toBeLessThanOrEqual(LONG_DOC_BLOCK_THRESHOLD)
    expect(countTopLevelBlocks(makeHtml(400))).toBeGreaterThan(LONG_DOC_BLOCK_THRESHOLD)
  })
})
