/**
 * AI 写作接口契约：
 * - 状态：后端说没配模型时 enabled=false，前端据此回退本地规则；
 * - 改写：成功返回模型结果；
 * - 失败（未配置模型 / 网关错误）：错误原样抛出，由调用方回退本地规则。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { aiWriteRewrite, aiWriteStatus } from './aiWrite'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('AI 写作接口', () => {
  it('状态接口返回是否可用', async () => {
    let requestedUrl = ''
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      requestedUrl = String(input)
      return jsonResponse({ enabled: false, mode: 'local', modes: ['polish'] })
    })
    vi.stubGlobal('fetch', fetchMock)
    const status = await aiWriteStatus()
    expect(status.enabled).toBe(false)
    expect(status.mode).toBe('local')
    expect(requestedUrl).toContain('/ai/status')
  })

  it('改写接口带上正文、模式与上文', async () => {
    let payload: Record<string, unknown> = {}
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      payload = JSON.parse(String(init?.body || '{}'))
      return jsonResponse({ mode: 'ai', text: '改写后的正文' })
    })
    vi.stubGlobal('fetch', fetchMock)
    const result = await aiWriteRewrite('原文', 'polish', '上文')
    expect(result.text).toBe('改写后的正文')
    expect(payload.text).toBe('原文')
    expect(payload.mode).toBe('polish')
    expect(payload.context).toBe('上文')
  })

  it('后端未配置模型时抛错（调用方回退本地规则）', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ error: 'AI 服务未配置，已改用本地规则', mode: 'local' }, 503),
    )
    vi.stubGlobal('fetch', fetchMock)
    await expect(aiWriteRewrite('原文', 'polish')).rejects.toThrow()
  })
})
