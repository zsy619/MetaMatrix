// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import KbWorkbench from './KbWorkbench.vue'

const push = vi.fn(() => Promise.resolve())
vi.mock('vue-router', () => ({ useRouter: () => ({ push }) }))

const searchKnowledgeSpace = vi.fn()
const searchAttachments = vi.fn()
const createKnowledgeNode = vi.fn()
vi.mock('../../api/knowledge', () => ({
  searchKnowledgeSpace: (...a: unknown[]) => searchKnowledgeSpace(...a),
  searchAttachments: (...a: unknown[]) => searchAttachments(...a),
  createKnowledgeNode: (...a: unknown[]) => createKnowledgeNode(...a),
}))
const importKnowledgeFiles = vi.fn()
vi.mock('../../api/knowledge_v5', () => ({
  importKnowledgeFiles: (...a: unknown[]) => importKnowledgeFiles(...a),
  preflightKnowledgeImportFiles: vi.fn().mockResolvedValue(undefined),
}))
const listOpenComments = vi.fn()
vi.mock('../../api/knowledgeWorkspace', () => ({
  listOpenComments: (...a: unknown[]) => listOpenComments(...a),
}))
vi.mock('../../api/knowledgeExpand', () => ({
  listReadLater: vi.fn(async () => []),
  listAssignedComments: vi.fn(async () => []),
  listUnread: vi.fn(async () => []),
  listSearchHistory: vi.fn(async () => []),
  forgetSearch: vi.fn(async () => ({})),
  listCommented: vi.fn(async () => []),
  rememberSearch: vi.fn(async () => ({})),
  listCatalogViews: vi.fn(async () => []),
  saveCatalogView: vi.fn(async () => ({})),
  suggestSearch: vi.fn(async () => ({ suggestion: '' })),
}))

const docs = [
  { id: 'd1', title: '较旧', updatedAt: '2026-01-01' },
  { id: 'd2', title: '较新', updatedAt: '2026-02-01' },
] as never[]

function mountIt(extra: Record<string, unknown> = {}) {
  return mount(KbWorkbench, { props: { projectId: 'p1', docs, ...extra } })
}

beforeEach(() => {
  localStorage.clear()
  vi.clearAllMocks()
  listOpenComments.mockResolvedValue([])
  searchKnowledgeSpace.mockResolvedValue([])
  searchAttachments.mockResolvedValue([])
  createKnowledgeNode.mockImplementation(async (_p: string, input: { title: string }) => ({ id: `n-${input.title}` }))
  importKnowledgeFiles.mockResolvedValue([{ filename: 'x', nodeId: 'x', title: 'x', error: '' }])
})

describe('KbWorkbench', () => {
  it('转到面板按标题打开文档', async () => {
    const w = mountIt()
    await flushPromises()
    await w.findAll('button').find((b) => b.text() === '转到')!.trigger('click')
    const jump = w.find('.kbw-palette').findAll('button').find((b) => b.text() === '较新')!
    await jump.trigger('click')
    expect(push).toHaveBeenCalledWith({ name: 'knowledge-doc', params: { projectId: 'p1', documentId: 'd2' } })
  })

  it('最近更新按时间倒序', async () => {
    const w = mountIt()
    await flushPromises()
    const titles = w.findAll('.kbw-grid .kbw-list button').map((b) => b.text())
    expect(titles.slice(0, 2)).toEqual(['较新', '较旧'])
  })

  it('未解决评论来自服务端，点击跳转到对应文档', async () => {
    listOpenComments.mockResolvedValue([
      { id: 'c1', docId: 'd9', docTitle: '设计稿', author: '李雷', content: '这里要改', quote: '', replies: 0, authorId: 'u', createdAt: '' },
    ])
    const w = mountIt()
    await flushPromises()
    const btn = w.findAll('.kbw-grid .kbw-list button').find((b) => b.text().includes('设计稿'))!
    expect(btn.text()).toContain('李雷：这里要改')
    await btn.trigger('click')
    expect(push).toHaveBeenCalledWith({ name: 'knowledge-doc', params: { projectId: 'p1', documentId: 'd9' } })
  })

  it('搜索原样把语法交给服务端，命中高亮，并记入历史', async () => {
    searchKnowledgeSpace.mockResolvedValue([
      { nodeId: 'n1', documentId: 'd1', title: '周报模板', summary: '', snippet: '本周进展与下周计划', author: '', authorId: '', tags: '', updatedAt: '', words: 1, nodeType: 'doc' },
    ])
    const w = mountIt()
    await w.find('input[type="search"]').setValue('title:周报 计划')
    await w.find('form').trigger('submit')
    await flushPromises()
    expect(searchKnowledgeSpace).toHaveBeenCalledWith('p1', {
      q: 'title:周报 计划',
      limit: 30,
      includeArchived: false,
    })
    expect(searchAttachments).toHaveBeenCalledWith('p1', 'title:周报 计划', 30)
    const marks = w.findAll('mark').map((m) => m.text())
    expect(marks).toEqual(['周报', '计划'])
    expect(JSON.parse(localStorage.getItem('mm.kb.search-history.v1')!)).toEqual(['title:周报 计划'])
  })

  it('搜索失败时显示错误而不是崩溃', async () => {
    searchKnowledgeSpace.mockRejectedValue(new Error('检索超时'))
    const w = mountIt()
    await w.find('input[type="search"]').setValue('x')
    await w.find('form').trigger('submit')
    await flushPromises()
    expect(w.find('.kbw-err').text()).toBe('检索超时')
  })

  it('导入文件夹：先建目录再逐个导入，同路径目录只建一次，失败项被列出', async () => {
    importKnowledgeFiles
      .mockResolvedValueOnce([{ filename: 'a', nodeId: 'a', title: 'a', error: '' }])
      .mockResolvedValueOnce([{ filename: 'b', nodeId: '', title: 'b', error: '格式不支持' }])
    const w = mountIt()
    const mk = (path: string, text: string) => {
      const f = new File([text], path.split('/').pop()!, { type: 'text/markdown' })
      Object.defineProperty(f, 'webkitRelativePath', { value: path })
      return f
    }
    const input = w.find('input[type="file"]')
    Object.defineProperty(input.element, 'files', {
      value: [mk('库/产品/a.md', '# A'), mk('库/产品/b.md', '# B'), mk('库/图.png', '')],
      configurable: true,
    })
    await input.trigger('change')
    await flushPromises()
    expect(createKnowledgeNode.mock.calls.map((c) => (c[1] as { title: string }).title)).toEqual(['库', '产品'])
    expect(importKnowledgeFiles).toHaveBeenCalledTimes(2)
    expect(importKnowledgeFiles.mock.calls[0]![2]).toBe('n-产品')
    expect(w.find('[role="status"]').text()).toContain('已导入 1 / 2')
    expect(w.text()).toContain('库/产品/b.md：格式不支持')
    expect(w.text()).toContain('已跳过 1 个')
  })

  it('导入文件夹时带上当前知识库，不再落到默认知识库', async () => {
    const w = mountIt({ spaceId: 'sp-9' })
    const f = new File(['# A'], 'a.md', { type: 'text/markdown' })
    Object.defineProperty(f, 'webkitRelativePath', { value: '库/a.md' })
    const input = w.find('input[type="file"]')
    Object.defineProperty(input.element, 'files', { value: [f], configurable: true })
    await input.trigger('change')
    await flushPromises()
    expect((createKnowledgeNode.mock.calls[0]![1] as { spaceId?: string }).spaceId).toBe('sp-9')
    expect(importKnowledgeFiles.mock.calls[0]![3]).toBe('sp-9')
  })
})
