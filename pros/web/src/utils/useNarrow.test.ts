// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick } from 'vue'
import { mount } from '@vue/test-utils'
import {
  NARROW_MQ,
  TABLET_MQ,
  canMatchMedia,
  readMediaQuery,
  useNarrow,
} from './useNarrow'

/** 造一个可被测的 matchMedia：记录监听并允许手动触发。 */
function installMatchMedia(initialMatches: Record<string, boolean> = {}) {
  const listeners = new Map<string, Set<(e: MediaQueryListEvent) => void>>()
  const state = { ...initialMatches }
  const spy = vi.fn((query: string) => ({
    matches: state[query] ?? false,
    media: query,
    addEventListener: (_: string, cb: (e: MediaQueryListEvent) => void) => {
      if (!listeners.has(query)) listeners.set(query, new Set())
      listeners.get(query)!.add(cb)
    },
    removeEventListener: (_: string, cb: (e: MediaQueryListEvent) => void) => {
      listeners.get(query)?.delete(cb)
    },
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => true,
  }))
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: spy,
  })
  return {
    spy,
    state,
    /** 模拟视口变化：改值并通知所有监听者。 */
    fire(query: string, matches: boolean) {
      state[query] = matches
      listeners.get(query)?.forEach((cb) => {
        cb({ matches } as MediaQueryListEvent)
      })
    },
    listenerCount(query: string) {
      return listeners.get(query)?.size ?? 0
    },
  }
}

describe('响应式断点常量', () => {
  it('窄屏断点是 768px', () => {
    expect(NARROW_MQ).toBe('(max-width: 768px)')
  })

  it('平板断点是 1024px', () => {
    expect(TABLET_MQ).toBe('(max-width: 1024px)')
  })
})

describe('readMediaQuery', () => {
  it('环境不支持 matchMedia 时回落到 fallback', () => {
    const original = window.matchMedia
    // @ts-expect-error 故意删掉，模拟老环境
    delete window.matchMedia
    expect(canMatchMedia()).toBe(false)
    expect(readMediaQuery(NARROW_MQ, true)).toBe(true)
    expect(readMediaQuery(NARROW_MQ, false)).toBe(false)
    window.matchMedia = original
  })

  it('matchMedia 抛错时也回落到 fallback', () => {
    const original = window.matchMedia
    window.matchMedia = (() => {
      throw new Error('boom')
    }) as unknown as typeof window.matchMedia
    expect(readMediaQuery(NARROW_MQ, true)).toBe(true)
    window.matchMedia = original
  })

  it('正常环境读出真实值', () => {
    installMatchMedia({ [NARROW_MQ]: true })
    expect(readMediaQuery(NARROW_MQ)).toBe(true)
    expect(readMediaQuery(TABLET_MQ)).toBe(false)
  })
})

describe('useNarrow', () => {
  it('初始值取自 matchMedia', () => {
    installMatchMedia({ [NARROW_MQ]: true })
    const Comp = defineComponent({
      setup() {
        const narrow = useNarrow()
        return () => h('div', String(narrow.value))
      },
    })
    const w = mount(Comp)
    expect(w.text()).toBe('true')
  })

  it('断点变化时响应式更新', async () => {
    const mm = installMatchMedia({ [NARROW_MQ]: false })
    const Comp = defineComponent({
      setup() {
        const narrow = useNarrow()
        return () => h('div', String(narrow.value))
      },
    })
    const w = mount(Comp)
    expect(w.text()).toBe('false')
    mm.fire(NARROW_MQ, true)
    await nextTick()
    expect(w.text()).toBe('true')
  })

  it('卸载时移除监听（不泄漏）', () => {
    const mm = installMatchMedia({ [NARROW_MQ]: false })
    const Comp = defineComponent({
      setup() {
        const narrow = useNarrow()
        return () => h('div', String(narrow.value))
      },
    })
    const w = mount(Comp)
    expect(mm.listenerCount(NARROW_MQ)).toBe(1)
    w.unmount()
    expect(mm.listenerCount(NARROW_MQ)).toBe(0)
  })

  it('环境无 matchMedia 时不报错，值保持 fallback', () => {
    const original = window.matchMedia
    // @ts-expect-error 故意删掉
    delete window.matchMedia
    const Comp = defineComponent({
      setup() {
        const narrow = useNarrow(NARROW_MQ, false)
        return () => h('div', String(narrow.value))
      },
    })
    const w = mount(Comp)
    expect(w.text()).toBe('false')
    window.matchMedia = original
  })

  it('resize 时重新读断点（change 事件丢失时的兜底）', async () => {
    const mm = installMatchMedia({ [NARROW_MQ]: false })
    const Comp = defineComponent({
      setup() {
        const narrow = useNarrow()
        return () => h('div', String(narrow.value))
      },
    })
    const w = mount(Comp)
    expect(w.text()).toBe('false')
    // 只改 matchMedia 的返回值，不触发 change 事件（模拟事件丢失的环境）
    mm.state[NARROW_MQ] = true
    window.dispatchEvent(new Event('resize'))
    await nextTick()
    expect(w.text()).toBe('true')
  })

  it('卸载时移除 resize 监听', () => {
    installMatchMedia({ [NARROW_MQ]: false })
    const Comp = defineComponent({
      setup() {
        const narrow = useNarrow()
        return () => h('div', String(narrow.value))
      },
    })
    const w = mount(Comp)
    w.unmount()
    // 卸载后再触发 resize 不应抛错
    expect(() => window.dispatchEvent(new Event('resize'))).not.toThrow()
  })
})
