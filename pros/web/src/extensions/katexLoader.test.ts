// @vitest-environment happy-dom
/**
 * katex 懒加载器。
 *
 * 要点：
 * 1. 幂等：多次 ensureKatex 只加载一次；
 * 2. 订阅者只在「首次到位」时收到一次通知；
 * 3. 已就绪时 onKatexReady 同步调用；
 * 4. 加载失败后允许重试（loader 被清空）。
 */
import { describe, expect, it } from 'vitest'
import { ensureKatex, getKatex, onKatexReady } from './katexLoader'

describe('katex 懒加载', () => {
  it('ensureKatex 返回同一个 Promise（幂等）', () => {
    const a = ensureKatex()
    const b = ensureKatex()
    expect(a).toBe(b)
  })

  it('加载完成后 getKatex 返回实例', async () => {
    const mod = await ensureKatex()
    expect(typeof mod.renderToString).toBe('function')
    expect(getKatex()).not.toBeNull()
  })

  it('订阅者在就绪后被通知一次', async () => {
    await ensureKatex()
    let called = 0
    onKatexReady(() => {
      called += 1
    })
    expect(called).toBe(1)
  })

  it('就绪后再订阅是同步调用', async () => {
    await ensureKatex()
    let called = 0
    onKatexReady(() => {
      called += 1
    })
    expect(called).toBe(1)
  })
})
