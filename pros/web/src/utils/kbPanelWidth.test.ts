// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest'
import {
  KB_LEFT_PANEL_DEFAULT,
  KB_LEFT_PANEL_KEY,
  KB_LEFT_PANEL_MAX,
  KB_LEFT_PANEL_MIN,
  clampKbPanelWidth,
  readKbPanelWidth,
  writeKbPanelWidth,
} from './kbPanelWidth'

describe('知识库左侧面板宽度记忆', () => {
  beforeEach(() => {
    window.localStorage.clear()
  })

  it('没有记录时返回默认宽度', () => {
    expect(readKbPanelWidth()).toBe(KB_LEFT_PANEL_DEFAULT)
  })

  it('写入后能读回同一个宽度', () => {
    writeKbPanelWidth(360)
    expect(readKbPanelWidth()).toBe(360)
  })

  it('宽度被夹在合法区间内', () => {
    expect(clampKbPanelWidth(10)).toBe(KB_LEFT_PANEL_MIN)
    expect(clampKbPanelWidth(9999)).toBe(KB_LEFT_PANEL_MAX)
    expect(clampKbPanelWidth('abc')).toBe(KB_LEFT_PANEL_DEFAULT)
    expect(clampKbPanelWidth(305.6)).toBe(306)
  })

  it('损坏的记录回落到默认宽度', () => {
    window.localStorage.setItem(KB_LEFT_PANEL_KEY, 'not-a-number')
    expect(readKbPanelWidth()).toBe(KB_LEFT_PANEL_DEFAULT)
  })

  it('写入超界宽度时也按区间保存', () => {
    writeKbPanelWidth(1000)
    expect(window.localStorage.getItem(KB_LEFT_PANEL_KEY)).toBe(String(KB_LEFT_PANEL_MAX))
  })
})
