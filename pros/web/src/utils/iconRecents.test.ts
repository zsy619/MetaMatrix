import { describe, expect, it } from 'vitest'
import {
  ICON_RECENTS_KEY,
  clearIconRecents,
  pushIconRecent,
  readIconRecents,
  type IconRecentsStorage,
} from './iconRecents'

class MemoryStorage implements IconRecentsStorage {
  private map = new Map<string, string>()
  getItem(key: string): string | null {
    return this.map.get(key) ?? null
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value)
  }
  removeItem(key: string): void {
    this.map.delete(key)
  }
}

describe('iconRecents', () => {
  it('最近使用的图标置顶且去重', () => {
    const storage = new MemoryStorage()
    expect(pushIconRecent('📁', storage)).toEqual(['📁'])
    expect(pushIconRecent('⭐', storage)).toEqual(['⭐', '📁'])
    expect(pushIconRecent('📁', storage)).toEqual(['📁', '⭐'])
    expect(readIconRecents(storage)).toEqual(['📁', '⭐'])
  })

  it('超过上限时丢弃最旧的', () => {
    const storage = new MemoryStorage()
    for (let index = 0; index < 30; index++) pushIconRecent(`icon-${index}`, storage)
    const recents = readIconRecents(storage)
    expect(recents).toHaveLength(24)
    expect(recents[0]).toBe('icon-29')
    expect(recents).not.toContain('icon-5')
  })

  it('存储内容损坏时返回空列表而不是抛错', () => {
    const storage = new MemoryStorage()
    storage.setItem(ICON_RECENTS_KEY, '{not json')
    expect(readIconRecents(storage)).toEqual([])
    storage.setItem(ICON_RECENTS_KEY, '{"a":1}')
    expect(readIconRecents(storage)).toEqual([])
  })

  it('清空后不再保留历史', () => {
    const storage = new MemoryStorage()
    pushIconRecent('📁', storage)
    expect(clearIconRecents(storage)).toEqual([])
    expect(readIconRecents(storage)).toEqual([])
  })

  it('没有存储环境时安全降级', () => {
    expect(readIconRecents(null)).toEqual([])
    expect(pushIconRecent('📁', null)).toEqual(['📁'])
  })
})
