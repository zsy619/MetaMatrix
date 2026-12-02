import { describe, expect, it } from 'vitest'
import { baselineSlipDays, criticalTaskIds, startAfterLag } from './ganttLayout'
import { expandRecurrence, kanbanAssigneeOverLimit } from './boardLayout'
import { cellFormatColor } from './conditionalFormat'
import { buildHierarchy } from './hierarchyLayout'

describe('多维表格扩充', () => {
  it('关键路径取工期最长的依赖链，提前量会把开始日推后', () => {
    expect(startAfterLag('2026-01-01', 2)).toBe('2026-01-03')
    const critical = criticalTaskIds([
      { id: 'a', start: '2026-01-01', end: '2026-01-02', deps: [] },
      { id: 'b', start: '2026-01-03', end: '2026-01-03', deps: ['a'] },
      { id: 'c', start: '2026-01-01', end: '2026-01-10', deps: [] },
    ])
    expect(critical).toEqual(['c'])
    expect(baselineSlipDays('2026-01-05', '2026-01-01')).toBe(4)
  })

  it('日历重复展开，看板按人计算容量', () => {
    expect(expandRecurrence('2026-01-01', 'weekly', '2026-01-01', '2026-01-20')).toEqual([
      '2026-01-01',
      '2026-01-08',
      '2026-01-15',
    ])
    expect(kanbanAssigneeOverLimit({ 甲: 2 }, '甲', 2, false)).toBe(true)
    expect(kanbanAssigneeOverLimit({ 甲: 1 }, '甲', 2, false)).toBe(false)
  })

  it('条件格式命中后返回颜色，层级按父记录收树', () => {
    expect(cellFormatColor([{ fieldId: 'f', operator: 'eq', value: '高', color: '#e53935' }], 'f', '高')).toBe('#e53935')
    expect(cellFormatColor([{ fieldId: 'f', operator: 'eq', value: '高', color: '#e53935' }], 'f', '低')).toBe('')
    const tree = buildHierarchy(
      [
        { id: 'root', parent: '' },
        { id: 'child', parent: 'root' },
      ],
      (row) => row.parent,
    )
    expect(tree).toHaveLength(1)
    expect(tree[0]?.children.map((node) => node.id)).toEqual(['child'])
  })
})
