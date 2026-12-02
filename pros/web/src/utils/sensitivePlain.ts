/** 保存前提示。只认身份证号、手机号和「密码:」这类明文，不拦截保存。 */
export function plainSensitiveKinds(text: string): string[] {
  const source = String(text || '')
  const kinds: string[] = []
  if (/\d{17}[\dXx]/.test(source)) kinds.push('身份证号')
  if (/1[3-9]\d{9}/.test(source)) kinds.push('手机号')
  if (/(?:password|passwd|密码)\s*[:：=]\s*\S{4,}/i.test(source)) kinds.push('疑似密码')
  return kinds
}
