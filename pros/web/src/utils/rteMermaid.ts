/**
 * Mermaid 渲染内核（编辑器节点视图与 Markdown 预览共用）。
 *
 * 之前渲染逻辑写在 extensions/mermaidBlock.ts 的 NodeView 里，
 * Markdown 预览面板拿不到 NodeView，只能显示空占位块 ——
 * 「```mermaid / ```flowchart 围栏在预览里不显示流程图」。
 * 这里把加载与渲染抽成纯函数，两边共用同一套主题与安全级别，
 * 保证「编辑器里长什么样，预览里就长什么样」。
 */

export type MermaidModule = typeof import('mermaid')

import { isMermaidFenceLang } from './rteMarkdown'

let mermaidLoader: Promise<MermaidModule> | null = null

/** 加载并初始化 mermaid（单例）。 */
export function loadMermaid(): Promise<MermaidModule> {
  if (!mermaidLoader) {
    mermaidLoader = import('mermaid').then(async (m) => {
      const mermaid = m.default
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        theme: 'neutral',
      })
      return m
    })
  }
  return mermaidLoader
}

/** 渲染失败时给用户看的一句话。 */
export function mermaidErrorText(err: unknown): string {
  const raw = String((err as Error)?.message || err || '').trim()
  if (!raw) return '流程图语法有误，无法渲染'
  // mermaid 的报错往往带一整段 ASCII 图，截断后更容易读
  const firstLine = raw.split('\n').find((line) => line.trim()) || raw
  return firstLine.length > 200 ? `${firstLine.slice(0, 200)}…` : firstLine
}

/** 渲染 id：mermaid 要求同页唯一。 */
function mermaidRenderId(prefix = 'rte-mmd'): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}`
}

/**
 * 把 mermaid 源码渲染成 SVG 字符串。
 * 失败时抛错，由调用方决定降级文案。
 */
export async function renderMermaidSvg(code: string, idPrefix?: string): Promise<string> {
  const mod = await loadMermaid()
  const { svg } = await mod.default.render(mermaidRenderId(idPrefix), code)
  return svg
}

/**
 * 围栏语言是否按流程图处理（```mermaid / ```flowchart / ```flow）。
 * 复用 Markdown 解析器的那份判定，避免两处口径不一致。
 */
export { isMermaidFenceLang } from './rteMarkdown'

/**
 * 从 markdown 源码里挑出流程图围栏（供预览与写回共用同一套判定）。
 * 返回围栏顺序对应的源码数组。
 */
export function pickMermaidFences(source: string): string[] {
  const out: string[] = []
  const re = /^[ \t]*```([^\n`]*)\n([\s\S]*?)^[ \t]*```[ \t]*$/gm
  let match = re.exec(source)
  while (match) {
    // 围栏信息串可能是 "flowchart LR"，只看第一个词
    const lang = String(match[1] || '').trim().split(/\s+/)[0] || ''
    if (isMermaidFenceLang(lang)) out.push(match[2] || '')
    match = re.exec(source)
  }
  return out
}
