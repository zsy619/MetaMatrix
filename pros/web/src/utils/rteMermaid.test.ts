import { describe, expect, it } from 'vitest'
import { isMermaidFenceLang, pickMermaidFences } from './rteMermaid'

describe('流程图围栏识别', () => {
  it('mermaid / flowchart / flow 都算流程图', () => {
    expect(isMermaidFenceLang('mermaid')).toBe(true)
    expect(isMermaidFenceLang('Mermaid')).toBe(true)
    expect(isMermaidFenceLang('flowchart')).toBe(true)
    expect(isMermaidFenceLang(' flow ')).toBe(true)
    expect(isMermaidFenceLang('ts')).toBe(false)
    expect(isMermaidFenceLang('')).toBe(false)
  })

  it('从 Markdown 源码里挑出流程图围栏', () => {
    const md = [
      '# 标题',
      '',
      '```ts',
      'const a = 1',
      '```',
      '',
      '```mermaid',
      'flowchart TD',
      '  A[开始] --> B[结束]',
      '```',
      '',
      '```flowchart LR',
      '  C --> D',
      '```',
    ].join('\n')
    const fences = pickMermaidFences(md)
    expect(fences).toHaveLength(2)
    expect(fences[0]).toContain('flowchart TD')
    expect(fences[0]).toContain('A[开始] --> B[结束]')
    expect(fences[1]).toContain('C --> D')
  })

  it('没有流程图围栏时返回空数组', () => {
    expect(pickMermaidFences('# 普通文档\n\n正文')).toEqual([])
  })
})
