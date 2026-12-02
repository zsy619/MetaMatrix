import { describe, expect, it } from 'vitest'
import {
  flattenTreeIds,
  mergeSelection,
  resolveSelectionMode,
  selectRange,
  selectionCountLabel,
  toggleId,
} from './knowledgeTreeSelection'

describe('knowledgeTreeSelection · 修饰键判定', () => {
  it('普通点击是替换', () => {
    expect(resolveSelectionMode({})).toBe('replace')
    expect(resolveSelectionMode(null)).toBe('replace')
  })

  it('⌘ / Ctrl 是切换', () => {
    expect(resolveSelectionMode({ metaKey: true })).toBe('toggle')
    expect(resolveSelectionMode({ ctrlKey: true })).toBe('toggle')
  })

  it('Shift 是范围选（优先级高于 ⌘）', () => {
    expect(resolveSelectionMode({ shiftKey: true })).toBe('range')
    expect(resolveSelectionMode({ shiftKey: true, metaKey: true })).toBe('range')
  })
})

describe('knowledgeTreeSelection · 选中集合', () => {
  it('切换：已选则移除，未选则加入', () => {
    expect(toggleId([], 'a')).toEqual(['a'])
    expect(toggleId(['a'], 'a')).toEqual([])
    expect(toggleId(['a', 'b'], 'c')).toEqual(['a', 'b', 'c'])
  })

  it('范围选取锚点到目标之间的闭区间', () => {
    const ids = ['a', 'b', 'c', 'd', 'e']
    expect(selectRange(ids, 'b', 'd')).toEqual(['b', 'c', 'd'])
  })

  it('范围选反向也成立', () => {
    expect(selectRange(['a', 'b', 'c', 'd'], 'd', 'b')).toEqual(['b', 'c', 'd'])
  })

  it('锚点或目标不可见时退化为只选目标', () => {
    expect(selectRange(['a', 'b'], 'zz', 'b')).toEqual(['b'])
    expect(selectRange(['a', 'b'], 'a', 'zz')).toEqual([])
  })

  it('合并去重且保序', () => {
    expect(mergeSelection(['a', 'b'], ['b', 'c'])).toEqual(['a', 'b', 'c'])
  })

  it('树的先序遍历顺序', () => {
    const tree = [{ id: 'a', children: [{ id: 'a1' }, { id: 'a2' }] }, { id: 'b' }]
    expect(flattenTreeIds(tree)).toEqual(['a', 'a1', 'a2', 'b'])
  })

  it('计数胶囊文案', () => {
    expect(selectionCountLabel(0)).toBe('已选 0 项')
    expect(selectionCountLabel(3)).toBe('已选 3 项')
  })
})
