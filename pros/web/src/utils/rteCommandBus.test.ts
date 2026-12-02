import { describe, expect, it, vi } from 'vitest'
import { createCommandBus, RTE_COMMAND } from './rteCommandBus'

describe('rteCommandBus', () => {
  it('注册后可按 id 取出并执行', async () => {
    const bus = createCommandBus()
    const run = vi.fn()
    bus.register({ id: 'a', title: '加粗', group: '编辑', run })
    expect(bus.get('a')?.title).toBe('加粗')
    const ok = await bus.dispatch('a', { editor: null, editable: true })
    expect(ok).toBe(true)
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('命令不存在时 dispatch 返回 false', async () => {
    const bus = createCommandBus()
    expect(await bus.dispatch('nope', { editor: null, editable: true })).toBe(false)
  })

  it('enabled 返回 false 时不执行', async () => {
    const bus = createCommandBus()
    const run = vi.fn()
    bus.register({
      id: 'b',
      title: '只读时禁用',
      group: '编辑',
      enabled: (ctx) => ctx.editable,
      run,
    })
    expect(await bus.dispatch('b', { editor: null, editable: false })).toBe(false)
    expect(run).not.toHaveBeenCalled()
  })

  it('run 返回 false 时 dispatch 视为失败', async () => {
    const bus = createCommandBus()
    bus.register({ id: 'c', title: '失败', group: '工具', run: () => false })
    expect(await bus.dispatch('c', { editor: null, editable: true })).toBe(false)
  })

  it('注销后命令消失', async () => {
    const bus = createCommandBus()
    const dispose = bus.register({ id: 'd', title: '临时', group: '工具', run: () => {} })
    dispose()
    expect(bus.get('d')).toBeUndefined()
  })

  it('registerAll 批量注册，可整体注销', () => {
    const bus = createCommandBus()
    const dispose = bus.registerAll([
      { id: 'e', title: 'E', group: '工具', run: () => {} },
      { id: 'f', title: 'F', group: '工具', run: () => {} },
    ])
    expect(bus.list()).toHaveLength(2)
    dispose()
    expect(bus.list()).toHaveLength(0)
  })

  it('订阅者在命令表变化时被通知', () => {
    const bus = createCommandBus()
    const listener = vi.fn()
    const off = bus.subscribe(listener)
    bus.register({ id: 'g', title: 'G', group: '工具', run: () => {} })
    expect(listener).toHaveBeenCalled()
    off()
    listener.mockClear()
    bus.register({ id: 'h', title: 'H', group: '工具', run: () => {} })
    expect(listener).not.toHaveBeenCalled()
  })

  it('订阅者抛错不影响其它订阅者与总线', () => {
    const bus = createCommandBus()
    const good = vi.fn()
    bus.subscribe(() => {
      throw new Error('boom')
    })
    bus.subscribe(good)
    expect(() => bus.register({ id: 'i', title: 'I', group: '工具', run: () => {} })).not.toThrow()
    expect(good).toHaveBeenCalled()
  })

  it('命令 id 常量稳定', () => {
    expect(RTE_COMMAND.openCommandPalette).toBe('rte.openCommandPalette')
    expect(RTE_COMMAND.openShortcuts).toBe('rte.openShortcuts')
  })
})
