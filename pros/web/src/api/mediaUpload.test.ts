import { describe, expect, it, vi } from 'vitest'
import { uploadMediaFile } from './mediaUpload'
import { MAX_ATTACHMENT_UPLOAD_BYTES, MEDIA_CHUNK_THRESHOLD } from '../utils/uploadLimits'

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function textResponse(status: number, text: string) {
  return new Response(text, { status, headers: { 'Content-Type': 'text/plain' } })
}

describe('uploadMediaFile', () => {
  it('已有哈希不再上传，并返回内部路径', async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      if (String(url).endsWith('/media/check')) {
        return jsonResponse(200, { exists: true, id: 'asset-1', insertedPath: '/media/asset-1' })
      }
      return jsonResponse(500, { message: 'should not upload' })
    })
    const file = new File(['abc'], 'a.txt', { type: 'text/plain' })
    const stored = await uploadMediaFile(file, {
      token: 't',
      fetch: fetchImpl as unknown as typeof fetch,
      hash: async () => 'hash-1',
    })
    expect(stored).toMatchObject({ id: 'asset-1', insertedPath: '/media/asset-1', created: false })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('小文件走整文件上传，拒绝磁盘路径', async () => {
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).endsWith('/media/check')) return jsonResponse(200, { exists: false })
      expect(init?.body).toBeInstanceOf(FormData)
      return jsonResponse(201, {
        id: 'asset-2',
        insertedPath: '/media/asset-2',
        previewUrl: '/media/asset-2?exp=1&sig=ab',
        sha256: 'hash-2',
        created: true,
      })
    })
    const stored = await uploadMediaFile(new File(['hello'], 'b.txt'), {
      token: 't',
      fetch: fetchImpl as unknown as typeof fetch,
      hash: async () => 'hash-2',
    })
    expect(stored.insertedPath).toBe('/media/asset-2')
    expect(stored.previewUrl).toContain('sig=')
  })

  it('超过阈值走分片，缺片后续传后再完成', async () => {
    const calls: string[] = []
    const fetchImpl = vi.fn(async (url: string) => {
      const path = String(url).replace(/^https?:\/\/[^/]+/, '').replace(/^\/api/, '')
      calls.push(path)
      if (path === '/media/check') return jsonResponse(200, { exists: false })
      if (path === '/media/upload/chunk/prepare') {
        return jsonResponse(201, { uploadId: 'up-1', partSize: 4 * 1024 * 1024, missing: [0, 1] })
      }
      if (path === '/media/upload/chunk/up-1') return jsonResponse(200, { missing: [1] })
      if (path.startsWith('/media/upload/chunk/up-1/part')) return jsonResponse(200, { missing: [] })
      if (path.endsWith('/finish')) {
        return jsonResponse(201, { id: 'asset-3', insertedPath: '/media/asset-3', sha256: 'h', created: true })
      }
      return jsonResponse(500, { message: path })
    })
    const bytes = new Uint8Array(MEDIA_CHUNK_THRESHOLD + 5)
    const stored = await uploadMediaFile(new File([bytes], 'big.bin'), {
      token: 't',
      fetch: fetchImpl as unknown as typeof fetch,
      hash: async () => 'h',
      mediaType: 'file',
    })
    expect(stored.insertedPath).toBe('/media/asset-3')
    expect(calls.some((p) => p.includes('/part?index=1'))).toBe(true)
    expect(calls.at(-1)).toContain('/finish')
  })

  it('超过 8MB 网关上限的文件走分片，不再整文件上传', async () => {
    const calls: string[] = []
    const fetchImpl = vi.fn(async (url: string) => {
      const path = String(url).replace(/^https?:\/\/[^/]+/, '').replace(/^\/api/, '')
      calls.push(path)
      if (path === '/media/check') return jsonResponse(200, { exists: false })
      if (path === '/media/upload/chunk/prepare') {
        return jsonResponse(201, { uploadId: 'up-2', partSize: 4 * 1024 * 1024, missing: [] })
      }
      if (path === '/media/upload/chunk/up-2') return jsonResponse(200, { missing: [] })
      if (path.startsWith('/media/upload/chunk/up-2/part')) return jsonResponse(200, { missing: [] })
      if (path.endsWith('/finish')) {
        return jsonResponse(201, { id: 'asset-4', insertedPath: '/media/asset-4', sha256: 'h', created: true })
      }
      return jsonResponse(500, { message: path })
    })
    // 13.2MB 的 docx：正好复现「被 8MB 网关拦下」的场景。
    const bytes = new Uint8Array(13 * 1024 * 1024 + 200 * 1024)
    const stored = await uploadMediaFile(new File([bytes], '第二次作业角色及场景.docx'), {
      token: 't',
      fetch: fetchImpl as unknown as typeof fetch,
      hash: async () => 'h',
      mediaType: 'file',
    })
    expect(stored.insertedPath).toBe('/media/asset-4')
    expect(calls).not.toContain('/media/upload')
    expect(calls.filter((p) => p.includes('/part?index=')).length).toBe(4)
  })

  it('超过 100MB 上限时中文提示，且不发任何请求', async () => {
    const fetchImpl = vi.fn()
    const huge = { name: '大文件.bin', size: MAX_ATTACHMENT_UPLOAD_BYTES + 1 } as unknown as File
    await expect(uploadMediaFile(huge, { token: 't', fetch: fetchImpl as unknown as typeof fetch })).rejects.toThrow(
      /100MB/,
    )
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('网关返回纯文本 413 时提示文件过大，不暴露 JSON 解析错误', async () => {
    const fetchImpl = vi.fn(async () => textResponse(413, '413 Request Entity Too Large'))
    await expect(
      uploadMediaFile(new File(['a'], 'a.txt'), {
        token: 't',
        fetch: fetchImpl as unknown as typeof fetch,
        hash: async () => 'h',
      }),
    ).rejects.toThrow(/文件过大/)
  })

  it('网关返回非 JSON 时给出可读原因', async () => {
    const fetchImpl = vi.fn(async () => textResponse(502, '<html><body>Bad Gateway</body></html>'))
    const error = await uploadMediaFile(new File(['a'], 'a.txt'), {
      token: 't',
      fetch: fetchImpl as unknown as typeof fetch,
      hash: async () => 'h',
    }).catch((err: Error) => err)
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toMatch(/上传失败/)
    expect((error as Error).message).not.toMatch(/Unexpected token/)
  })

  it('未登录不发请求', async () => {
    const fetchImpl = vi.fn()
    await expect(uploadMediaFile(new File(['a'], 'a.txt'), { token: null, fetch: fetchImpl as unknown as typeof fetch })).rejects.toThrow(/未登录/)
    expect(fetchImpl).not.toHaveBeenCalled()
  })
})
