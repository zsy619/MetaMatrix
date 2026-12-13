// 条 002：节点深链（复制链接 / 复制节点 ID）。
//
// 背景：路由已经有深链形态 `/projects/:projectId/knowledge/docs/:documentId`，
// 但**没有任何入口能把它复制出来** —— 用户想把这个链接发给同事、
// 贴进 Webhook、写进 IM 卡片，只能自己在地址栏里翻。
//
// 这也是所有外部集成（Webhook、MCP Server、IM 卡片）的前置条件：
// 它们都需要一个稳定的、可直接打开的地址。
//
// ── 两种链接的取舍 ────────────────────────────────────────────────
//
//  1. **文档深链** `/projects/:pid/knowledge/docs/:docId`
//     - 优点：与 @ 文档 mention 的跳转地址完全一致（同一套路由），
//       点开就是那篇文档，行为可预期。
//     - 缺点：依赖 documentId。文档被删了链接就失效。
//
//  2. **节点深链** `/projects/:pid/knowledge?node=:nodeId`
//     - 优点：依赖节点 id。节点在目录树里能定位（含折叠展开）。
//     - 缺点：需要 KnowledgeView 支持 `?node=` 参数。
//
// 这里两种都提供，让调用方按场景选：
//   - 发给「要读这篇文档」的人 → 文档深链；
//   - 做「在树里定位这个节点」的集成 → 节点深链。
//
// 没有文档的节点（folder / attachment）只能给节点深链。

/** 深链类型。 */
export type DeepLinkKind = 'doc' | 'node'

/** 深链构造所需的节点最小形状。 */
export type DeepLinkNode = {
  id: string
  documentId?: string | null
  /** 节点类型：节点深链带上它，打开时才能路由到画布/表格等正确的渲染器。 */
  nodeType?: string | null
}

/**
 * 构造节点深链的 URL。
 *
 * @param origin    站点源（`window.location.origin`）；不传则返回相对路径
 * @param projectId 项目 id
 * @param node      节点
 * @param kind      想要的链接类型；不传则自动选（有文档用 doc，否则 node）
 */
export function buildNodeDeepLink(
  origin: string,
  projectId: string,
  node: DeepLinkNode,
  kind?: DeepLinkKind,
): string {
  const base = origin ? origin.replace(/\/+$/, '') : ''
  const useDoc = kind === 'doc' || (kind === undefined && !!node.documentId)
  if (useDoc && node.documentId) {
    return `${base}/projects/${projectId}/knowledge/docs/${node.documentId}`
  }
  // 与 utils/knowledgeRoute.ts 的 buildKnowledgeNodeOpenQuery 保持同一套参数：
  //   node=<节点 id>  定位节点
  //   nt=<节点类型>   让打开时能路由到正确的渲染器（画布 / 表格 / 导图…）
  const nt = String(node.nodeType ?? '').trim()
  const ntPart = nt ? `&nt=${encodeURIComponent(nt)}` : ''
  return `${base}/projects/${projectId}/knowledge?node=${encodeURIComponent(node.id)}${ntPart}`
}

/**
 * 判断能否给这个节点生成文档深链。
 *
 * 目录 / 附件节点没有 documentId，只能给节点深链。
 */
export function hasDocDeepLink(node: DeepLinkNode): boolean {
  return Boolean(node.documentId)
}

/**
 * 复制文本到剪贴板。
 *
 * 优先用 Clipboard API；不可用时（http 环境 / 老浏览器 / 无权限）
 * 退回 `execCommand('copy')` —— 否则在局域网 http 部署下用户点了没反应。
 */
export async function copyText(text: string): Promise<boolean> {
  if (!text) return false
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // 落到下面的兜底
  }
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(ta)
    return ok
  } catch {
    return false
  }
}