import { describe, expect, it } from 'vitest'
import { plainSensitiveKinds } from './sensitivePlain'

describe('明文敏感提示', () => {
  it('认出身份证、手机号和密码', () => {
    expect(plainSensitiveKinds('号码 110101199001011234 手机 13800138000')).toEqual(['身份证号', '手机号'])
    expect(plainSensitiveKinds('密码: hunter2')).toEqual(['疑似密码'])
  })

  it('普通正文不提示', () => {
    expect(plainSensitiveKinds('本周完成了导出修复')).toEqual([])
  })
})
