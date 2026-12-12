/**
 * 分享的导出格式白名单。
 *
 * 分享页的导出是在浏览器里生成的，所以真正的口径是：
 *   - 服务端在分享内容里下发 allowedExports / exportsBlocked；
 *   - 前端据此禁用导出入口，并在「完全禁止导出」时拦掉打印 / 另存；
 *   - 每次导出动作都上报服务端留痕（谁在什么时候想导出什么格式）。
 *
 * 这个文件独立于 api/knowledge.ts，避免与其它模块的接口改动互相踩。
 */
import { ApiError, apiRequest } from './http'

export type ShareExportFormat = 'pdf' | 'md' | 'html' | 'docx' | 'epub'

/** 允许的导出格式（顺序即展示顺序）。 */
export const SHARE_EXPORT_FORMATS: { value: ShareExportFormat; label: string }[] = [
  { value: 'pdf', label: 'PDF' },
  { value: 'md', label: 'Markdown' },
  { value: 'html', label: 'HTML' },
  { value: 'docx', label: 'Word' },
  { value: 'epub', label: 'EPUB' },
]

/** 分享里允许的导出格式白名单（空数组 = 不额外限制）。 */
export type ShareExportPolicy = {
  allowedExports?: ShareExportFormat[] | string[]
  exportsBlocked?: boolean
}

/** 更新一条分享的导出格式白名单。 */
export function updateShareExportPolicy(
  documentId: string,
  shareId: string,
  allowedExports: ShareExportFormat[],
) {
  return apiRequest<{ id: string; allowedExports: string }>(
    `/documents/${documentId}/shares/${shareId}/exports`,
    { method: 'PATCH', body: { allowedExports } },
  )
}

/**
 * 创建分享链接（带导出格式白名单）。
 *
 * 与 api/knowledge.ts 的 createShare 是同一个接口，
 * 这里单独一份是为了把「导出策略」这个字段加进请求体，
 * 又不去改动其它模块正在改的接口文件。
 */
export function createShareWithExportPolicy(
  documentId: string,
  input: {
    role: 'view' | 'comment' | 'edit'
    expiresAt?: string | null
    password?: string
    allowCopy?: boolean
    allowedExports?: ShareExportFormat[]
    scope?: 'internet' | 'org' | 'users'
    allowUsers?: string
    maxViews?: number
    passwordFailLimit?: number
    oneTime?: boolean
  },
) {
  return apiRequest<{ id: string; token: string; allowedExports?: string }>(
    `/documents/${documentId}/shares`,
    { method: 'POST', body: input },
  )
}

/**
 * 上报一次导出动作。
 *
 * 返回 allowed=false 表示这次导出被服务端策略拒绝，
 * 前端据此提示访客（而不是静默失败）。
 */
export async function reportShareExportAttempt(token: string, format: string) {
  try {
    const res = await apiRequest<{ allowed: boolean }>(
      `/knowledge/shares/${token}/export-attempt`,
      { method: 'POST', body: { format } },
    )
    return res.allowed !== false
  } catch (error) {
    // 服务端明确拒绝（403 / 404）时必须阻断：策略判定在服务端是硬闸门。
    // 网络抖动这类「上报没送到」才允许放行——否则一次断网就把导出全禁了。
    const status = error instanceof ApiError ? error.status : 0
    if (status === 403 || status === 404) return false
    return true
  }
}
