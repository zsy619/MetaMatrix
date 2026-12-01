import { describe, expect, it } from 'vitest'
import { ganttDayWidth, resizeBar, shiftBar, toggleDependency } from './ganttLayout'

describe('甘特排期', () => {
  it('周和月比日更密', () => {
    expect(ganttDayWidth('day')).toBeGreaterThan(ganttDayWidth('week'))
    expect(ganttDayWidth('week')).toBeGreaterThan(ganttDayWidth('month'))
  })

  it('整条平移保持工期', () => {
    expect(shiftBar('2026-12-01', '2026-12-03', 2)).toEqual({
      start: '2026-12-03',
      end: '2026-12-05',
    })
  })

  it('拉左缘不能把开始拖过结束', () => {
    expect(resizeBar('2026-12-01', '2026-12-02', 'start', 10)).toEqual({
      start: '2026-12-02',
      end: '2026-12-02',
    })
  })

  it('依赖点一次加上，再点一次去掉', () => {
    expect(toggleDependency(['a'], 'b')).toEqual(['a', 'b'])
    expect(toggleDependency(['a', 'b'], 'b')).toEqual(['a'])
  })
})