// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { BlockIdentity, collectIdentityNodes, readBlockId } from './blockIdentity'
import { DATABASE_BLOCK_NAME, DatabaseBlock } from './databaseBlock'
import { payloadFromAttrs } from './databaseBlockSheet'
import { syncLinkedDatabaseBlock } from './databaseBlockSync'
import {
  clearDatabaseBlockSyncStatus,
  databaseBlockSyncKey,
  getDatabaseBlockSyncStatus,
} from './databaseBlockSyncStatus'

let editor: Editor | undefined

afterEach(() => {
  editor?.destroy()
  editor = undefined
  clearDatabaseBlockSyncStatus()
})

function mount() {
  const host = document.createElement('div')
  document.body.appendChild(host)
  editor = new Editor({
    element: host,
    extensions: [StarterKit.configure({ dropcursor: false }), BlockIdentity, DatabaseBlock],
    content: '<p></p>',
  })
  return editor
}

function databaseRow(ed: Editor) {
  const row = collectIdentityNodes(ed.state.doc).find(({ node }) => node.type.name === DATABASE_BLOCK_NAME)
  if (!row) throw new Error('missing block')
  return row
}

describe('内嵌数据库块 · 表结构变更的影响', () => {
  it('拉取时丢掉字段已删除的孤儿单元格，并记下结构变更', async () => {
    const ed = mount()
    ed.commands.insertDatabaseBlock({ sheetNodeId: 'tree-1', title: '关联表' })
    const row = databaseRow(ed)
    const blockId = readBlockId(row.node) || ''
    const local = payloadFromAttrs(row.node.attrs)
    const keep = local.sheet.fields[0]!
    const drop = local.sheet.fields[1]!
    const tree = JSON.parse(JSON.stringify(local.sheet)) as typeof local.sheet
    // 树上删掉了第二个字段，但行数据里还留着它的单元格
    tree.fields = tree.fields.filter((item) => item.id !== drop.id)

    await syncLinkedDatabaseBlock(ed, 'proj', {
      direction: 'pull',
      force: true,
      sheetNodeId: 'tree-1',
      pos: row.pos,
    }, {
      load: async () => ({ kind: 'sheet', data: tree }),
      save: async () => ({}),
    })

    const next = payloadFromAttrs(databaseRow(ed).node.attrs)
    // 树上的字段集合成为内嵌块的字段集合
    expect(next.sheet.fields.map((item) => item.id)).toEqual(
      local.sheet.fields.filter((item) => item.id !== drop.id).map((item) => item.id),
    )
    expect(next.sheet.fields.map((item) => item.id)).toContain(keep.id)
    const cells = next.sheet.rows[0]!.cells
    expect(Object.keys(cells)).not.toContain(drop.id)

    const status = getDatabaseBlockSyncStatus(databaseBlockSyncKey(blockId, 'tree-1'))
    expect(status?.schema?.removed.map((item) => item.id)).toEqual([drop.id])

    // 视图里出现「表结构已变更」徽标
    const badge = ed.view.dom.querySelector('[data-sync-schema]')
    expect(badge?.textContent || '').toContain('表结构已变更')
    expect(badge?.textContent || '').toContain('删除字段 1 个')
  })

  it('字段改类型后改写不兼容的存量值', async () => {
    const ed = mount()
    ed.commands.insertDatabaseBlock({ sheetNodeId: 'tree-2', title: '关联表' })
    const row = databaseRow(ed)
    const blockId = readBlockId(row.node) || ''
    const local = payloadFromAttrs(row.node.attrs)
    const target = local.sheet.fields[0]!
    const tree = JSON.parse(JSON.stringify(local.sheet)) as typeof local.sheet
    tree.fields = tree.fields.map((item) => (item.id === target.id ? { ...item, type: 'number' as const } : item))
    tree.rows = tree.rows.map((item) => ({ ...item, cells: { ...item.cells, [target.id]: '不是数字' } }))

    await syncLinkedDatabaseBlock(ed, 'proj', {
      direction: 'pull',
      force: true,
      sheetNodeId: 'tree-2',
      pos: row.pos,
    }, {
      load: async () => ({ kind: 'sheet', data: tree }),
      save: async () => ({}),
    })

    const next = payloadFromAttrs(databaseRow(ed).node.attrs)
    expect(next.sheet.rows[0]!.cells[target.id]).toBe(0)

    const status = getDatabaseBlockSyncStatus(databaseBlockSyncKey(blockId, 'tree-2'))
    expect(status?.schema?.retyped.map((item) => item.id)).toEqual([target.id])
    expect((status?.cells?.coercedCells || 0) > 0).toBe(true)
  })
})
