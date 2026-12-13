// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest'
import {
  clearScrollMemory,
  readScrollMemory,
  scrollMemoryKey,
  writeScrollMemory,
} from './rteScrollMemory'

/**
 * 清单 038：阅读位置是**视图态**，必须按标签页隔离。
 *
 * 之前存在 localStorage（跨标签页共享），两个标签页打开同一篇文档
 * 会互相抢滚动位置。这里锁定「默认落 sessionStorage」。
 */

describe('rteScrollMemory 默认落 sessionStorage（清单 038）', () => {
  beforeEach(() => {
    window.localStorage.clear()
    window.sessionStorage.clear()
  })

  it('默认写进 sessionStorage，不写 localStorage', () => {
    writeScrollMemory('doc:abc', 1234)
    expect(window.sessionStorage.getItem(scrollMemoryKey('doc:abc'))).toContain('1234')
    expect(window.localStorage.getItem(scrollMemoryKey('doc:abc'))).toBeNull()
  })

  it('默认读回同一位置', () => {
    writeScrollMemory('doc:abc', 900)
    expect(readScrollMemory('doc:abc')).toBe(900)
  })

  it('回到顶部会清掉记忆', () => {
    writeScrollMemory('doc:abc', 900)
    clearScrollMemory('doc:abc')
    expect(readScrollMemory('doc:abc')).toBeNull()
  })

  it('显式传入 storage 时用传入的那个（便于测试与降级）', () => {
    const map = new Map<string, string>()
    const fake = {
      get length() {
        return map.size
      },
      clear: () => map.clear(),
      getItem: (k: string) => map.get(k) ?? null,
      key: (i: number) => Array.from(map.keys())[i] ?? null,
      removeItem: (k: string) => {
        map.delete(k)
      },
      setItem: (k: string, v: string) => {
        map.set(k, String(v))
      },
    } as Storage
    writeScrollMemory('doc:xyz', 321, fake)
    expect(readScrollMemory('doc:xyz', fake)).toBe(321)
    expect(window.sessionStorage.getItem(scrollMemoryKey('doc:xyz'))).toBeNull()
  })

  it('两个标签页（两个 sessionStorage）互不干扰', () => {
    // 模拟：标签页 A 写入
    const tabA = window.sessionStorage
    writeScrollMemory('doc:same', 500, tabA)
    // 模拟：标签页 B 有自己的 sessionStorage（这里用另一个假 storage 代表）
    const tabB = new Map<string, string>()
    const fakeB = {
      get length() {
        return tabB.size
      },
      clear: () => tabB.clear(),
      getItem: (k: string) => tabB.get(k) ?? null,
      key: (i: number) => Array.from(tabB.keys())[i] ?? null,
      removeItem: (k: string) => {
        tabB.delete(k)
      },
      setItem: (k: string, v: string) => {
        tabB.set(k, String(v))
      },
    } as Storage
    // B 标签页读不到 A 的位置 → 从顶部开始，而不是被拽到第 3 屏
    expect(readScrollMemory('doc:same', fakeB)).toBeNull()
  })
})
