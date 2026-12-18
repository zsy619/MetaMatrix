import assert from 'node:assert/strict'
import {
  buildRteContextMenuItems,
  resolveContextMenuPosition,
} from './rteContextMenu.ts'

// 无选区：剪切/复制/清格式/删除都不可用
const empty = buildRteContextMenuItems({ hasSelection: false, editable: true })
const byId = (list: typeof empty, id: string) => list.find((i) => i.action === id)
assert.equal(byId(empty, 'cut')?.disabled, true)
assert.equal(byId(empty, 'copy')?.disabled, true)
assert.equal(byId(empty, 'delete')?.disabled, true)
assert.equal(byId(empty, 'clearFormat')?.disabled, true)

// 有选区：剪贴板与删除类可用
const withSel = buildRteContextMenuItems({ hasSelection: true, editable: true })
assert.equal(byId(withSel, 'cut')?.disabled, false)
assert.equal(byId(withSel, 'copy')?.disabled, false)
assert.equal(byId(withSel, 'delete')?.disabled, false)
assert.equal(byId(withSel, 'delete')?.danger, true)

// 只读态：格式与写入类不可用，复制仍可用
const readonly = buildRteContextMenuItems({ hasSelection: true, editable: false })
assert.equal(byId(readonly, 'copy')?.disabled, false)
assert.equal(byId(readonly, 'bold')?.disabled, true)
assert.equal(byId(readonly, 'paste')?.disabled, true)

// 状态高亮
const active = buildRteContextMenuItems({
  hasSelection: true,
  editable: true,
  bold: true,
  italic: true,
  link: true,
})
assert.equal(byId(active, 'bold')?.active, true)
assert.equal(byId(active, 'italic')?.active, true)
assert.equal(byId(active, 'link')?.active, true)
assert.equal(byId(active, 'link')?.label, '编辑链接')

// 没有链接时显示「插入链接」
const noLink = buildRteContextMenuItems({ hasSelection: true, editable: true })
assert.equal(byId(noLink, 'link')?.label, '插入链接')

// 评论项受 canComment 控制
assert.ok(byId(buildRteContextMenuItems({ hasSelection: true, canComment: true }), 'comment'))
assert.equal(byId(buildRteContextMenuItems({ hasSelection: true, canComment: false }), 'comment'), undefined)

// 分组：格式组与插入组之间有分隔线
assert.equal(byId(empty, 'bold')?.separatorBefore, true)
assert.equal(byId(empty, 'link')?.separatorBefore, true)
assert.equal(byId(empty, 'clearFormat')?.separatorBefore, true)

// 落点：不越界
const pos = resolveContextMenuPosition(
  900,
  700,
  { width: 208, height: 340 },
  { width: 1000, height: 768 },
)
assert.equal(pos.x, 1000 - 208 - 8)
assert.equal(pos.y, 768 - 340 - 8)

// 落点：贴近点击点
const pos2 = resolveContextMenuPosition(100, 120, { width: 208, height: 340 }, { width: 1000, height: 768 })
assert.equal(pos2.x, 100)
assert.equal(pos2.y, 120)

console.log('rteContextMenu ok')

