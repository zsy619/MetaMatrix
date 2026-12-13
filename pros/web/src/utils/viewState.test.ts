// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import {
  VIEW_STATE_PREFIX,
  currentTabId,
  viewStateKey,
  viewStateStorage,
} from './viewState'

describe('视图态隔离（清单 038）', () => {
  it('视图态用 view: 前缀，与文档态的键不混淆', () => {
    expect(VIEW_STATE_PREFIX).toBe('view:')
    expect(viewStateKey('tab-id')).toBe('view:tab-id')
  })

  it('视图态存储是 sessionStorage（每个标签页一份）', () => {
    const store = viewStateStorage()
    expect(store).not.toBeNull()
    expect(store).toBe(window.sessionStorage)
    // 关键：不是 localStorage —— 那是跨标签页共享的
    expect(store).not.toBe(window.localStorage)
  })

  it('本标签页 id 稳定不变', () => {
    const first = currentTabId()
    expect(first).toBeTruthy()
    expect(currentTabId()).toBe(first)
  })

  it('sessionStorage 里的数据不会出现在 localStorage 里', () => {
    window.sessionStorage.setItem('view:probe', 'x')
    expect(window.localStorage.getItem('view:probe')).toBeNull()
    window.sessionStorage.removeItem('view:probe')
  })
})
