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
