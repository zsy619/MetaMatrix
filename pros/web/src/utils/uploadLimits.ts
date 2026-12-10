/**
 * 系统统一的附件上传上限。
 *
 * 所有「上传到素材库」的附件入口共用这里的同一个值：
 * - 知识库导入「文件」模式
 * - 富文本编辑器插入附件
 * - 多维表格附件字段
 * - 媒体库里的图片 / 音视频上传
 *
 * 网关（nginx client_max_body_size / Caddy request_body max_size）请求体上限是 8MB，
 * 所以超过阈值的文件必须走分片上传（每片 4MB < 8MB），否则会被网关拦成 413。
 */

/** 统一的附件上传上限：100MB。 */
export const MAX_ATTACHMENT_UPLOAD_BYTES = 100 * 1024 * 1024

/** 网关请求体上限：8MB。整文件上传超过这个大小一定会被网关拦下。 */
export const GATEWAY_BODY_LIMIT_BYTES = 8 * 1024 * 1024

/** 单个分片大小：4MB，必须小于网关上限，否则分片自己也会被拦。 */
export const MEDIA_PART_SIZE_BYTES = 4 * 1024 * 1024

/** 超过这个大小就走分片上传，保证单次请求体不超过网关上限。 */
export const MEDIA_CHUNK_THRESHOLD = MEDIA_PART_SIZE_BYTES

/** 体积显示：整数值不带小数点（100MB），其余保留一位小数（13.2MB）。 */
export function formatMegabytes(bytes: number): string {
  const mb = bytes / 1024 / 1024
  return Number.isInteger(mb) ? `${mb}MB` : `${mb.toFixed(1)}MB`
}

/** 超过统一上限时的中文提示；没超过返回 null。 */
export function attachmentUploadTooLarge(size: number): string | null {
  if (size <= MAX_ATTACHMENT_UPLOAD_BYTES) return null
  return `文件超过 ${formatMegabytes(MAX_ATTACHMENT_UPLOAD_BYTES)}（当前 ${formatMegabytes(size)}），请压缩后再上传。`
}
