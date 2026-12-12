import { describe, expect, it } from 'vitest'
import {
  DOC_PAYLOAD_TOO_LARGE_MESSAGE,
  MAX_DOC_PAYLOAD_BYTES,
  payloadSizeBytes,
  payloadTooLarge,
} from './docPayloadLimits'

describe('docPayloadLimits', () => {
  it('空载荷不算超限', () => {
    expect(payloadSizeBytes(null)).toBe(0)
    expect(payloadSizeBytes('')).toBe(0)
    expect(payloadTooLarge(null)).toBe(false)
  })

  it('按 UTF-8 字节计算，中文一个字算 3 字节', () => {
    expect(payloadSizeBytes('中')).toBe(3)
    expect(payloadSizeBytes({ html: '中' })).toBe(new TextEncoder().encode(JSON.stringify({ html: '中' })).length)
  })

  it('超过原来的 2MB 也不再判定为超限', () => {
    const big = 'x'.repeat(MAX_DOC_PAYLOAD_BYTES + 1)
    expect(payloadTooLarge(big)).toBe(false)
    expect(payloadTooLarge('x'.repeat(1024))).toBe(false)
  })

  it('提示语写明上限', () => {
    expect(DOC_PAYLOAD_TOO_LARGE_MESSAGE).toContain('2MB')
  })
})
