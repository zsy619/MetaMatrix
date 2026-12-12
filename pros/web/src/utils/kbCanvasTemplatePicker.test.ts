import { describe, expect, it } from 'vitest'
import {
  filterCanvasTemplateItems,
  pushCanvasTemplateRecent,
  resolveCanvasTemplateRecentItems,
} from './kbCanvasTemplatePicker'

const items = [
  { id: 'swot', name: 'SWOT', description: '战略分析' },
  { id: 'bcg', name: 'BCG', description: '矩阵' },
  { id: 'kano', name: 'Kano', description: '需求' },
]

describe('kbCanvasTemplatePicker', () => {
  it('filters by name / description / id', () => {
    expect(filterCanvasTemplateItems(items, '战略').map((i) => i.id)).toEqual(['swot'])
    expect(filterCanvasTemplateItems(items, 'bcg').map((i) => i.id)).toEqual(['bcg'])
    expect(filterCanvasTemplateItems(items, '').length).toBe(3)
  })

  it('keeps recent order with dedupe and cap', () => {
    expect(pushCanvasTemplateRecent(['a', 'b'], 'b', 8)).toEqual(['b', 'a'])
    expect(pushCanvasTemplateRecent(['1', '2', '3'], '9', 2)).toEqual(['9', '1'])
  })

  it('resolves recent items that still exist', () => {
    expect(resolveCanvasTemplateRecentItems(items, ['kano', 'missing', 'swot']).map((i) => i.id)).toEqual([
      'kano',
      'swot',
    ])
  })
})
