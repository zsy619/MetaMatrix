import { describe, expect, it } from 'vitest'
import {
  isEnabled,
  listFlags,
  readOverrides,
  resetOverrides,
  RTE_FEATURE_FLAGS,
  RTE_FEATURE_FLAGS_KEY,
  setOverride,
  type FlagStorage,
} from './rteFeatureFlags'

class MemoryStorage implements FlagStorage {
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

describe('rteFeatureFlags · 灰度开关', () => {
  it('所有开关默认关闭', () => {
    const storage = new MemoryStorage()
    for (const flag of RTE_FEATURE_FLAGS) {
      expect(isEnabled(flag.key, { userId: 'u1', projectId: 'p1' }, { storage })).toBe(false)
    }
  })

  it('未登记的开关一律关闭', () => {
    const storage = new MemoryStorage()
    expect(isEnabled('rte.notExist', {}, { storage })).toBe(false)
  })

  it('人工覆盖优先于定义口径', () => {
    const storage = new MemoryStorage()
    setOverride('rte.commandPalette', true, { storage })
    expect(isEnabled('rte.commandPalette', {}, { storage })).toBe(true)
    setOverride('rte.commandPalette', false, { storage })
    expect(isEnabled('rte.commandPalette', {}, { storage })).toBe(false)
  })

  it('清除覆盖后回到定义口径', () => {
    const storage = new MemoryStorage()
    setOverride('rte.commandPalette', true, { storage })
    setOverride('rte.commandPalette', null, { storage })
    expect(readOverrides({ storage })).toEqual({})
    expect(isEnabled('rte.commandPalette', {}, { storage })).toBe(false)
  })

  it('覆盖写入 localStorage，可跨会话读取', () => {
    const storage = new MemoryStorage()
    setOverride('rte.lazyRender', true, { storage })
    expect(storage.getItem(RTE_FEATURE_FLAGS_KEY)).toContain('rte.lazyRender')
    const other = new MemoryStorage()
    other.setItem(RTE_FEATURE_FLAGS_KEY, storage.getItem(RTE_FEATURE_FLAGS_KEY) ?? '')
    expect(isEnabled('rte.lazyRender', {}, { storage: other })).toBe(true)
  })

  it('resetOverrides 清空全部覆盖', () => {
    const storage = new MemoryStorage()
    setOverride('rte.lazyRender', true, { storage })
    setOverride('rte.virtualTable', true, { storage })
    resetOverrides({ storage })
    expect(readOverrides({ storage })).toEqual({})
  })

  it('存储内容损坏时按没有覆盖处理', () => {
    const storage = new MemoryStorage()
    storage.setItem(RTE_FEATURE_FLAGS_KEY, '{not json')
    expect(readOverrides({ storage })).toEqual({})
    expect(isEnabled('rte.commandPalette', {}, { storage })).toBe(false)
  })

  it('没有存储环境时按定义判定，不抛错', () => {
    expect(isEnabled('rte.commandPalette', {}, { storage: null })).toBe(false)
    setOverride('rte.commandPalette', true, { storage: null })
    expect(isEnabled('rte.commandPalette', {}, { storage: null })).toBe(false)
  })

  it('listFlags 汇总每个开关的判定与覆盖状态', () => {
    const storage = new MemoryStorage()
    setOverride('rte.commandPalette', true, { storage })
    const list = listFlags({ userId: 'u1' }, { storage })
    expect(list).toHaveLength(RTE_FEATURE_FLAGS.length)
    const palette = list.find((item) => item.key === 'rte.commandPalette')
    expect(palette?.enabled).toBe(true)
    expect(palette?.override).toBe(true)
    const others = list.filter((item) => item.key !== 'rte.commandPalette')
    expect(others.every((item) => item.enabled === false)).toBe(true)
  })
})

describe('rteFeatureFlags · 放行名单与百分比放量', () => {
  /** 临时插一个开关定义，测完移除，不污染真实清单。 */
  function withTempFlag(definition: { users?: string[]; projects?: string[]; percent?: number }, run: () => void) {
    const key = 'rte.tempTestFlag'
    RTE_FEATURE_FLAGS.push({ key, description: '临时测试开关', ...definition })
    try {
      run()
    } finally {
      const index = RTE_FEATURE_FLAGS.findIndex((item) => item.key === key)
      if (index >= 0) RTE_FEATURE_FLAGS.splice(index, 1)
    }
  }

  it('显式放行的用户能命中', () => {
    const storage = new MemoryStorage()
    withTempFlag({ users: ['user-a'] }, () => {
      expect(isEnabled('rte.tempTestFlag', { userId: 'user-a' }, { storage })).toBe(true)
      expect(isEnabled('rte.tempTestFlag', { userId: 'user-b' }, { storage })).toBe(false)
    })
  })

  it('显式放行的项目能命中', () => {
    const storage = new MemoryStorage()
    withTempFlag({ projects: ['proj-a'] }, () => {
      expect(isEnabled('rte.tempTestFlag', { projectId: 'proj-a' }, { storage })).toBe(true)
      expect(isEnabled('rte.tempTestFlag', { projectId: 'proj-b' }, { storage })).toBe(false)
    })
  })

  it('百分比放量对同一用户稳定', () => {
    const storage = new MemoryStorage()
    withTempFlag({ percent: 50 }, () => {
      const first = isEnabled('rte.tempTestFlag', { userId: 'user-a' }, { storage })
      const second = isEnabled('rte.tempTestFlag', { userId: 'user-a' }, { storage })
      expect(first).toBe(second)
    })
  })

  it('百分比为 0 或没有用户 id 时不放量', () => {
    const storage = new MemoryStorage()
    withTempFlag({ percent: 0 }, () => {
      expect(isEnabled('rte.tempTestFlag', { userId: 'user-a' }, { storage })).toBe(false)
    })
    withTempFlag({ percent: 100 }, () => {
      expect(isEnabled('rte.tempTestFlag', {}, { storage })).toBe(false)
    })
  })

  it('人工覆盖仍然压过名单与放量', () => {
    const storage = new MemoryStorage()
    withTempFlag({ users: ['user-a'] }, () => {
      setOverride('rte.tempTestFlag', false, { storage })
      expect(isEnabled('rte.tempTestFlag', { userId: 'user-a' }, { storage })).toBe(false)
    })
  })
})
