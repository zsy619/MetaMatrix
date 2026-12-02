import { describe, expect, it } from 'vitest'
import {
  clearUnsaved,
  consumeUnsaved,
  listUnsaved,
  stashUnsaved,
  takeUnsaved,
  UNSAVED_DRAFTS_KEY,
  type DraftStorage,
} from './rteCrashRecovery'

class MemoryStorage implements DraftStorage {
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

describe('rteCrashRecovery · 未保存正文暂存', () => {
  it('暂存后能读回同一份正文', () => {
    const storage = new MemoryStorage()
    stashUnsaved('doc-1', '<p>你好</p>', { storage, now: () => 1000 })
    const draft = takeUnsaved('doc-1', { storage, now: () => 2000 })
    expect(draft?.html).toBe('<p>你好</p>')
    expect(draft?.docId).toBe('doc-1')
    expect(draft?.savedAt).toBe(1000)
  })

  it('takeUnsaved 不删除草稿，clearUnsaved 才丢弃', () => {
    const storage = new MemoryStorage()
    stashUnsaved('doc-1', '<p>A</p>', { storage })
    expect(takeUnsaved('doc-1', { storage })).not.toBeNull()
    expect(takeUnsaved('doc-1', { storage })).not.toBeNull()
    clearUnsaved('doc-1', { storage })
    expect(takeUnsaved('doc-1', { storage })).toBeNull()
  })

  it('consumeUnsaved 取出并删除', () => {
    const storage = new MemoryStorage()
    stashUnsaved('doc-1', '<p>A</p>', { storage })
    expect(consumeUnsaved('doc-1', { storage })?.html).toBe('<p>A</p>')
    expect(takeUnsaved('doc-1', { storage })).toBeNull()
  })

  it('不同文档互不覆盖', () => {
    const storage = new MemoryStorage()
    stashUnsaved('doc-1', '<p>一</p>', { storage })
    stashUnsaved('doc-2', '<p>二</p>', { storage })
    expect(takeUnsaved('doc-1', { storage })?.html).toBe('<p>一</p>')
    expect(takeUnsaved('doc-2', { storage })?.html).toBe('<p>二</p>')
  })

  it('超过保留期的残留视为过期并自动清理', () => {
    const storage = new MemoryStorage()
    stashUnsaved('doc-1', '<p>旧</p>', { storage, now: () => 1000 })
    const draft = takeUnsaved('doc-1', { storage, now: () => 1000 + 25 * 60 * 60 * 1000 })
    expect(draft).toBeNull()
    expect(storage.getItem(UNSAVED_DRAFTS_KEY)).not.toContain('旧')
  })

  it('maxAgeMs 传 0 表示永不过期', () => {
    const storage = new MemoryStorage()
    stashUnsaved('doc-1', '<p>旧</p>', { storage, now: () => 1000 })
    const draft = takeUnsaved('doc-1', {
      storage,
      now: () => 1000 + 100 * 60 * 60 * 1000,
      maxAgeMs: 0,
    })
    expect(draft).not.toBeNull()
  })

  it('超长正文被截断', () => {
    const storage = new MemoryStorage()
    const html = 'x'.repeat(100)
    const draft = stashUnsaved('doc-1', html, { storage, maxLength: 10 })
    expect(draft?.html).toHaveLength(10)
  })

  it('存储损坏时当作没有残留，不抛错', () => {
    const storage = new MemoryStorage()
    storage.setItem(UNSAVED_DRAFTS_KEY, '{not json')
    expect(takeUnsaved('doc-1', { storage })).toBeNull()
    expect(listUnsaved({ storage })).toEqual([])
  })

  it('写入失败（配额满）时返回 null 且不抛错', () => {
    const storage = new MemoryStorage()
    storage.setItem = () => {
      throw new Error('QuotaExceededError')
    }
    expect(stashUnsaved('doc-1', '<p>A</p>', { storage })).toBeNull()
  })

  it('没有存储环境时安全降级', () => {
    expect(stashUnsaved('doc-1', '<p>A</p>', { storage: null })).toBeNull()
    expect(takeUnsaved('doc-1', { storage: null })).toBeNull()
    expect(listUnsaved({ storage: null })).toEqual([])
  })

  it('列出全部未过期草稿，最新的在前', () => {
    const storage = new MemoryStorage()
    stashUnsaved('doc-1', '<p>一</p>', { storage, now: () => 1000 })
    stashUnsaved('doc-2', '<p>二</p>', { storage, now: () => 2000 })
    const list = listUnsaved({ storage, now: () => 3000 })
    expect(list.map((item) => item.docId)).toEqual(['doc-2', 'doc-1'])
  })
})
