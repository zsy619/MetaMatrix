/**
 * 分享访问口令的长度约束。
 *
 * 与后端 `internal/service/knowledge_v4.go` 的 minSharePasswordRunes /
 * maxSharePasswordRunes 必须保持一致，否则前端放行、后端 400。
 */
export const MIN_SHARE_PASSWORD_LENGTH = 6
export const MAX_SHARE_PASSWORD_LENGTH = 64

/** 校验口令长度；空口令表示「不设口令」，直接放行。 */
export function validateSharePassword(password: string): string | null {
  const trimmed = password.trim()
  if (!trimmed) return null
  if (trimmed.length < MIN_SHARE_PASSWORD_LENGTH) {
    return `访问口令至少 ${MIN_SHARE_PASSWORD_LENGTH} 位字符`
  }
  if (trimmed.length > MAX_SHARE_PASSWORD_LENGTH) {
    return `访问口令最多 ${MAX_SHARE_PASSWORD_LENGTH} 位字符`
  }
  return null
}

/** 口令强度档位：0 很弱 / 1 弱 / 2 中 / 3 强。 */
export type SharePasswordStrength = 0 | 1 | 2 | 3

export const SHARE_PASSWORD_STRENGTH_LABELS: Record<SharePasswordStrength, string> = {
  0: '很弱',
  1: '弱',
  2: '中',
  3: '强',
}

/**
 * 评估口令强度（纯提示，不参与校验）。
 *
 * 与后端 `SharePasswordStrength` 同一套规则：长度 + 字符种类。
 * 刻意不做「必须含符号」这类硬规则——真正的防线是按 IP 限流与口令摘要，
 * 强度条只是提醒创建者别随手起一个 `123456`。
 */
export function scoreSharePassword(password: string): SharePasswordStrength {
  const value = password.trim()
  if (!value) return 0
  let score = 0
  if (value.length >= 10) score++
  if (value.length >= 14) score++
  let kinds = 0
  if (/[a-z]/.test(value)) kinds++
  if (/[A-Z]/.test(value)) kinds++
  if (/[0-9]/.test(value)) kinds++
  if (/[^a-zA-Z0-9]/.test(value)) kinds++
  if (kinds >= 2) score++
  if (kinds >= 3) score++
  return Math.min(score, 3) as SharePasswordStrength
}

/** 强度条对应的提示文案；空口令返回空串（不显示强度条）。 */
export function sharePasswordHint(password: string): string {
  if (!password.trim()) return ''
  const level = scoreSharePassword(password)
  if (level === 0) return '很弱：建议 10 位以上并混用大小写、数字或符号'
  if (level === 1) return '弱：再加长一些或混用多种字符'
  if (level === 2) return '中：可以接受，长度越长越难猜'
  return '强：足够应付按 IP 限流下的爆破尝试'
}
