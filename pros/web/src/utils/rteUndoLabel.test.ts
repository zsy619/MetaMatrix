import { describe, expect, it } from 'vitest'
import {
  buildUndoTimeline,
  classifyTransaction,
  describeUndoAction,
  shouldCloseUndoGroup,
} from './rteUndoLabel'

describe('rteUndoLabel', () => {
  it('纯输入归为 input', () => {
    expect(classifyTransaction({ docChanged: true })).toBe('input')
  })

  it('块类型变化归为 structure', () => {
    expect(classifyTransaction({ docChanged: true, removedType: 'paragraph', addedType: 'heading' })).toBe(
      'structure',
    )
  })

  it('插入 / 删除块分别归类', () => {
    expect(classifyTransaction({ docChanged: true, addedType: 'table' })).toBe('insert')
    expect(classifyTransaction({ docChanged: true, removedType: 'table' })).toBe('delete')
  })

  it('粘贴有独立标记', () => {
    expect(classifyTransaction({ docChanged: true, meta: { paste: true } })).toBe('paste')
  })

  it('仅选区变化不算内容改动', () => {
    expect(classifyTransaction({ docChanged: false })).toBe('other')
  })

  it('生成中文撤销文案', () => {
    expect(describeUndoAction({ docChanged: true, removedType: 'table' })).toBe('撤销删除表格')
    expect(describeUndoAction({ docChanged: true, addedType: 'heading' })).toBe('撤销插入标题')
    expect(describeUndoAction({ docChanged: true, meta: { paste: true } })).toBe('撤销粘贴')
    expect(describeUndoAction({ docChanged: true })).toBe('撤销输入')
  })

  it('结构调整会切段，输入不会', () => {
    const input = { docChanged: true }
    expect(shouldCloseUndoGroup(input, { docChanged: true })).toBe(false)
    expect(
      shouldCloseUndoGroup(input, { docChanged: true, removedType: 'paragraph', addedType: 'heading' }),
    ).toBe(true)
  })

  it('粘贴总是独立一步', () => {
    expect(shouldCloseUndoGroup({ docChanged: true }, { docChanged: true, meta: { paste: true } })).toBe(
      true,
    )
  })

  it('撤销时间线合并同名相邻项', () => {
    const out = buildUndoTimeline([
      { label: '撤销输入', at: 3 },
      { label: '撤销输入', at: 2 },
      { label: '撤销删除表格', at: 1 },
    ])
    expect(out).toHaveLength(2)
    expect(out[0].count).toBe(2)
  })
})
