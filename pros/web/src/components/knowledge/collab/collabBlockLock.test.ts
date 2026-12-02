import { afterEach, describe, expect, it } from 'vitest'
import { Schema } from '@tiptap/pm/model'
import { EditorState } from '@tiptap/pm/state'
import * as Y from 'yjs'
import { Awareness, relayAwareness } from './collabAwareness'
import {
  allBlockLocks,
  blockContentRange,
  blockIdAt,
  buildLockDecorations,
  collabBlockLockPlugin,
  findBlockedBlock,
  findIdentityNode,
  isBlockLocked,
  localBlockLock,
  lockedBlockIds,
  parseBlockLockState,
  publishBlockLock,
  publishBlockLockFor,
  remoteBlockLocks,
  resolveBlockLockDecision,
} from './collabBlockLock'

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

describe('collabBlockLock · awareness 字段', () => {
  it('解析合法锁，非法状态当作没锁', () => {
    expect(parseBlockLockState({ blockLock: { blockId: 'b1', name: '张三', color: '#2563eb', at: 5 } }))
      .toEqual({ blockId: 'b1', name: '张三', color: '#2563eb', at: 5 })
    expect(parseBlockLockState({ blockLock: null })).toBeNull()
    expect(parseBlockLockState({ blockLock: { blockId: '  ' } })).toBeNull()
    expect(parseBlockLockState(null)).toBeNull()
    expect(parseBlockLockState('nope')).toBeNull()
  })

  it('发布与释放本地锁', () => {
    const aw = makeAwareness()
    publishBlockLockFor(aw, 'b1', { name: '李四', color: '#059669' }, 100)
    expect(localBlockLock(aw)).toMatchObject({ blockId: 'b1', name: '李四', at: 100 })
    publishBlockLock(aw, null)
    expect(localBlockLock(aw)).toBeNull()
  })

  it('远端锁能通过 awareness 中继过来，自己不算远端', () => {
    const a = makeAwareness()
    const b = makeAwareness()
    publishBlockLockFor(a, 'b1', { name: '王五', color: '#dc2626' }, 10)
    relayAwareness(a, b)

    expect(remoteBlockLocks(b)).toHaveLength(1)
    expect(remoteBlockLocks(b)[0]).toMatchObject({ blockId: 'b1', name: '王五' })
    expect(remoteBlockLocks(a)).toHaveLength(0)
    expect(allBlockLocks(b)).toHaveLength(1)
    expect(isBlockLocked('b1', remoteBlockLocks(b))).toBe(true)
    expect(isBlockLocked('b2', remoteBlockLocks(b))).toBe(false)
    expect(lockedBlockIds(remoteBlockLocks(b))).toEqual(['b1'])
  })
})

describe('collabBlockLock · 冲突裁决', () => {
  const remote = { blockId: 'b1', name: '王五', at: 100, clientId: 2 }

  it('先到先得：远端更早则本地被拦', () => {
    const decision = resolveBlockLockDecision({
      blockId: 'b1',
      local: { blockId: 'b1', at: 200 },
      remotes: [remote],
    })
    expect(decision.allowed).toBe(false)
    expect(decision.reason).toBe('locked-by-remote')
    expect(decision.lockedBy?.name).toBe('王五')
    expect(decision.message).toContain('王五')
  })

  it('先到先得：本地更早则本地可以继续写', () => {
    const decision = resolveBlockLockDecision({
      blockId: 'b1',
      local: { blockId: 'b1', at: 50 },
      remotes: [remote],
    })
    expect(decision.allowed).toBe(true)
  })

  it('本地优先：本地持有时不被远端打断', () => {
    const decision = resolveBlockLockDecision({
      blockId: 'b1',
      local: { blockId: 'b1', at: 999 },
      remotes: [remote],
      policy: 'local-priority',
    })
    expect(decision.allowed).toBe(true)
  })

  it('没有锁 / 不在块内一律放行', () => {
    expect(resolveBlockLockDecision({ blockId: 'b1', remotes: [] }).allowed).toBe(true)
    expect(resolveBlockLockDecision({ blockId: null, remotes: [remote] }).reason).toBe('no-block')
  })
})

describe('collabBlockLock · 块定位与只读拦截', () => {
  it('能按 data-block-id 找到块并算出正文范围', () => {
    const doc = makeDoc()
    const hit = findIdentityNode(doc, 'b2')
    expect(hit).not.toBeNull()
    expect(hit!.node.textContent).toBe('第二段')
    const range = blockContentRange(doc, 'b2')
    expect(range).not.toBeNull()
    expect(range!.to).toBeGreaterThan(range!.from)
    expect(findIdentityNode(doc, 'nope')).toBeNull()
  })

  it('能反查位置所在块', () => {
    const doc = makeDoc()
    expect(blockIdAt(doc, 2)).toBe('b1')
    expect(blockIdAt(doc, 8)).toBe('b2')
    expect(blockIdAt(doc, 99999)).toBeNull()
  })

  it('改动被锁的块会被拦下，改动别的块放行', () => {
    const doc = makeDoc()
    const state = EditorState.create({ doc, schema })
    const locks = [{ blockId: 'b1', name: '王五', at: 1, clientId: 2 }]

    const editLocked = state.tr.insertText('X', 2)
    const hit = findBlockedBlock(editLocked, locks, null)
    expect(hit?.blockId).toBe('b1')

    const editOther = state.tr.insertText('X', 9)
    expect(findBlockedBlock(editOther, locks, null)).toBeNull()
  })

  it('插件 filterTransaction 会丢弃写入被锁块的输入', () => {
    const doc = makeDoc()
    const aw = makeAwareness()
    const locked: Array<{ blockId: string; clientId: number; name?: string }> = [
      { blockId: 'b1', clientId: 999, name: '王五' },
    ]
    const blocked: string[] = []
    const state = EditorState.create({
      doc,
      schema,
      plugins: [
        collabBlockLockPlugin({
          awareness: aw,
          getLocks: () => locked as never,
          onBlocked: (hit) => blocked.push(hit.blockId),
        }),
      ],
    })

    const res = state.applyTransaction(state.tr.insertText('X', 2))
    expect(res.transactions).toHaveLength(0)
    expect(res.state.doc.textContent).toBe('第一段第二段')
    expect(blocked).toEqual(['b1'])
  })

  it('被锁块会画出描边装饰', () => {
    const doc = makeDoc()
    const deco = buildLockDecorations(doc, [
      { blockId: 'b1', clientId: 3, name: '王五', color: '#dc2626' },
    ])
    const list = deco.find()
    expect(list).toHaveLength(1)
    expect(decoAttrs(list[0]!).class).toBe('collab-block-locked')
  })
})

