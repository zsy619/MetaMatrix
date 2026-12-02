import { describe, expect, it } from 'vitest'
import {
  RECENT_OPENED_KEY,
  RECENT_OPENED_LIMIT,
  formatRecentOpened,
  getRecentOpenedAt,
  readRecentOpened,
  recordOpened,
  type StorageLike,
} from './knowledgeTreeRecent'

function fakeStore(
  initial: Record<string, string> = {},
): StorageLike & { data: Record<string, string> } {
  const data = { ...initial }
  return {
    data,
    getItem(key: string) {
      return key in data ? data[key] : null
    },
    setItem(key: string, value: string) {
      data[key] = value
    },
  }
}

describe('knowledgeTreeRecent · 读写', () => {
  it('空存储返回空映射', () => {
    expect(readRecentOpened(fakeStore())).toEqual({})
    expect(readRecentOpened(null)).toEqual({})
  })

  it('记录一次打开并写回存储', () => {
    const store = fakeStore()
    const map = recordOpened(store, 'n1', 1000)
    expect(map.n1).toBe(1000)
    expect(store.data[RECENT_OPENED_KEY]).toBe('{"n1":1000}')
  })

  it('再次打开刷新时间戳', () => {
    const store = fakeStore()
    recordOpened(store, 'n1', 1000)
    const map = recordOpened(store, 'n1', 2000)
    expect(map.n1).toBe(2000)
  })

  it('超过上限时按时间倒序淘汰最旧的', () => {
    const store = fakeStore()
    for (let i = 0; i < RECENT_OPENED_LIMIT + 20; i += 1) {
      recordOpened(store, `n${i}`, 1000 + i)
    }
    const map = readRecentOpened(store)
    expect(Object.keys(map).length).toBe(RECENT_OPENED_LIMIT)
    expect(map.n0).toBeUndefined()
    expect(map[`n${RECENT_OPENED_LIMIT + 19}`]).toBe(RECENT_OPENED_LIMIT + 1019)
  })

  it('损坏的 JSON 退化成空映射，不抛错', () => {
    const store = fakeStore({ [RECENT_OPENED_KEY]: '{not json' })
    expect(readRecentOpened(store)).toEqual({})
  })

  it('非对象的 JSON 退化成空映射', () => {
    const store = fakeStore({ [RECENT_OPENED_KEY]: '[1,2]' })
    expect(readRecentOpened(store)).toEqual({})
  })

  it('写入抛错时静默降级', () => {
    const broken: StorageLike = {
      getItem: () => null,
      setItem: () => {
        throw new Error('quota')
      },
    }
    expect(() => recordOpened(broken, 'n1', 1)).not.toThrow()
  })

  it('读取单个节点的最近打开时间', () => {
    expect(getRecentOpenedAt({ n1: 5 }, 'n1')).toBe(5)
    expect(getRecentOpenedAt({ n1: 5 }, 'n2')).toBeNull()
    expect(getRecentOpenedAt(null, 'n1')).toBeNull()
  })
})

describe('knowledgeTreeRecent · 展示文案', () => {
  const now = 1_700_000_000_000

  it('1 分钟内', () => {
    expect(formatRecentOpened(now - 10_000, now)).toBe('刚刚打开')
  })

  it('小时内按分钟', () => {
    expect(formatRecentOpened(now - 3 * 60_000, now)).toBe('3 分钟前打开')
  })

  it('24 小时内按小时', () => {
    expect(formatRecentOpened(now - 5 * 3_600_000, now)).toBe('5 小时前打开')
  })

  it('30 天内按天', () => {
    expect(formatRecentOpened(now - 3 * 86_400_000, now)).toBe('3 天前打开')
  })

  it('更早显示具体日期', () => {
    const at = new Date(2026, 0, 15, 10, 0, 0).getTime()
    const later = new Date(2026, 2, 20, 10, 0, 0).getTime()
    expect(formatRecentOpened(at, later)).toBe('1 月 15 日打开')
  })

  it('时间戳落在未来时按「刚刚打开」处理', () => {
    expect(formatRecentOpened(now + 60_000, now)).toBe('刚刚打开')
  })

  it('非法时间戳返回空串', () => {
    expect(formatRecentOpened(0, now)).toBe('')
    expect(formatRecentOpened(Number.NaN, now)).toBe('')
  })
})
