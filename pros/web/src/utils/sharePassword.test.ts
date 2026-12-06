import { describe, expect, it } from 'vitest'
import {
  MAX_SHARE_PASSWORD_LENGTH,
  MIN_SHARE_PASSWORD_LENGTH,
  scoreSharePassword,
  sharePasswordHint,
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

describe('scoreSharePassword', () => {
  it('空口令为 0 档', () => {
    expect(scoreSharePassword('')).toBe(0)
    expect(scoreSharePassword('   ')).toBe(0)
  })

  it('纯数字短口令最弱', () => {
    expect(scoreSharePassword('123456')).toBe(0)
  })

  it('长度与字符种类共同加分', () => {
    expect(scoreSharePassword('abcdefghij')).toBe(1)
    expect(scoreSharePassword('Abcdefghij')).toBe(2)
    expect(scoreSharePassword('Abcdefghij1234')).toBe(3)
  })

  it('档位上限为 3', () => {
    expect(scoreSharePassword('Abcdefghij1234!@#$')).toBe(3)
  })
})

describe('sharePasswordHint', () => {
  it('空口令不给提示', () => {
    expect(sharePasswordHint('')).toBe('')
  })

  it('弱口令给出可执行的建议', () => {
    expect(sharePasswordHint('123456')).toContain('10 位')
  })

  it('强口令不再提示加长', () => {
    expect(sharePasswordHint('Abcdefghij1234')).toContain('强')
  })
})
