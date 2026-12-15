import { afterEach, describe, expect, it } from 'vitest'
import { Schema } from '@tiptap/pm/model'
import type { Node as PmNode } from '@tiptap/pm/model'
import { EditorState, TextSelection } from '@tiptap/pm/state'
import * as Y from 'yjs'
import { Awareness, relayAwareness } from './collabAwareness'
import {
  anchorFromSelection,
  buildRemoteSelectionDecorations,
  collabRemoteSelectionPlugin,
  nearestBlockId,
  parseRemoteSelectionState,
  publishRemoteSelection,
  remoteSelectionPluginKey,
  remoteSelections,
  resolveAnchorPos,
  resolveRemoteSelection,
  resolveRemoteSelectionRanges,
  selectionBackground,
} from './collabRemoteSelection'

const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: {
      group: 'block',
      content: 'inline*',
      attrs: { dataBlockId: { default: null } },
      toDOM: (node) => ['p', { 'data-block-id': node.attrs.dataBlockId }, 0],
      parseDOM: [
        {
          tag: 'p',
          getAttrs: (dom: HTMLElement) => ({ dataBlockId: dom.getAttribute('data-block-id') }),
        },
      ],
    },
    text: { group: 'inline' },
  },
})

function makeDoc() {
  return schema.node('doc', null, [
    schema.node('paragraph', { dataBlockId: 'b1' }, schema.text('第一段')),
    schema.node('paragraph', { dataBlockId: 'b2' }, schema.text('第二段')),
  ])
}

/** 取出装饰上的 attrs（prosemirror-view 的公开类型里没有暴露 type）。 */
function decoAttrs(deco: { from: number; to: number }): Record<string, string> {
  const inner = deco as unknown as { type: { attrs: Record<string, string> } }
  return inner.type.attrs
}

const awarenessList: Awareness[] = []
const docList: Y.Doc[] = []

function makeAwareness(): Awareness {
  const ydoc = new Y.Doc()
  docList.push(ydoc)
  const awareness = new Awareness(ydoc)
  awarenessList.push(awareness)
  return awareness
}

afterEach(() => {
  while (awarenessList.length) {
    try {
      awarenessList.pop()?.destroy()
    } catch {
      /* ignore */
    }
  }
  while (docList.length) {
    try {
      docList.pop()?.destroy()
    } catch {
      /* ignore */
    }
  }
})

describe('collabRemoteSelection · 广播与解析', () => {
  it('非法状态当作没有选区', () => {
    expect(parseRemoteSelectionState(null)).toBeNull()
    expect(parseRemoteSelectionState({ remoteSelection: null })).toBeNull()
    expect(parseRemoteSelectionState({ remoteSelection: { anchor: {} } })).toBeNull()
  })

  it('发布后能被其它端读到', () => {
    const a = makeAwareness()
    const b = makeAwareness()
    publishRemoteSelection(
      a,
      {
        anchor: { blockId: 'b1', offset: 1 },
        head: { blockId: 'b1', offset: 3 },
        user: { name: '王五', color: '#dc2626' },
      },
      42,
    )
    relayAwareness(a, b)
    const list = remoteSelections(b)
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ name: '王五', color: '#dc2626', at: 42 })
    expect(list[0].anchor).toEqual({ blockId: 'b1', offset: 1 })
    expect(remoteSelections(a)).toHaveLength(0)
  })
})

