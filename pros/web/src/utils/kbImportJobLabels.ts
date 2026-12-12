/**
 * 条 37：导入任务历史列表的可读文案与可恢复/可取消判定。
 * 服务端 job 已存在；此处只统一前端展示，避免 status 英文裸奔。
 */

export type KbImportJobLike = {
  id: string
  kind: string
  status: string
  total: number
  done: number
  failed?: number
  createdAt?: string
}

const KIND_LABELS: Record<string, string> = {
  feishu: '飞书',
  local: '本地文件',
  notion: 'Notion ZIP',
  csv_sheet: 'CSV 表格',
  confluence: 'Confluence',
  wiki: 'Wiki ZIP',
}

const STATUS_LABELS: Record<string, string> = {
  pending: '待继续',
  running: '进行中',
  succeeded: '已完成',
  partial: '部分完成',
  failed: '失败',
  cancelled: '已取消',
}

/** 可点「继续」的状态（关闭弹窗后恢复会话）。 */
const RESUMABLE = new Set(['pending', 'running', 'partial', 'failed'])

/** ZIP 类服务端不保留原文件，点继续只会得到明确提示；默认不当作可恢复入口。 */
const ZIP_NO_RESUME = new Set(['notion', 'wiki', 'confluence'])

/** 可取消：未成功结束的任务。 */
const CANCELLABLE = new Set(['pending', 'running', 'partial', 'failed'])

export function kbImportJobKindLabel(kind: string): string {
  return KIND_LABELS[kind] || kind || '导入'
}

export function kbImportJobStatusLabel(status: string): string {
  return STATUS_LABELS[status] || status || '未知'
}

export function kbImportJobResumable(status: string, kind?: string): boolean {
  if (!RESUMABLE.has(String(status || '').toLowerCase())) return false
  if (kind && ZIP_NO_RESUME.has(String(kind || '').toLowerCase())) return false
  return true
}

export function kbImportJobCancellable(status: string): boolean {
  return CANCELLABLE.has(String(status || '').toLowerCase())
}

export function formatKbImportJobLine(job: KbImportJobLike): string {
  const kind = kbImportJobKindLabel(job.kind)
  const status = kbImportJobStatusLabel(job.status)
  const progress = `${Number(job.done) || 0}/${Number(job.total) || 0}`
  const failed = Number(job.failed) || 0
  const failPart = failed > 0 ? ` · 失败 ${failed}` : ''
  const action = kbImportJobResumable(job.status, job.kind) ? ' · 继续' : ''
  return `${kind} · ${status} · ${progress}${failPart}${action}`
}
