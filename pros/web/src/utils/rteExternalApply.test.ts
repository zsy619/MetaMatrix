import { describe, expect, it, vi } from 'vitest'
import { decideExternalApply } from './rteExternalApply'
import { normalizeHtml } from './rteContent'

describe('外部正文回声判定（飞书级丝滑的第一道门槛）', () => {
  const html = `<p>第 1 段。</p><p>第 2 段。</p>`

  it('父层回传刚 emit 的内容 → 直接跳过，且不调用「与编辑器比较」', () => {
    const emitted = normalizeHtml(html)
    const isSame = vi.fn(() => true)
    const decision = decideExternalApply(html, emitted, isSame)
    expect(decision.skip).toBe(true)
    expect(decision.reason).toBe('echo')
    // 关键断言：回声时**不能**去问「与编辑器是否一致」——那一步要全量序列化。
    expect(isSame).not.toHaveBeenCalled()
  })

  it('内容与编辑器现状一致 → 跳过', () => {
    const decision = decideExternalApply(html, '别的内容', () => true)
    expect(decision).toEqual({ skip: true, reason: 'same' })
  })

  it('真正的外部变更 → 不跳过', () => {
    const decision = decideExternalApply(html, '别的内容', () => false)
    expect(decision).toEqual({ skip: false, reason: 'external' })
  })

  it('空内容与空 emitted 也要能比较', () => {
    // emitted 为空串时不算「回声」（没有可比的基准），交给后续判断。
    expect(decideExternalApply('', '', () => false)).toEqual({ skip: false, reason: 'external' })
    expect(decideExternalApply(undefined, '', () => false).skip).toBe(false)
    // emitted 非空但传入空 → 也不是回声
    expect(decideExternalApply('', normalizeHtml('<p>甲</p>'), () => false).skip).toBe(false)
  })
})
