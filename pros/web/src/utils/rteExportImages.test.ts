// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'
import { inlineExportImages, resolveImageDataUrl } from './rteExportImages'

const pixel =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

describe('导出图片地址解析', () => {
  it('data URL 原样返回', async () => {
    expect(await resolveImageDataUrl(pixel)).toBe(pixel)
  })

  it('素材库路径先查会话缓存，再走「元信息 → 签名预览地址」', async () => {
    const getMeta = vi.fn(async () => ({ previewUrl: '/media/asset-1?exp=1&sig=ab' }))
    const getBlob = vi.fn(async () => new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }))

    const dataUrl = await resolveImageDataUrl('/media/asset-1', { getMeta, getBlob })

    expect(dataUrl).toMatch(/^data:image\/png;base64,/)
    expect(getMeta).toHaveBeenCalledWith('/media/asset-1')
    expect(getBlob).toHaveBeenCalledWith('/media/asset-1?exp=1&sig=ab')
  })

  it('会话缓存里有 blob 地址时直接取字节', async () => {
    const blobCache = new Map([['/media/asset-2', 'blob:fake']])
    const getMeta = vi.fn(async () => ({ previewUrl: '' }))
    const fetchImpl = vi.fn(async () => {
      return {
        ok: true,
        blob: async () => new Blob([new Uint8Array([9])], { type: 'image/jpeg' }),
      } as unknown as Response
    })

    const dataUrl = await resolveImageDataUrl('/media/asset-2', { blobCache, getMeta, fetchImpl })

    expect(dataUrl).toMatch(/^data:image\/jpeg;base64,/)
    expect(getMeta).not.toHaveBeenCalled()
    expect(fetchImpl).toHaveBeenCalledWith('blob:fake', expect.anything())
  })

  it('取不到字节时返回 null，不抛错', async () => {
    const getMeta = vi.fn(async () => {
      throw new Error('无权限')
    })
    expect(await resolveImageDataUrl('/media/asset-3', { getMeta })).toBeNull()
  })
})

describe('导出前图片内联', () => {
  it('把素材库路径换成 data URL', async () => {
    const root = document.createElement('div')
    root.innerHTML = '<img src="/media/asset-1" alt="图">'
    const getMeta = vi.fn(async () => ({ previewUrl: '/media/asset-1?exp=1&sig=ab' }))
    const getBlob = vi.fn(async () => new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }))

    const result = await inlineExportImages(root, { getMeta, getBlob })

    expect(result.inlined).toBe(1)
    expect(root.querySelector('img')?.getAttribute('src')).toMatch(/^data:image\/png;base64,/)
  })

  it('素材正在加载时（src 是占位 data URI）用 data-media-src 取字节', async () => {
    const root = document.createElement('div')
    root.innerHTML = `<img src="${pixel}" data-media-src="/media/asset-4" alt="图">`
    const getMeta = vi.fn(async () => ({ previewUrl: '/media/asset-4?exp=1&sig=ab' }))
    const getBlob = vi.fn(async () => new Blob([new Uint8Array([1])], { type: 'image/png' }))

    const result = await inlineExportImages(root, { getMeta, getBlob })

    expect(result.inlined).toBe(1)
    expect(getMeta).toHaveBeenCalledWith('/media/asset-4')
  })

  it('已经是 data URL 的图片不重复处理', async () => {
    const root = document.createElement('div')
    root.innerHTML = `<img src="${pixel}" alt="图">`
    const getMeta = vi.fn(async () => ({ previewUrl: '' }))

    const result = await inlineExportImages(root, { getMeta })

    expect(result.inlined).toBe(0)
    expect(result.failed).toBe(0)
    expect(getMeta).not.toHaveBeenCalled()
  })
})
