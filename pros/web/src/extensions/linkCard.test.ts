// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'

const { fetchMock } = vi.hoisted(() => ({ fetchMock: vi.fn() }))

vi.mock('../api/knowledge', () => ({
  fetchLinkPreview: fetchMock,
}))

import { readLinkCardPreview, safeLinkCardHref } from './linkCard'

describe('链接卡片预览', () => {
  it('安全地址过滤掉 javascript: 等协议', () => {
    expect(safeLinkCardHref('javascript:alert(1)')).toBeNull()
    expect(safeLinkCardHref('https://example.com/a')).toBe('https://example.com/a')
  })

  it('预览走服务端接口，返回标题与封面图', async () => {
    fetchMock.mockResolvedValueOnce({
      url: 'https://example.com/a',
      title: '示例标题',
      image: '/media/asset-1.png',
    })
    const preview = await readLinkCardPreview('https://example.com/a')
    expect(fetchMock).toHaveBeenCalledWith('https://example.com/a')
    expect(preview.title).toBe('示例标题')
    expect(preview.image).toBe('/media/asset-1.png')
  })

  it('抓不到标题时视为失败', async () => {
    fetchMock.mockResolvedValueOnce({ url: 'https://example.com/a', title: '', image: '' })
    const preview = await readLinkCardPreview('https://example.com/a')
    expect(preview.title).toBe('')
    expect(preview.image).toBe('')
  })
})
