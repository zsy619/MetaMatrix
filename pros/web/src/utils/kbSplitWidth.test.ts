// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest'
import {
  KB_SPLIT_PANEL_DEFAULT,
  KB_SPLIT_PANEL_KEY,
  KB_SPLIT_PANEL_MIN,
  clampKbSplitWidth,
  readKbSplitWidth,
  writeKbSplitWidth,
} from './kbSplitWidth'

describe('分屏左栏宽度记忆（清单 004）', () => {
  beforeEach(() => {
    window.localStorage.clear()
  })

  it('没有记录时返回默认宽度', () => {
    expect(readKbSplitWidth()).toBe(KB_SPLIT_PANEL_DEFAULT)
  })

  it('存取往返一致', () => {
    writeKbSplitWidth(640)
    expect(readKbSplitWidth()).toBe(640)
  })

  it('小于下限的宽度被抬到下限', () => {
    expect(clampKbSplitWidth(10)).toBe(KB_SPLIT_PANEL_MIN)
    writeKbSplitWidth(10)
    expect(readKbSplitWidth()).toBe(KB_SPLIT_PANEL_MIN)
  })

  it('非法值回落默认值', () => {
    expect(clampKbSplitWidth('abc')).toBe(KB_SPLIT_PANEL_DEFAULT)
    expect(clampKbSplitWidth(null)).toBe(KB_SPLIT_PANEL_DEFAULT)
    expect(clampKbSplitWidth(NaN)).toBe(KB_SPLIT_PANEL_DEFAULT)
  })

  it('存储的脏数据不卡住读取', () => {
    window.localStorage.setItem(KB_SPLIT_PANEL_KEY, 'not-a-number')
    expect(readKbSplitWidth()).toBe(KB_SPLIT_PANEL_DEFAULT)
  })

  it('写入超界宽度时也按下限保存', () => {
    writeKbSplitWidth(10)
    expect(window.localStorage.getItem(KB_SPLIT_PANEL_KEY)).toBe(String(KB_SPLIT_PANEL_MIN))
  })

  it('与左侧树面板宽度是两份独立记忆', () => {
    expect(KB_SPLIT_PANEL_KEY).not.toBe('metamatrix:kb:left-panel-width')
  })
})
