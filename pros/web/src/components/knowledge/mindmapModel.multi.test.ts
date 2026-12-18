// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import {
  batchRemoveNodes,
  batchSetPriority,
  batchShiftLevel,
  buildTree,
  copySubtrees,
  emptyMindmap,
  migrateMindmap,
  pasteSubtrees,
  selectNodeRange,
  toggleSelectedId,
  type MindmapDoc,
} from './mindmapModel'

const sample = (): MindmapDoc =>
  migrateMindmap({
    title: '项目',
    children: [
      { title: '甲' },
      { title: '乙', children: [{ title: '乙一' }] },
      { title: '丙' },
    ],
  })

describe('思维导图多选', () => {
  it('Shift 选区间：按大纲顺序取 anchor → target 的连续节点', () => {
    const doc = sample()
    const ids = buildTree(doc)[0].children.map((child) => child.node.id)
    const range = selectNodeRange(doc, ids[0]!, ids[2]!)
    expect(range).toHaveLength(3)
    expect(range[0]).toBe(ids[0])
    expect(range[2]).toBe(ids[2])
  })

  it('Shift 反向选择也能得到同一段', () => {
    const doc = sample()
    const ids = buildTree(doc)[0].children.map((child) => child.node.id)
    const forward = selectNodeRange(doc, ids[0]!, ids[2]!)
    const backward = selectNodeRange(doc, ids[2]!, ids[0]!)
    expect(backward).toEqual(forward)
  })

  it('Cmd 点选：加选与取消', () => {
    let selected = toggleSelectedId([], 'a')
    expect(selected).toEqual(['a'])
    selected = toggleSelectedId(selected, 'b')
    expect(selected).toEqual(['a', 'b'])
    selected = toggleSelectedId(selected, 'a')
    expect(selected).toEqual(['b'])
  })

  it('批量删除：祖先在集合里时，子孙不重复删', () => {
    const doc = sample()
    const tree = buildTree(doc)[0]
    const parent = tree.children[1].node.id
    const child = tree.children[1].children[0].node.id
    const removed = batchRemoveNodes(doc, [parent, child])
    expect(removed).toContain(parent)
    expect(doc.nodes.some((node) => node.id === parent)).toBe(false)
    expect(doc.nodes.some((node) => node.id === child)).toBe(false)
  })

  it('批量删除后不留下孤儿边', () => {
    const doc = sample()
    const tree = buildTree(doc)[0]
    batchRemoveNodes(doc, [tree.children[1].node.id])
    const ids = new Set(doc.nodes.map((node) => node.id))
    expect(doc.edges.every((edge) => ids.has(edge.source) && ids.has(edge.target))).toBe(true)
  })

  it('批量设置优先级', () => {
    const doc = sample()
    const ids = buildTree(doc)[0].children.map((child) => child.node.id)
    expect(batchSetPriority(doc, ids, 3)).toBe(3)
    for (const id of ids) {
      expect(doc.nodes.find((node) => node.id === id)?.priority).toBe(3)
    }
  })

  it('批量升降级', () => {
    const doc = sample()
    const ids = buildTree(doc)[0].children.map((child) => child.node.id)
    expect(batchShiftLevel(doc, [ids[1]!], 'indent')).toBe(1)
    expect(batchShiftLevel(doc, [ids[1]!], 'outdent')).toBe(1)
  })

  it('批量复制与粘贴：多棵树粘到目标节点下', () => {
    const doc = sample()
    const tree = buildTree(doc)[0]
    const clip = copySubtrees(doc, [tree.children[0].node.id, tree.children[2].node.id])
    expect(clip?.nodes.length).toBeGreaterThanOrEqual(2)
    const target = emptyMindmap('目标')
    const pasted = pasteSubtrees(target, clip, target.nodes[0]!.id)
    expect(pasted).toHaveLength(2)
    expect(target.nodes.some((node) => node.title === '甲')).toBe(true)
    expect(target.nodes.some((node) => node.title === '丙')).toBe(true)
  })
})

