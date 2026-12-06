import { describe, expect, it } from 'vitest'
import { shareErrorText } from './knowledge'

describe('分享失效说明', () => {
  it('按原因码给出可读说明', () => {
    expect(shareErrorText('share_revoked', 410)).toContain('撤销')
    expect(shareErrorText('share_expired', 410)).toContain('有效期')
    expect(shareErrorText('share_consumed', 410)).toContain('一次性')
    expect(shareErrorText('share_forbidden', 403)).toContain('权限')
    expect(shareErrorText('validation_error', 400)).toContain('口令')
  })

  it('未知原因码回落到状态码兜底', () => {
    expect(shareErrorText('', 410)).toContain('已失效')
    expect(shareErrorText('', 403)).toContain('权限')
    expect(shareErrorText('', 404)).toContain('无效')
  })
})
