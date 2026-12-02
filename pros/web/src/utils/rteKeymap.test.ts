import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  buildKeymap,
  detectConflicts,
  parseShortcut,
  readOverrides,
  resetAllOverrides,
  resetOverride,
  resolveShortcut,
  setOverride,
  shortcutFromEvent,
  shortcutMatches,
  writeOverrides,
} from './rteKeymap'

const entries = [
  { commandId: 'rte.bold', title: '加粗', defaultShortcut: 'Mod-b' },
  { commandId: 'rte.italic', title: '斜体', defaultShortcut: 'Mod-i' },
]

function withStorage() {
  const store = new Map<string, string>()
  const stub = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value)
    },
    removeItem: (key: string) => {
      store.delete(key)
    },
    clear: () => store.clear(),
  }
  ;(globalThis as unknown as { localStorage: unknown }).localStorage = stub
  return store
}

afterEach(() => {
  delete (globalThis as unknown as { localStorage?: unknown }).localStorage
  vi.restoreAllMocks()
})

describe('rteKeymap', () => {
  it('解析 Mod 修饰键', () => {
    expect(parseShortcut('Mod-Shift-7')).toEqual({
      key: '7',
      mod: true,
      shift: true,
      alt: false,
    })
    expect(parseShortcut('')).toBeNull()
    expect(parseShortcut('Mod-')).toBeNull()
  })

  it('macOS 上 Mod 精确落在 ⌘，Ctrl 不算', () => {
    expect(shortcutMatches({ key: 'k', metaKey: true }, 'Mod-k', true)).toBe(true)
    expect(shortcutMatches({ key: 'k', ctrlKey: true }, 'Mod-k', true)).toBe(false)
    expect(shortcutMatches({ key: 'k', ctrlKey: true }, 'Mod-k', false)).toBe(true)
  })

  it('修饰键必须完全一致', () => {
    expect(shortcutMatches({ key: '7', metaKey: true, shiftKey: true }, 'Mod-7', true)).toBe(false)
    expect(shortcutMatches({ key: '7', metaKey: true, shiftKey: true }, 'Mod-Shift-7', true)).toBe(
      true,
    )
  })

  it('由事件反推快捷键串', () => {
    expect(shortcutFromEvent({ key: 'k', metaKey: true }, true)).toBe('Mod-k')
    expect(shortcutFromEvent({ key: 'K', metaKey: true, shiftKey: true }, true)).toBe('Mod-Shift-K')
    expect(shortcutFromEvent({ key: ' ', ctrlKey: true }, false)).toBe('Mod-Space')
  })

  it('覆盖表优先于默认键位', () => {
    withStorage()
    expect(resolveShortcut('rte.bold', entries)).toBe('Mod-b')
    setOverride('rte.bold', 'Mod-Shift-b')
    expect(resolveShortcut('rte.bold', entries)).toBe('Mod-Shift-b')
    expect(readOverrides()['rte.bold']).toBe('Mod-Shift-b')
  })

  it('空覆盖表示禁用该快捷键', () => {
    withStorage()
    setOverride('rte.bold', '')
    expect(resolveShortcut('rte.bold', entries)).toBe('')
    expect(buildKeymap(entries)['rte.bold']).toBe('')
  })

  it('检测键位冲突', () => {
    withStorage()
    writeOverrides({ 'rte.bold': 'Mod-i' })
    const conflicts = detectConflicts(entries)
    expect(conflicts).toHaveLength(1)
    expect(conflicts[0].commandIds.sort()).toEqual(['rte.bold', 'rte.italic'])
  })

  it('无冲突时返回空数组', () => {
    withStorage()
    expect(detectConflicts(entries)).toEqual([])
  })

  it('恢复单条 / 全部默认', () => {
    withStorage()
    setOverride('rte.bold', 'Mod-Shift-b')
    setOverride('rte.italic', 'Mod-Shift-i')
    resetOverride('rte.bold')
    expect(resolveShortcut('rte.bold', entries)).toBe('Mod-b')
    resetAllOverrides()
    expect(readOverrides()).toEqual({})
  })

  it('localStorage 损坏时按空表处理', () => {
    withStorage()
    ;(globalThis.localStorage as unknown as { setItem: (k: string, v: string) => void }).setItem(
      'metamatrix:rte:keymap',
      '{not json',
    )
    expect(readOverrides()).toEqual({})
  })
})
