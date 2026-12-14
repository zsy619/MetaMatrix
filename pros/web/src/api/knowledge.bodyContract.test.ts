// @vitest-environment happy-dom
/**
 * 三个知识库端点的请求体契约测试。
 *
 * 背景（真实事故）：这几个函数曾把 body 传成 `JSON.stringify(...)` 字符串，
 * 而 `apiRequest` 内部会再序列化一次，后端 BindJSON 收到「JSON 字符串」直接 400，
 * 前端 `.catch` 静默降级本地模板，问题被掩盖了很久。
 *
 * 这里的测试固定住「调用方传对象、序列化只发生一次」的约定：
 * - fetch 收到的 body 必须能 JSON.parse 出原始对象；
 * - 不能出现「解析后还是字符串」的双重序列化形态。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  exportKnowledgeSubtree,
  recordAttachmentDownload,
  restoreAttachmentVersion,
} from './knowledge'

function jsonResponse(status: number, body: unknown = { ok: true }): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

/** 断言 fetch 收到的 body 序列化恰好一次：解析后即为目标对象，不是字符串套字符串。 */
function expectSingleSerialization(call: [unknown, RequestInit?], expected: Record<string, unknown>) {
  const raw = String(call[1]?.body)
  expect(JSON.parse(raw)).toEqual(expected)
}

describe('knowledge 端点请求体契约（防双重序列化回归）', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(200)))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('exportKnowledgeSubtree：POST /knowledge/export/subtree，body 为 { rootId }', async () => {
    await exportKnowledgeSubtree('p1', 'node-9')
    const fetchMock = vi.mocked(fetch)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(String(url)).toContain('/projects/p1/knowledge/export/subtree')
    expect(init?.method).toBe('POST')
    expectSingleSerialization(fetchMock.mock.calls[0], { rootId: 'node-9' })
  })

  it('restoreAttachmentVersion：POST restore-attachment，body 为 { index }', async () => {
    await restoreAttachmentVersion('p1', 'node-9', 3)
    const fetchMock = vi.mocked(fetch)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(String(url)).toContain('/projects/p1/knowledge/nodes/node-9/restore-attachment')
    expect(init?.method).toBe('POST')
    expectSingleSerialization(fetchMock.mock.calls[0], { index: 3 })
  })

  it('recordAttachmentDownload：POST attachment-downloads，body 透传对象', async () => {
    await recordAttachmentDownload('p1', { nodeId: 'node-9', detail: '页面附件区下载' })
    const fetchMock = vi.mocked(fetch)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(String(url)).toContain('/projects/p1/knowledge/attachment-downloads')
    expect(init?.method).toBe('POST')
    expectSingleSerialization(fetchMock.mock.calls[0], {
      nodeId: 'node-9',
      detail: '页面附件区下载',
    })
  })

  it('recordAttachmentDownload：缺省 body 时仍发送 JSON 对象（空对象，而非字符串）', async () => {
    await recordAttachmentDownload('p1')
    const fetchMock = vi.mocked(fetch)
    expectSingleSerialization(fetchMock.mock.calls[0], {})
  })
})
