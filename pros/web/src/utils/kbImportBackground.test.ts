import { describe, expect, it, vi } from 'vitest'
import {
  kbImportInflightCount,
  notifyKbImportBackground,
  subscribeKbImportBackground,
  trackKbImport,
} from './kbImportBackground'

describe('kbImportBackground (条 37)', () => {
  it('trackKbImport 增减 inflight', async () => {
    expect(kbImportInflightCount()).toBe(0)
    const p = trackKbImport(async () => {
      expect(kbImportInflightCount()).toBe(1)
      return 42
    })
    expect(kbImportInflightCount()).toBe(1)
    await expect(p).resolves.toBe(42)
    expect(kbImportInflightCount()).toBe(0)
  })

  it('subscribe 收到 imported 事件', () => {
    const spy = vi.fn()
    const off = subscribeKbImportBackground(spy)
    notifyKbImportBackground({
      type: 'imported',
      projectId: 'p1',
      nodes: [{ id: 'n1', title: 'A' }],
      message: 'ok',
    })
    expect(spy).toHaveBeenCalledTimes(1)
    off()
    notifyKbImportBackground({ type: 'done', projectId: 'p1' })
    expect(spy).toHaveBeenCalledTimes(1)
  })
})
