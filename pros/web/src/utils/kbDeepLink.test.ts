import { describe, expect, it } from 'vitest'
import { buildNodeDeepLink, hasDocDeepLink } from './kbDeepLink'

describe('节点深链（条 002）', () => {
  const origin = 'https://kb.example.com'
  const projectId = 'proj-1'

  it('有文档时默认给文档深链', () => {
    const link = buildNodeDeepLink(origin, projectId, { id: 'n1', documentId: 'd1' })
    expect(link).toBe('https://kb.example.com/projects/proj-1/knowledge/docs/d1')
  })

  it('没有文档时给节点深链', () => {
    const link = buildNodeDeepLink(origin, projectId, { id: 'n1' })
    expect(link).toBe('https://kb.example.com/projects/proj-1/knowledge?node=n1')
  })

  it('显式指定 node 类型时即使有文档也给节点深链', () => {
    const link = buildNodeDeepLink(origin, projectId, { id: 'n1', documentId: 'd1' }, 'node')
    expect(link).toBe('https://kb.example.com/projects/proj-1/knowledge?node=n1')
  })

  it('显式指定 doc 类型但没文档时退回节点深链', () => {
    const link = buildNodeDeepLink(origin, projectId, { id: 'n1' }, 'doc')
    expect(link).toBe('https://kb.example.com/projects/proj-1/knowledge?node=n1')
  })

  it('origin 末尾有斜杠时不产生双斜杠', () => {
    const link = buildNodeDeepLink('https://kb.example.com/', projectId, { id: 'n1', documentId: 'd1' })
    expect(link).toBe('https://kb.example.com/projects/proj-1/knowledge/docs/d1')
  })

  it('origin 为空时返回相对路径', () => {
    const link = buildNodeDeepLink('', projectId, { id: 'n1', documentId: 'd1' })
    expect(link).toBe('/projects/proj-1/knowledge/docs/d1')
  })

  it('节点 id 里的特殊字符会被编码', () => {
    const link = buildNodeDeepLink(origin, projectId, { id: 'a b&c' })
    expect(link).toContain('node=a%20b%26c')
  })

  it('节点深链带上类型参数 nt，便于路由到正确渲染器', () => {
    const link = buildNodeDeepLink(origin, projectId, { id: 'n1', nodeType: 'mindmap' })
    expect(link).toBe('https://kb.example.com/projects/proj-1/knowledge?node=n1&nt=mindmap')
  })

  it('没有类型时只带 node 参数', () => {
    const link = buildNodeDeepLink(origin, projectId, { id: 'n1' })
    expect(link).not.toContain('nt=')
  })

  it('hasDocDeepLink 判断是否有文档深链', () => {
    expect(hasDocDeepLink({ id: 'n1', documentId: 'd1' })).toBe(true)
    expect(hasDocDeepLink({ id: 'n1' })).toBe(false)
    expect(hasDocDeepLink({ id: 'n1', documentId: null })).toBe(false)
    expect(hasDocDeepLink({ id: 'n1', documentId: '' })).toBe(false)
  })
})