describe('collabRemoteSelection · 锚点定位', () => {
  it('由选区构造锚点时带上块 id 与块内偏移', () => {
    const doc = makeDoc()
    const sel = TextSelection.create(doc, 2)
    const anchor = anchorFromSelection(doc, sel)
    expect(anchor.blockId).toBe('b1')
    expect(anchor.offset).toBe(1)
    expect(nearestBlockId(doc, 9)).toBe('b2')
  })

  it('锚点能还原成绝对位置', () => {
    const doc = makeDoc()
    expect(resolveAnchorPos(doc, { blockId: 'b1', offset: 2 })).toBe(3)
    expect(resolveAnchorPos(doc, { blockId: 'b1', offset: 999 })).toBe(4)
    expect(resolveAnchorPos(doc, { pos: 3 })).toBe(3)
    expect(resolveAnchorPos(doc, {})).toBeNull()
  })

  it('别人在前面插段落后，块内选区依然对得上', () => {
    const doc = makeDoc()
    const before = resolveAnchorPos(doc, { blockId: 'b2', offset: 1 })
    expect(before).toBe(7)
    // 模拟别人在第一段前面插入一个新段落：绝对位置整体漂移。
    const children: PmNode[] = []
    doc.content.forEach((node) => children.push(node))
    const grown = schema.node('doc', null, [
      schema.node('paragraph', { dataBlockId: 'b0' }, schema.text('新增段')),
      ...children,
    ])
    const after = resolveAnchorPos(grown, { blockId: 'b2', offset: 1 })
    expect(after).toBe(7 + 5)
    // 但块内偏移仍然是 1，落在同一个字上。
    expect(nearestBlockId(grown, after as number)).toBe('b2')
  })

  it('解析成区间；空选区返回 null', () => {
    const doc = makeDoc()
    const range = resolveRemoteSelection(doc, {
      clientId: 3,
      anchor: { blockId: 'b1', offset: 1 },
      head: { blockId: 'b1', offset: 3 },
    })
    expect(range).toEqual({ from: 2, to: 4 })
    const empty = resolveRemoteSelection(doc, {
      clientId: 3,
      anchor: { blockId: 'b1', offset: 1 },
      head: { blockId: 'b1', offset: 1 },
    })
    expect(empty).toBeNull()
  })
})

describe('collabRemoteSelection · 装饰', () => {
  it('远端选区会画出半透明高亮', () => {
    const doc = makeDoc()
    const ranges = resolveRemoteSelectionRanges(doc, [
      {
        clientId: 3,
        anchor: { blockId: 'b1', offset: 0 },
        head: { blockId: 'b1', offset: 2 },
        color: '#2563eb',
        name: '王五',
      },
    ])
    expect(ranges).toHaveLength(1)
    const deco = buildRemoteSelectionDecorations(doc, [
      {
        clientId: 3,
        anchor: { blockId: 'b1', offset: 0 },
        head: { blockId: 'b1', offset: 2 },
        color: '#2563eb',
        name: '王五',
      },
    ])
    const list = deco.find()
    expect(list).toHaveLength(1)
    const attrs = decoAttrs(list[0]!)
    expect(attrs.class).toBe('collab-remote-selection')
    expect(attrs.style).toContain('rgba(37, 99, 235, 0.16)')
    expect(attrs['data-collab-selection-name']).toBe('王五')
  })

  it('颜色非法时用兜底色', () => {
    expect(selectionBackground('nope')).toBe('rgba(37, 99, 235, 0.16)')
    expect(selectionBackground('#dc2626')).toBe('rgba(220, 38, 38, 0.16)')
  })

  it('插件在文档变化后按块 id 重新定位选区', () => {
    const doc = makeDoc()
    const selections = [
      {
        clientId: 3,
        anchor: { blockId: 'b2', offset: 0 },
        head: { blockId: 'b2', offset: 2 },
        color: '#2563eb',
      },
    ]
    const before = buildRemoteSelectionDecorations(doc, selections)
    expect(before.find()).toHaveLength(1)

    // 别人在前面插入 2 个字，绝对位置整体后移；块 id 定位不受影响。
    const state = EditorState.create({ doc, schema })
    const next = state.apply(state.tr.insertText('新增', 1))
    const after = buildRemoteSelectionDecorations(next.doc, selections)
    const list = after.find()
    expect(list).toHaveLength(1)
    expect(list[0].from).toBe(8)
  })

  it('本地打字只平移他人选区，不按块重查', () => {
    const doc = makeDoc()
    let reads = 0
    const selections = [
      {
        clientId: 3,
        anchor: { blockId: 'b2', offset: 0 },
        head: { blockId: 'b2', offset: 2 },
        color: '#2563eb',
      },
    ]
    const plugin = collabRemoteSelectionPlugin({
      awareness: makeAwareness(),
      getSelections: () => {
        reads += 1
        return selections
      },
    })
    let state = EditorState.create({ doc, schema, plugins: [plugin] })
    const afterInit = reads
    const beforeFrom = remoteSelectionPluginKey.getState(state)!.decos.find()[0]!.from
    state = state.apply(state.tr.insertText('新增', 1))
    expect(reads).toBe(afterInit)
    const mapped = remoteSelectionPluginKey.getState(state)!.decos.find()[0]!
    expect(mapped.from).toBe(beforeFrom + 2)
    const caret = state.selection
    state = state.apply(state.tr.setMeta(remoteSelectionPluginKey, { refresh: true }))
    expect(reads).toBe(afterInit + 1)
    expect(state.selection.eq(caret)).toBe(true)
  })
})

