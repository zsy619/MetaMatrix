import { describe, expect, it } from 'vitest'
import {
  MAX_SHARE_PASSWORD_LENGTH,
  MIN_SHARE_PASSWORD_LENGTH,
  validateSharePassword,
} from './sharePassword'

describe('validateSharePassword', () => {
  it('空口令放行（表示不设口令）', () => {
    expect(validateSharePassword('')).toBeNull()
    expect(validateSharePassword('   ')).toBeNull()
  })

  it('短口令被拒', () => {
    expect(validateSharePassword('abc')).toContain(String(MIN_SHARE_PASSWORD_LENGTH))
  })

  it('长度刚好到下限放行', () => {
    expect(validateSharePassword('abcdef')).toBeNull()
  })

  it('超长口令被拒', () => {
    expect(validateSharePassword('a'.repeat(MAX_SHARE_PASSWORD_LENGTH + 1))).toContain(
      String(MAX_SHARE_PASSWORD_LENGTH),
    )
  })
})
