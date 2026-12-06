/**
 * 分享页的导出入口与白名单解析（纯逻辑，便于单测）。
 *
 * 口径（与服务端 `knowledge_share_export.go` 对齐）：
 * - `exportsBlocked = true`（服务端存的是 `none`）：一个格式都不给；
 * - `allowedExports` 非空：只给名单内的格式；
 * - `allowedExports` 为空（服务端存空串 = 不额外限制）：
 *   **分享页不提供导出入口**。分享者没显式勾选格式，就不该默认把正文送出去；
 *   需要开放时在分享对话框里勾选即可。
 */
import { SHARE_EXPORT_FORMATS, type ShareExportFormat } from '../api/shareExportPolicy'

export type ShareExportPolicyLike = {
  allowedExports?: string[] | null
  exportsBlocked?: boolean | null
}

/** 分享页应当展示的导出格式（空数组 = 不展示导出入口）。 */
export function shareExportFormats(policy: ShareExportPolicyLike | null | undefined): ShareExportFormat[] {
  if (!policy) return []
  if (policy.exportsBlocked === true) return []
  const raw = Array.isArray(policy.allowedExports) ? policy.allowedExports : []
  const out: ShareExportFormat[] = []
  for (const item of raw) {
    const value = String(item || '').trim().toLowerCase()
    if (value === 'none') continue
    const hit = SHARE_EXPORT_FORMATS.find((fmt) => fmt.value === value)
    if (hit && !out.includes(hit.value)) out.push(hit.value)
  }
  // 按固定的展示顺序（PDF / Markdown / HTML / Word / EPUB）输出。
  return SHARE_EXPORT_FORMATS.filter((fmt) => out.includes(fmt.value)).map((fmt) => fmt.value)
}

/** 某个格式是否允许导出。 */
export function shareExportAllowed(
  policy: ShareExportPolicyLike | null | undefined,
  format: ShareExportFormat,
): boolean {
  return shareExportFormats(policy).includes(format)
}

/** 导出文件名：`标题.扩展名`。 */
export function shareExportFileName(title: string | null | undefined, format: ShareExportFormat): string {
  const base = String(title || '').trim() || '未命名文档'
  const safe = base.replace(/[\\/:*?"<>|\r\n]+/g, '_').slice(0, 80)
  const ext: Record<ShareExportFormat, string> = {
    pdf: 'pdf',
    md: 'md',
    html: 'html',
    docx: 'docx',
    epub: 'epub',
  }
  return `${safe}.${ext[format]}`
}

/** 格式的中文名（用于提示文案）。 */
export function shareExportLabel(format: ShareExportFormat): string {
  return SHARE_EXPORT_FORMATS.find((item) => item.value === format)?.label || format.toUpperCase()
}
