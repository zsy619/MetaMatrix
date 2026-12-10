import { describe, expect, it } from 'vitest'
import {
  GATEWAY_BODY_LIMIT_BYTES,
  MAX_ATTACHMENT_UPLOAD_BYTES,
  MEDIA_CHUNK_THRESHOLD,
  MEDIA_PART_SIZE_BYTES,
  attachmentUploadTooLarge,
  formatMegabytes,
} from './uploadLimits'

describe('统一的附件上传上限', () => {
  it('上限是 100MB', () => {
    expect(MAX_ATTACHMENT_UPLOAD_BYTES).toBe(100 * 1024 * 1024)
  })

  it('分片阈值和分片大小都小于网关的 8MB 请求体上限', () => {
    expect(MEDIA_CHUNK_THRESHOLD).toBeLessThan(GATEWAY_BODY_LIMIT_BYTES)
    expect(MEDIA_PART_SIZE_BYTES).toBeLessThan(GATEWAY_BODY_LIMIT_BYTES)
  })

  it('超过上限时给中文提示，没超过时返回 null', () => {
    expect(attachmentUploadTooLarge(MAX_ATTACHMENT_UPLOAD_BYTES)).toBeNull()
    expect(attachmentUploadTooLarge(MAX_ATTACHMENT_UPLOAD_BYTES - 1)).toBeNull()
    const reason = attachmentUploadTooLarge(MAX_ATTACHMENT_UPLOAD_BYTES + 1)
    expect(reason).toMatch(/100MB/)
    expect(reason).toMatch(/请压缩后再上传/)
  })

  it('体积显示：整数值不带小数点', () => {
    expect(formatMegabytes(100 * 1024 * 1024)).toBe('100MB')
    expect(formatMegabytes(13.2 * 1024 * 1024)).toBe('13.2MB')
  })
})
