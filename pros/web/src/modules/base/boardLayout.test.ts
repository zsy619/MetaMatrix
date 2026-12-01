import { describe, expect, it } from 'vitest'
import {
  attachmentCoverUrl,
  calendarCells,
  galleryCardFields,
  kanbanColumnKey,
  kanbanDropValue,
  kanbanOverLimit,
} from './boardLayout'

describe('看板与画廊布局', () => {
  it('多选的卡片只归到第一个标签', () => {
    expect(kanbanColumnKey(['进行中', '阻塞'])).toBe('进行中')
    expect(kanbanColumnKey([])).toBe('未分类')
  })

  it('拖到另一列时替换所在标签，不把卡片复制出去', () => {
    expect(kanbanDropValue('multi_select', ['进行中', '阻塞'], '完成')).toEqual(['完成', '阻塞'])
    expect(kanbanDropValue('single_select', '进行中', '完成')).toBe('完成')
  })

  it('列满了就不再放入新卡片', () => {
    expect(kanbanOverLimit(3, 3, false)).toBe(true)
    expect(kanbanOverLimit(3, 3, true)).toBe(false)
    expect(kanbanOverLimit(2, 0, false)).toBe(false)
  })

  it('画廊默认展示 6 个字段，公式和引用不占位', () => {
    const fields = [
      { id: 'title', type: 'text', isPrimary: true },
      { id: 'f', type: 'formula' },
      ...Array.from({ length: 7 }, (_, i) => ({ id: `t${i}`, type: 'text' })),
    ]
    expect(galleryCardFields(fields).map((field) => field.id)).toEqual(['t0', 't1', 't2', 't3', 't4', 't5'])
  })

  it('封面优先用图片地址', () => {
    expect(attachmentCoverUrl([{ url: 'https://a/a.pdf' }, { url: 'https://a/a.png', mime: 'image/png' }])).toBe(
      'https://a/a.png',
    )
  })

  it('周视图是 7 天，日程是 14 天', () => {
    const anchor = new Date(2026, 11, 2)
    expect(calendarCells(anchor, 'week')).toHaveLength(7)
    expect(calendarCells(anchor, 'agenda')).toHaveLength(14)
    expect(calendarCells(anchor, 'day')).toHaveLength(1)
    expect(calendarCells(anchor, 'month').filter((cell) => cell.inRange).length).toBe(31)
  })
})
