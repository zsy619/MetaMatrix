/**
 * 思维导图数据模型（KityMinder 式）。
 *
 * 存成节点图结构：nodes=导图节点，edges=父子关系，直接复用 nodeGraph 的类型与自动布局。
 * 老数据（{ title, children }）读取时迁移。
 */
import JSZip from 'jszip'
import type { GraphEdge, GraphNode } from '../../types/nodeGraph'
import { computeLayout, type LayoutMode } from '../../components/canvas/nodeGraph/layout'

export const MINDMAP_NODE_WIDTH = 170
export const MINDMAP_NODE_HEIGHT = 44

/** 节点优先级：0 无 / 1 低 / 2 中 / 3 高。 */
export type MindmapPriority = 0 | 1 | 2 | 3

/** 优先级标记符号，与百度脑图一致（低 ※ / 中 ！ / 高 ★）。 */
export const PRIORITY_MARKS: Record<MindmapPriority, string> = {
  0: '',
  1: '※',
  2: '！',
  3: '★',
}

export const PRIORITY_LABELS: Record<MindmapPriority, string> = {
  0: '无优先级',
  1: '低优先级',
  2: '中优先级',
  3: '高优先级',
}

export type MindmapNode = GraphNode & {
  priority?: MindmapPriority
  /** 节点备注，画布与演示模式里展示。 */
  note?: string
  /** 节点链接。只接受 http、https 和 mailto。 */
  link?: string
}

export type MindmapDoc = {
  title: string
  nodes: MindmapNode[]
  edges: GraphEdge[]
}

export type MindmapTreeNode = {
  node: MindmapNode
  depth: number
  children: MindmapTreeNode[]
}

export function uid(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-3)}`
}

export function createNode(title: string): MindmapNode {
  return {
    id: uid('mn'),
    type: 'richtext',
    x: 0,
    y: 0,
    width: MINDMAP_NODE_WIDTH,
    height: MINDMAP_NODE_HEIGHT,
    title,
  }
}

export function createEdge(source: string, target: string): GraphEdge {
  return { id: uid('e'), source, target, label: '' }
}

export function emptyMindmap(title = '中心主题'): MindmapDoc {
  const root = createNode(title)
  return { title, nodes: [root], edges: [] }
}

/** 兼容旧版 { title, children: [{ title, children }] } 结构。 */
export function migrateMindmap(raw: unknown): MindmapDoc {
  const data = raw as Partial<MindmapDoc> & {
    children?: Array<{ title?: string; children?: unknown[] }>
  }
  if (data && Array.isArray(data.nodes) && Array.isArray(data.edges)) {
    const nodes = data.nodes.map((n) => ({ ...createNode(n.title ?? ''), ...n }))
    const ids = new Set(nodes.map((node) => node.id))
    // 旧数据可能有删除残留的孤儿边；读取时丢掉，避免环和幽灵子节点。
    const edges = data.edges.filter((edge) => ids.has(edge.source) && ids.has(edge.target))
    return { title: data.title ?? nodes[0]?.title ?? '中心主题', nodes, edges }
  }
  const legacyTitle = typeof data?.title === 'string' ? data.title : '中心主题'
  const doc: MindmapDoc = { title: legacyTitle, nodes: [], edges: [] }
  const root = createNode(legacyTitle)
  doc.nodes.push(root)
  const walk = (list: Array<{ title?: string; children?: unknown[] }>, parentId: string) => {
    for (const item of list) {
      const node = createNode(item.title ?? '新分支')
      doc.nodes.push(node)
      doc.edges.push(createEdge(parentId, node.id))
      if (Array.isArray(item.children)) {
        walk(item.children as Array<{ title?: string; children?: unknown[] }>, node.id)
      }
    }
  }
  if (Array.isArray(data?.children)) walk(data.children, root.id)
  return doc
}

/* ------------------------------------------------------------------
   多选（飞书式）：Shift 选区间、Cmd/Ctrl 点选切换、批量操作
   ------------------------------------------------------------------ */

/**
 * 按大纲顺序取 anchor → target 的连续节点区间。
 *
 * 与飞书一致：按住 Shift 点另一个节点，选中的是两者之间的整段（按大纲先序），
 * 而不是只在这两个节点之间「掐头去尾」。
 */
export function selectNodeRange(doc: MindmapDoc, anchorId: string, targetId: string): string[] {
  const parents = parentMap(doc)
  const anchorParent = parents.get(anchorId)
  const targetParent = parents.get(targetId)
  // 同一个父节点下：按兄弟顺序取区间（和文件树、飞书一致，不把别人的子树卷进来）。
  if (anchorParent && anchorParent === targetParent) {
    const siblings = childrenMap(doc).get(anchorParent) ?? []
    const from = siblings.indexOf(anchorId)
    const to = siblings.indexOf(targetId)
    if (from >= 0 && to >= 0) {
      const [start, end] = from <= to ? [from, to] : [to, from]
      return siblings.slice(start, end + 1)
    }
  }
  const order = outlineRows(doc).map((row) => row.node.id)
  const from = order.indexOf(anchorId)
  const to = order.indexOf(targetId)
  if (from < 0 || to < 0) return targetId && order.includes(targetId) ? [targetId] : []
  const [start, end] = from <= to ? [from, to] : [to, from]
  return order.slice(start, end + 1)
}

/** Cmd/Ctrl 点选：在集合里加一个 / 去一个，返回新的集合。 */
export function toggleSelectedId(selected: readonly string[], id: string): string[] {
  if (!id) return [...selected]
  return selected.includes(id) ? selected.filter((item) => item !== id) : [...selected, id]
}

/**
 * 批量删除：只删「集合里最上层的那些节点」（祖先也在集合里的节点会被祖先一起带走）。
 * 返回实际被删除的节点 id 列表。
 */
export function batchRemoveNodes(doc: MindmapDoc, ids: readonly string[]): string[] {
  const set = new Set(ids.filter((id) => doc.nodes.some((n) => n.id === id)))
  const roots = Array.from(set).filter((id) => {
    const parent = parentMap(doc).get(id)
    return !parent || !set.has(parent)
  })
  const removed: string[] = []
  for (const id of roots) {
    removed.push(...subtreeIds(doc, id))
    removeNode(doc, id)
  }
  return removed
}

/** 批量设置优先级（0 无 / 1 低 / 2 中 / 3 高）。返回真正改动的节点数。 */
export function batchSetPriority(
  doc: MindmapDoc,
  ids: readonly string[],
  level: MindmapPriority,
): number {
  let changed = 0
  for (const id of ids) {
    if (!doc.nodes.some((n) => n.id === id)) continue
    setPriority(doc, id, level)
    changed += 1
  }
  return changed
}

/** 批量升级 / 降级（作为上一个兄弟的子节点 / 变成上一个兄弟）。返回成功数。 */
export function batchShiftLevel(
  doc: MindmapDoc,
  ids: readonly string[],
  dir: 'indent' | 'outdent',
): number {
  let changed = 0
  // 从后往前处理，避免前面的操作影响后面的下标。
  for (const id of [...ids].reverse()) {
    if (!doc.nodes.some((n) => n.id === id)) continue
    const ok = dir === 'indent' ? indentNode(doc, id) : outdentNode(doc, id)
    if (ok) changed += 1
  }
  return changed
}

/** 批量复制：把若干棵子树合成一份剪贴板载荷。 */
export function copySubtrees(doc: MindmapDoc, ids: readonly string[]): MindmapClipboard | null {
  const nodes: MindmapNode[] = []
  const edges: GraphEdge[] = []
  for (const id of ids) {
    const clip = copySubtree(doc, id)
    if (!clip) continue
    nodes.push(...clip.nodes)
    edges.push(...clip.edges)
  }
  if (!nodes.length) return null
  return { nodes, edges }
}

/** 批量粘贴：把多棵子树依次粘到目标节点下，返回新建的根节点 id 列表。 */
export function pasteSubtrees(
  doc: MindmapDoc,
  clipboard: MindmapClipboard | null,
  parentId: string,
): string[] {
  if (!clipboard || !clipboard.nodes.length) return []
  const ids: string[] = []
  // 载荷里每棵子树是「根 + 内部节点」的连续片段，这里按根切开逐棵粘贴。
  const roots = new Set<string>()
  const hasParent = new Set(clipboard.edges.map((edge) => edge.target))
  for (const node of clipboard.nodes) {
    if (!hasParent.has(node.id)) roots.add(node.id)
  }
  for (const root of roots) {
    const sub = collectSubtreeNodes(clipboard, root)
    if (!sub) continue
    const pasted = pasteSubtree(doc, sub, parentId)
    if (pasted) ids.push(pasted)
  }
  return ids
}

/** 从剪贴板载荷里取一棵子树的节点与内部连线。 */
function collectSubtreeNodes(
  clipboard: MindmapClipboard,
  rootId: string,
): MindmapClipboard | null {
  const ids = new Set<string>([rootId])
  let grew = true
  while (grew) {
    grew = false
    for (const edge of clipboard.edges) {
      if (ids.has(edge.target) && !ids.has(edge.source)) {
        ids.add(edge.source)
        grew = true
      }
    }
  }
  const nodes = clipboard.nodes.filter((node) => ids.has(node.id)).map((node) => ({ ...node }))
  const edges = clipboard.edges
    .filter((edge) => ids.has(edge.source) && ids.has(edge.target))
    .map((edge) => ({ ...edge }))
  if (!nodes.length) return null
  // 粘贴时根必须是第一个（pasteSubtree 取 nodes[0] 作为新根）。
  const ordered = [nodes.find((node) => node.id === rootId)!, ...nodes.filter((node) => node.id !== rootId)]
  return { nodes: ordered, edges }
}

/** 父节点 id → 子节点 id（按连线顺序，即兄弟顺序）。 */
export function childrenMap(doc: MindmapDoc): Map<string, string[]> {
  const map = new Map<string, string[]>()
  for (const edge of doc.edges) {
    const list = map.get(edge.source) ?? []
    list.push(edge.target)
    map.set(edge.source, list)
  }
  return map
}

/** 子节点 id → 父节点 id。 */
export function parentMap(doc: MindmapDoc): Map<string, string> {
  const map = new Map<string, string>()
  for (const edge of doc.edges) map.set(edge.target, edge.source)
  return map
}

export function buildTree(doc: MindmapDoc): MindmapTreeNode[] {
  const kids = childrenMap(doc)
  const parents = parentMap(doc)
  const byId = new Map(doc.nodes.map((n) => [n.id, n]))
  const walk = (id: string, depth: number): MindmapTreeNode | null => {
    const node = byId.get(id)
    if (!node) return null
    const children = (kids.get(id) ?? [])
      .map((childId) => walk(childId, depth + 1))
      .filter((x): x is MindmapTreeNode => !!x)
    return { node, depth, children }
  }
  const roots = doc.nodes.filter((n) => !parents.has(n.id)).map((n) => walk(n.id, 0))
  return roots.filter((x): x is MindmapTreeNode => !!x)
}

/** 展平成大纲行（受折叠影响）。 */
export function outlineRows(doc: MindmapDoc): MindmapTreeNode[] {
  const out: MindmapTreeNode[] = []
  const walk = (item: MindmapTreeNode) => {
    out.push(item)
    if (item.node.collapsed) return
    item.children.forEach(walk)
  }
  buildTree(doc).forEach(walk)
  return out
}

export function addChild(doc: MindmapDoc, parentId: string, title = '新分支'): string | null {
  const parent = doc.nodes.find((n) => n.id === parentId)
  if (!parent) return null
  const node = createNode(title)
  doc.nodes.push(node)
  doc.edges.push(createEdge(parentId, node.id))
  return node.id
}

export function addSibling(doc: MindmapDoc, nodeId: string, title = '新分支'): string | null {
  const parent = parentMap(doc).get(nodeId)
  if (!parent) {
    // 根节点没有兄弟：当作根的子节点。
    return addChild(doc, nodeId, title)
  }
  return addChild(doc, parent, title)
}

export function removeNode(doc: MindmapDoc, id: string): void {
  const drop = new Set(subtreeIds(doc, id))
  doc.nodes = doc.nodes.filter((node) => !drop.has(node.id))
  doc.edges = doc.edges.filter((edge) => !drop.has(edge.source) && !drop.has(edge.target))
}

/** 降级：变成前一个兄弟的孩子。 */
export function indentNode(doc: MindmapDoc, id: string): boolean {
  const parents = parentMap(doc)
  const parentId = parents.get(id)
  if (!parentId) return false
  const siblings = doc.edges.filter((e) => e.source === parentId).map((e) => e.target)
  const index = siblings.indexOf(id)
  if (index <= 0) return false
  const prev = siblings[index - 1]
  doc.edges = doc.edges.filter((e) => e.target !== id)
  doc.edges.push(createEdge(prev, id))
  return true
}

/** 升级：变成父节点的兄弟。 */
export function outdentNode(doc: MindmapDoc, id: string): boolean {
  const parents = parentMap(doc)
  const parentId = parents.get(id)
  if (!parentId) return false
  const grandId = parents.get(parentId)
  if (!grandId) return false
  const uncles = doc.edges.filter((e) => e.source === grandId).map((e) => e.target)
  const index = uncles.indexOf(parentId)
  if (index < 0) return false
  doc.edges = doc.edges.filter((e) => e.target !== id)
  doc.edges.push(createEdge(grandId, id))
  return true
}

/** 同级内上移 / 下移。 */
export function moveSibling(doc: MindmapDoc, id: string, dir: -1 | 1): boolean {
  const parents = parentMap(doc)
  const parentId = parents.get(id)
  if (!parentId) return false
  const siblings = doc.edges.filter((e) => e.source === parentId)
  const index = siblings.findIndex((e) => e.target === id)
  const target = index + dir
  if (index < 0 || target < 0 || target >= siblings.length) return false
  const [edge] = siblings.splice(index, 1)
  siblings.splice(target, 0, edge)
  const rest = doc.edges.filter((e) => e.source !== parentId)
  doc.edges = [...rest, ...siblings]
  return true
}

export function renameNode(doc: MindmapDoc, id: string, title: string): void {
  const node = doc.nodes.find((n) => n.id === id)
  if (node) node.title = title
}

/** 用 nodeGraph 的自动布局重排坐标。 */
export function applyLayout(doc: MindmapDoc, mode: LayoutMode): MindmapDoc {
  const positions = computeLayout(doc.nodes, doc.edges, mode)
  for (const node of doc.nodes) {
    const pos = positions[node.id]
    if (pos) {
      node.x = pos.x
      node.y = pos.y
    }
  }
  return doc
}

/** 折叠：节点下的子树在图上与大纲里都隐藏。 */
export function setCollapsed(doc: MindmapDoc, id: string, collapsed: boolean): void {
  const node = doc.nodes.find((n) => n.id === id)
  if (node) node.collapsed = collapsed
}

// ---------------- 优先级 / 备注 / 编号 / 演示 ----------------

/** 设置节点优先级（0–3，超范围按 0 处理）。 */
export function setPriority(doc: MindmapDoc, id: string, level: number): MindmapPriority {
  const node = doc.nodes.find((n) => n.id === id)
  if (!node) return 0
  const value = (level < 0 ? 0 : level > 3 ? 3 : Math.round(level)) as MindmapPriority
  // 0 表示没有优先级，不落字段，避免旧数据里堆积空标记。
  if (value === 0) delete node.priority
  else node.priority = value
  return value
}

/** 循环切换优先级：无 → 低 → 中 → 高 → 无。 */
export function cyclePriority(doc: MindmapDoc, id: string): MindmapPriority {
  const node = doc.nodes.find((n) => n.id === id)
  if (!node) return 0
  return setPriority(doc, id, ((node.priority ?? 0) + 1) % 4)
}

/** 只保留能安全打开的链接。空串表示清除。 */
export function normalizeMindmapLink(raw: string): string {
  const text = String(raw || '').trim()
  if (!text) return ''
  if (/^(https?:|mailto:)/i.test(text)) return text
  if (/^[\w.-]+\.[a-z]{2,}([/:?#].*)?$/i.test(text)) return `https://${text}`
  return ''
}

/** 写节点链接（空串或不受支持的协议表示清除）。返回是否写入了可用链接。 */
export function setLink(doc: MindmapDoc, id: string, link: string): boolean {
  const node = doc.nodes.find((n) => n.id === id)
  if (!node) return false
  const clean = normalizeMindmapLink(link)
  if (!String(link || '').trim()) {
    delete node.link
    return true
  }
  if (!clean) return false
  node.link = clean
  return true
}

/** 写节点备注（空串表示清除）。 */
export function setNote(doc: MindmapDoc, id: string, note: string): void {
  const node = doc.nodes.find((n) => n.id === id)
  if (!node) return
  const clean = note.trim()
  if (clean) node.note = clean
  else delete node.note
}

/**
 * 兄弟序号编号（1 / 1.2 / 1.2.3）。
 * 根节点不编号，只有子节点按所在层级递增。
 */
export function nodeNumbers(doc: MindmapDoc): Map<string, string> {
  const kids = childrenMap(doc)
  const out = new Map<string, string>()
  const roots = doc.nodes.filter((n) => !parentMap(doc).has(n.id))
  const walk = (id: string, prefix: string) => {
    const children = kids.get(id) ?? []
    children.forEach((childId, index) => {
      const number = prefix ? `${prefix}.${index + 1}` : `${index + 1}`
      out.set(childId, number)
      walk(childId, number)
    })
  }
  roots.forEach((root) => walk(root.id, ''))
  return out
}

/** 演示模式的节点顺序：先序遍历（父节点在子节点前）。 */
export function presentationOrder(doc: MindmapDoc): string[] {
  const out: string[] = []
  const walk = (id: string) => {
    out.push(id)
    for (const child of childrenMap(doc).get(id) ?? []) walk(child)
  }
  const parents = parentMap(doc)
  doc.nodes.filter((n) => !parents.has(n.id)).forEach((root) => walk(root.id))
  return out
}

/** 演示模式的相邻节点：dir 取 next / prev / parent / firstChild。 */
export function presentationStep(
  doc: MindmapDoc,
  currentId: string,
  dir: 'next' | 'prev' | 'parent' | 'firstChild',
): string | null {
  const kids = childrenMap(doc)
  const parents = parentMap(doc)
  if (dir === 'parent') return parents.get(currentId) ?? null
  if (dir === 'firstChild') return kids.get(currentId)?.[0] ?? null
  const order = presentationOrder(doc)
  const index = order.indexOf(currentId)
  if (index < 0) return null
  const target = dir === 'next' ? index + 1 : index - 1
  return order[target] ?? null
}

export function isAncestor(doc: MindmapDoc, ancestorId: string, nodeId: string): boolean {
  const parents = parentMap(doc)
  let current = parents.get(nodeId)
  while (current) {
    if (current === ancestorId) return true
    current = parents.get(current)
  }
  return false
}

/** 折叠节点的子树 id（含自身）。 */
export function subtreeIds(doc: MindmapDoc, id: string): string[] {
  const kids = childrenMap(doc)
  const out: string[] = []
  const walk = (nodeId: string) => {
    out.push(nodeId)
    for (const child of kids.get(nodeId) ?? []) walk(child)
  }
  walk(id)
  return out
}

// ---------------- 键盘导航 / 剪贴板 ----------------

/** 方向键导航的方向。 */
export type MindmapNavDir = 'parent' | 'firstChild' | 'prevSibling' | 'nextSibling'

/**
 * 方向键在节点之间跳转。
 *
 * - `parent`：← 回到父节点；
 * - `firstChild`：→ 进入第一个子节点（没有子节点则原地不动）；
 * - `prevSibling` / `nextSibling`：↑ / ↓ 在同级之间走。
 *
 * 找不到目标返回 null（调用方保持原选中）。
 */
export function navigateNode(
  doc: MindmapDoc,
  currentId: string,
  dir: MindmapNavDir,
): string | null {
  if (!doc.nodes.some((n) => n.id === currentId)) return null
  const kids = childrenMap(doc)
  const parents = parentMap(doc)
  if (dir === 'parent') {
    const parent = parents.get(currentId)
    return parent ?? null
  }
  if (dir === 'firstChild') {
    const child = kids.get(currentId)?.[0]
    return child ?? null
  }
  const parent = parents.get(currentId)
  if (!parent) return null
  const siblings = kids.get(parent) ?? []
  const index = siblings.indexOf(currentId)
  if (index < 0) return null
  if (dir === 'prevSibling') return index > 0 ? siblings[index - 1]! : null
  return index < siblings.length - 1 ? siblings[index + 1]! : null
}

/** 关键词搜索节点（标题 + 备注）。空关键词返回空数组。 */
export function searchMindmapNodes(doc: MindmapDoc, keyword: string): MindmapNode[] {
  const text = (keyword || '').trim().toLowerCase()
  if (!text) return []
  return doc.nodes.filter((node) => {
    const title = (node.title || '').toLowerCase()
    const note = (node.note || '').toLowerCase()
    return title.includes(text) || note.includes(text)
  })
}

/** 在标题和备注里替换关键字，大小写不敏感。onlyId 有值时只改这一个节点。返回改动的节点数。 */
export function replaceMindmapText(doc: MindmapDoc, keyword: string, replacement: string, onlyId?: string): number {
  const text = (keyword || '').trim()
  if (!text) return 0
  const pattern = new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')
  let changed = 0
  for (const node of doc.nodes) {
    if (onlyId && node.id !== onlyId) continue
    const title = node.title || ''
    const note = node.note || ''
    const nextTitle = title.replace(pattern, replacement)
    pattern.lastIndex = 0
    const nextNote = note.replace(pattern, replacement)
    pattern.lastIndex = 0
    if (nextTitle === title && nextNote === note) continue
    node.title = nextTitle
    if (nextNote) node.note = nextNote
    else if (note) delete node.note
    if (node.id === doc.nodes[0]?.id) doc.title = nextTitle
    changed += 1
  }
  return changed
}

/** 剪贴板内容：一棵子树的节点与内部连线。 */
export type MindmapClipboard = {
  nodes: MindmapNode[]
  edges: GraphEdge[]
}

/** 复制子树（不含自己与父节点之间的连线）。 */
export function copySubtree(doc: MindmapDoc, id: string): MindmapClipboard | null {
  if (!doc.nodes.some((n) => n.id === id)) return null
  const ids = new Set(subtreeIds(doc, id))
  return {
    nodes: doc.nodes.filter((node) => ids.has(node.id)).map((node) => ({ ...node })),
    edges: doc.edges
      .filter((edge) => ids.has(edge.source) && ids.has(edge.target))
      .map((edge) => ({ ...edge })),
  }
}

/**
 * 粘贴子树到指定父节点下。
 *
 * 粘贴出来的节点会拿到新的 id（避免和原文撞 id），
 * 顺序追加到父节点子列表末尾。
 */
export function pasteSubtree(
  doc: MindmapDoc,
  clipboard: MindmapClipboard | null,
  parentId: string,
): string | null {
  if (!clipboard || !clipboard.nodes.length) return null
  if (!doc.nodes.some((n) => n.id === parentId)) return null
  const idMap = new Map<string, string>()
  for (const node of clipboard.nodes) idMap.set(node.id, uid('mn'))
  const rootId = clipboard.nodes[0]?.id
  const newRootId = rootId ? idMap.get(rootId)! : null
  if (!newRootId) return null
  for (const node of clipboard.nodes) {
    const nextId = idMap.get(node.id)!
    doc.nodes.push({ ...node, id: nextId })
  }
  for (const edge of clipboard.edges) {
    const source = idMap.get(edge.source)
    const target = idMap.get(edge.target)
    if (!source || !target) continue
    doc.edges.push({ ...edge, id: uid('e'), source, target })
  }
  doc.edges.push(createEdge(parentId, newRootId))
  return newRootId
}

/** 把一棵子树写成 Markdown 大纲，供系统剪贴板带到别处。折叠的子节点也会写出。 */
export function subtreeToMarkdown(doc: MindmapDoc, id: string): string {
  const lines: string[] = []
  const walk = (nodeId: string, depth: number) => {
    const node = doc.nodes.find((item) => item.id === nodeId)
    if (!node) return
    const title = node.link ? `[${node.title}](${node.link})` : node.title
    lines.push(`${'  '.repeat(depth)}- ${title}${markdownMeta(node)}`)
    const kids = childrenMap(doc).get(nodeId) ?? []
    kids.forEach((childId) => walk(childId, depth + 1))
  }
  if (!doc.nodes.some((node) => node.id === id)) return ''
  walk(id, 0)
  return lines.join('\n')
}

/**
 * 把 Markdown 大纲粘贴为指定节点的子节点。
 * 返回新挂上的顶层节点 id；文字里没有可用条目时返回空数组。
 */
export function pasteMarkdownAsChildren(doc: MindmapDoc, parentId: string, text: string): string[] {
  if (!doc.nodes.some((node) => node.id === parentId)) return []
  const trimmed = text.replace(/\r\n/g, '\n').trim()
  if (!trimmed) return []
  const imported = fromMarkdown(trimmed, '__paste_root__')
  const first = trimmed.split('\n').find((line) => line.trim()) ?? ''
  const rootIsHeading = /^#{1,6}\s+/.test(first.trim())
  const importedRoot = imported.nodes[0]
  if (!importedRoot) return []
  const kids = childrenMap(imported)
  const topIds = rootIsHeading ? [importedRoot.id] : (kids.get(importedRoot.id) ?? [])
  const created: string[] = []
  for (const topId of topIds) {
    const clip = copySubtree(imported, topId)
    const pasted = pasteSubtree(doc, clip, parentId)
    if (pasted) created.push(pasted)
  }
  return created
}

/** 复制一份子树并挂到原节点的父节点下（飞书/脑图的「复制节点」）。 */
export function duplicateSubtree(doc: MindmapDoc, id: string): string | null {
  const clipboard = copySubtree(doc, id)
  if (!clipboard) return null
  const parent = parentMap(doc).get(id)
  if (!parent) {
    // 根节点没有父节点：复制成根的子节点。
    return pasteSubtree(doc, clipboard, id)
  }
  return pasteSubtree(doc, clipboard, parent)
}

/**
 * 换父节点（拖拽到另一个节点上）。
 *
 * 不允许挂到自己的子孙下（会成环），也不允许挂到自己身上。
 */
export function reparentNode(doc: MindmapDoc, id: string, newParentId: string): boolean {
  if (id === newParentId) return false
  if (!doc.nodes.some((n) => n.id === id)) return false
  if (!doc.nodes.some((n) => n.id === newParentId)) return false
  if (isAncestor(doc, id, newParentId)) return false
  doc.edges = doc.edges.filter((edge) => edge.target !== id)
  doc.edges.push(createEdge(newParentId, id))
  return true
}

// ---------------- 导出 / 导入 ----------------

function applyImportedLink(node: MindmapNode, raw: string | null | undefined) {
  const link = normalizeMindmapLink(raw || '')
  if (link) node.link = link
}

function applyImportedNote(node: MindmapNode, raw: string | null | undefined) {
  const note = (raw || '').trim()
  if (note) node.note = note
}

function applyImportedPriority(node: MindmapNode, raw: string | null | undefined) {
  const value = Number(raw)
  if (value === 1 || value === 2 || value === 3) node.priority = value
}

function freeMindNoteXml(node: MindmapNode): string {
  if (!node.note) return ''
  return `<richcontent TYPE="NOTE"><html><head></head><body><p>${escapeXml(node.note)}</p></body></html></richcontent>`
}

function freeMindPriorityAttr(node: MindmapNode): string {
  return node.priority ? ` PRIORITY="${node.priority}"` : ''
}

function freeMindFoldedAttr(node: MindmapNode): string {
  return node.collapsed ? ' FOLDED="true"' : ''
}

function applyImportedCollapsed(node: MindmapNode, raw: string | null | undefined) {
  const value = (raw || '').trim().toLowerCase()
  if (value === 'true' || value === 'folded' || value === '1') node.collapsed = true
}

function normalizeMindmapColor(raw: string | null | undefined): string {
  const value = (raw || '').trim()
  return /^#[0-9a-fA-F]{3,8}$/.test(value) ? value : ''
}

function applyImportedColor(node: MindmapNode, raw: string | null | undefined) {
  const color = normalizeMindmapColor(raw)
  if (color) node.color = color
}

function colorAttr(node: MindmapNode, name: string): string {
  const color = normalizeMindmapColor(node.color)
  return color ? ` ${name}="${color}"` : ''
}

function readFreeMindNote(el: Element): string {
  for (const child of Array.from(el.children)) {
    if (child.tagName.toLowerCase() !== 'richcontent') continue
    if ((child.getAttribute('TYPE') || '').toUpperCase() !== 'NOTE') continue
    return (child.textContent || '').trim()
  }
  return ''
}

function splitMarkdownMeta(label: string): { text: string; note: string; priority: string; folded: boolean; color: string } {
  let text = label
  let note = ''
  let priority = ''
  let folded = false
  let color = '' 
  text = text.replace(/\s*<!--mm-note:([^>]*)-->/g, (_all, encoded: string) => {
    try { note = decodeURIComponent(encoded) } catch { note = encoded }
    return ''
  })
  text = text.replace(/\s*<!--mm-priority:([123])-->/g, (_all, value: string) => {
    priority = value
    return ''
  })
  text = text.replace(/\s*<!--mm-folded-->/g, () => {
    folded = true
    return ''
  })
  text = text.replace(/\s*<!--mm-color:(#[0-9a-fA-F]{3,8})-->/g, (_all, value: string) => {
    color = value
    return ''
  })
  return { text: text.trim(), note, priority, folded, color }
}

function markdownMeta(node: MindmapNode): string {
  let extra = ''
  if (node.note) extra += ` <!--mm-note:${encodeURIComponent(node.note)}-->`
  if (node.priority) extra += ` <!--mm-priority:${node.priority}-->`
  if (node.collapsed) extra += ' <!--mm-folded-->'
  const color = normalizeMindmapColor(node.color)
  if (color) extra += ` <!--mm-color:${color}-->`
  return extra
}

function splitMarkdownLink(label: string): { title: string; link: string } {
  const match = /^\[([\s\S]*)\]\(([^)\s]+)\)$/.exec(label.trim())
  if (!match) return { title: label, link: '' }
  const link = normalizeMindmapLink(match[2] || '')
  if (!link) return { title: label, link: '' }
  return { title: (match[1] || '').trim(), link }
}


function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export function toMarkdown(doc: MindmapDoc): string {
  const root = doc.nodes[0]
  const rootLink = root?.link
  const rootTitle = rootLink ? `# [${doc.title}](${rootLink})` : `# ${doc.title}`
  const lines: string[] = [rootTitle + (root ? markdownMeta(root) : '')]
  const walk = (item: MindmapTreeNode) => {
    item.children.forEach((child) => {
      const title = child.node.link ? `[${child.node.title}](${child.node.link})` : child.node.title
      lines.push(`${'  '.repeat(child.depth)}- ${title}${markdownMeta(child.node)}`)
      walk(child)
    })
  }
  buildTree(doc).forEach(walk)
  return lines.join('\n')
}

export function fromMarkdown(text: string, title?: string): MindmapDoc {
  type Item = { indent: number; text: string; heading: boolean; link?: string; note?: string; priority?: string; folded?: boolean; color?: string }
  const items: Item[] = []
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim()) continue
    const indent = (raw.match(/^[ \t]*/)?.[0] ?? '').replace(/\t/g, '    ').length
    const line = raw.trim()
    const heading = line.match(/^#{1,6}\s+(.*)$/)
    const bullet = line.match(/^[-*+]\s+(.*)$/)
    const label = heading ? heading[1] : bullet ? bullet[1] : line
    const meta = splitMarkdownMeta(label.trim())
    const parsed = splitMarkdownLink(meta.text)
    items.push({ indent, text: parsed.title, heading: !!heading, link: parsed.link, note: meta.note, priority: meta.priority, folded: meta.folded, color: meta.color })
  }
  const doc: MindmapDoc = { title: title || '中心主题', nodes: [], edges: [] }
  if (!items.length) {
    doc.nodes.push(createNode(doc.title))
    return doc
  }
  // 第一行是标题时它就是根；否则用传入标题做根，所有条目挂��去。
  const rootIsHeading = items[0].heading
  const root = createNode(rootIsHeading ? items[0].text : title || items[0].text)
  if (rootIsHeading && items[0].link) root.link = items[0].link
  if (rootIsHeading) {
    applyImportedNote(root, items[0].note)
    applyImportedPriority(root, items[0].priority)
    if (items[0].folded) root.collapsed = true
    applyImportedColor(root, items[0].color)
  }
  doc.title = root.title
  doc.nodes.push(root)
  const stack: Array<{ indent: number; id: string }> = []
  items.forEach((item, index) => {
    if (index === 0 && rootIsHeading) return
    const node = createNode(item.text)
    if (item.link) node.link = item.link
    applyImportedNote(node, item.note)
    applyImportedPriority(node, item.priority)
    if (item.folded) node.collapsed = true
    applyImportedColor(node, item.color)
    doc.nodes.push(node)
    while (stack.length && stack[stack.length - 1].indent >= item.indent) stack.pop()
    const parentId = stack.length ? stack[stack.length - 1].id : root.id
    doc.edges.push(createEdge(parentId, node.id))
    stack.push({ indent: item.indent, id: node.id })
  })
  return doc
}

export function toFreeMind(doc: MindmapDoc): string {
  const build = (item: MindmapTreeNode): string => {
    const children = item.children
      .map(
        (child) =>
          `<node TEXT="${escapeXml(child.node.title)}"${child.node.link ? ` LINK="${escapeXml(child.node.link)}"` : ''}${freeMindPriorityAttr(child.node)}${freeMindFoldedAttr(child.node)}${colorAttr(child.node, 'BACKGROUND_COLOR')}>${freeMindNoteXml(child.node)}${child.children.length ? build(child) : ''}</node>`,
      )
      .join('')
    return children
  }
  const root = buildTree(doc)[0]
  const body = root ? `<node TEXT="${escapeXml(root.node.title)}"${root.node.link ? ` LINK="${escapeXml(root.node.link)}"` : ''}${freeMindPriorityAttr(root.node)}${freeMindFoldedAttr(root.node)}${colorAttr(root.node, 'BACKGROUND_COLOR')}>${freeMindNoteXml(root.node)}${build(root)}</node>` : ''
  return `<?xml version="1.0" encoding="UTF-8"?><map version="1.0.1">${body}</map>`
}

export function fromFreeMind(xml: string): MindmapDoc {
  const parsed = new DOMParser().parseFromString(xml, 'application/xml')
  const rootNode = parsed.querySelector('map > node')
  const doc: MindmapDoc = { title: '中心主题', nodes: [], edges: [] }
  if (!rootNode) {
    doc.nodes.push(createNode(doc.title))
    return doc
  }
  const read = (el: Element): string => {
    const text = el.getAttribute('TEXT') ?? el.textContent ?? ''
    const node = createNode(text.trim())
    applyImportedLink(node, el.getAttribute('LINK'))
    applyImportedNote(node, readFreeMindNote(el))
    applyImportedPriority(node, el.getAttribute('PRIORITY'))
    applyImportedCollapsed(node, el.getAttribute('FOLDED'))
    applyImportedColor(node, el.getAttribute('BACKGROUND_COLOR'))
    doc.nodes.push(node)
    for (const child of Array.from(el.children)) {
      if (child.tagName.toLowerCase() !== 'node') continue
      const childId = read(child)
      doc.edges.push(createEdge(node.id, childId))
    }
    return node.id
  }
  doc.title = rootNode.getAttribute('TEXT')?.trim() || '中心主题'
  read(rootNode)
  return doc
}

export function toOPML(doc: MindmapDoc): string {
  const build = (item: MindmapTreeNode): string => {
    const children = item.children
      .map((child) => `<outline text="${escapeXml(child.node.title)}"${child.node.link ? ` url="${escapeXml(child.node.link)}"` : ''}${child.node.note ? ` _note="${escapeXml(child.node.note)}"` : ''}${child.node.priority ? ` _priority="${child.node.priority}"` : ''}${child.node.collapsed ? ' _folded="true"' : ''}${colorAttr(child.node, '_color')}>${build(child)}</outline>`)
      .join('')
    return children
  }
  const root = buildTree(doc)[0]
  const body = root ? `<outline text="${escapeXml(root.node.title)}"${root.node.link ? ` url="${escapeXml(root.node.link)}"` : ''}${root.node.note ? ` _note="${escapeXml(root.node.note)}"` : ''}${root.node.priority ? ` _priority="${root.node.priority}"` : ''}${root.node.collapsed ? ' _folded="true"' : ''}${colorAttr(root.node, '_color')}>${build(root)}</outline>` : ''
  return `<?xml version="1.0" encoding="UTF-8"?><opml version="2.0"><head><title>${escapeXml(doc.title)}</title></head><body>${body}</body></opml>`
}

export function fromOPML(xml: string): MindmapDoc {
  const parsed = new DOMParser().parseFromString(xml, 'application/xml')
  const doc: MindmapDoc = { title: '中心主题', nodes: [], edges: [] }
  const body = parsed.querySelector('opml > body')
  const rootEl = body?.querySelector(':scope > outline')
  if (!body || !rootEl) {
    doc.nodes.push(createNode(doc.title))
    return doc
  }
  const read = (el: Element): string => {
    const node = createNode(el.getAttribute('text') ?? '')
    applyImportedLink(node, el.getAttribute('url'))
    applyImportedNote(node, el.getAttribute('_note'))
    applyImportedPriority(node, el.getAttribute('_priority'))
    applyImportedCollapsed(node, el.getAttribute('_folded'))
    applyImportedColor(node, el.getAttribute('_color'))
    doc.nodes.push(node)
    for (const child of Array.from(el.children)) {
      if (child.tagName.toLowerCase() !== 'outline') continue
      const childId = read(child)
      doc.edges.push(createEdge(node.id, childId))
    }
    return node.id
  }
  doc.title = rootEl.getAttribute('text') ?? '中心主题'
  read(rootEl)
  return doc
}

/** XMind（Zen 格式 content.json）。 */
function xmindTopic(item: MindmapTreeNode, counter: { value: number }): unknown {
  counter.value += 1
  const topic: Record<string, unknown> = {
    id: `t${counter.value}`,
    title: item.node.title,
  }
  if (item.node.link) topic.href = item.node.link
  if (item.node.note) topic.notes = { plain: { content: item.node.note } }
  if (item.node.priority) topic.markers = [{ markerId: `priority-${item.node.priority}` }]
  if (item.node.collapsed) topic.branch = 'folded'
  if (normalizeMindmapColor(item.node.color)) topic.mmColor = normalizeMindmapColor(item.node.color)
  if (item.children.length) {
    topic.children = { attached: item.children.map((child) => xmindTopic(child, counter)) }
  }
  return topic
}

export function toXMindContent(doc: MindmapDoc): unknown {
  const counter = { value: 0 }
  const root = buildTree(doc)[0]
  const rootTopic = root
    ? xmindTopic(root, counter)
    : { id: 't0', title: doc.title }
  return [
    {
      id: 'sheet0',
      class: 'sheet',
      title: doc.title,
      rootTopic,
      topicPositioning: 'fixed',
      theme: { id: 'theme0' },
    },
  ]
}

/** 打包成 .xmind（zip：content.json + metadata.json + manifest.json）。 */
export async function toXMind(doc: MindmapDoc): Promise<Blob> {
  const zip = new JSZip()
  zip.file('content.json', JSON.stringify(toXMindContent(doc)))
  zip.file('metadata.json', JSON.stringify({ creator: { name: 'MetaMatrix' }, created: Date.now() }))
  zip.file('manifest.json', JSON.stringify({ fileEntries: [{ 'content.json': {} }, { 'metadata.json': {} }] }))
  return zip.generateAsync({ type: 'blob' })
}

/** 解析 .xmind：优先 content.json（Zen），回退 content.xml（XMind 8）。 */
export async function fromXMind(file: File): Promise<MindmapDoc> {
  const zip = await JSZip.loadAsync(file)
  const contentJson = zip.file('content.json')
  if (contentJson) {
    const data = JSON.parse(await contentJson.async('string')) as unknown[]
    const sheet = Array.isArray(data) ? data[0] : data
    const rootTopic = (sheet as { rootTopic?: unknown })?.rootTopic
    if (rootTopic) {
      const doc: MindmapDoc = { title: (sheet as { title?: string })?.title ?? '中心主题', nodes: [], edges: [] }
      const read = (topic: Record<string, unknown>): string => {
        const node = createNode(String(topic.title ?? ''))
        applyImportedLink(node, typeof topic.href === 'string' ? topic.href : '')
        const notes = topic.notes as { plain?: { content?: unknown } } | undefined
        applyImportedNote(node, typeof notes?.plain?.content === 'string' ? notes.plain.content : '')
        const markers = Array.isArray(topic.markers) ? topic.markers as Array<{ markerId?: unknown }> : []
        const marker = markers.map((item) => String(item?.markerId || '')).find((id) => /^priority-[123]$/.test(id))
        if (marker) applyImportedPriority(node, marker.slice(-1))
        applyImportedCollapsed(node, typeof topic.branch === 'string' ? topic.branch : '')
        applyImportedColor(node, typeof topic.mmColor === 'string' ? topic.mmColor : '')
        doc.nodes.push(node)
        const attached = (topic.children as { attached?: unknown[] })?.attached ?? []
        for (const child of attached) {
          const childId = read(child as Record<string, unknown>)
          doc.edges.push(createEdge(node.id, childId))
        }
        return node.id
      }
      read(rootTopic as Record<string, unknown>)
      return doc
    }
  }
  const contentXml = zip.file('content.xml')
  if (contentXml) return fromFreeMind(await contentXml.async('string'))
  throw new Error('无法识别的 xmind 文件')
}

/** 导出文件名。 */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

/** 从文档 HTML 标题层级生成脑图（文档 → 一键脑图）。 */
export function mindmapFromHeadings(docTitle: string, html: string): MindmapDoc {
  const doc = emptyMindmap(docTitle)
  const rootId = doc.nodes[0].id
  const parsed = new DOMParser().parseFromString(html || '', 'text/html')
  const heads = Array.from(parsed.querySelectorAll('h1,h2,h3,h4'))
  let current = rootId
  const levels: number[] = []
  for (const head of heads) {
    const text = (head.textContent ?? '').trim()
    if (!text) continue
    const level = Number(head.tagName.slice(1))
    const node = createNode(text)
    doc.nodes.push(node)
    while (levels.length && levels[levels.length - 1] >= level) levels.pop()
    const parentId = levels.length ? current : rootId
    doc.edges.push(createEdge(parentId, node.id))
    current = node.id
    levels.push(level)
  }
  if (doc.nodes.length === 1) {
    // 没有标题层级：把正文首段当作一级分支。
    const paragraphs = Array.from(parsed.querySelectorAll('p'))
      .map((p) => (p.textContent ?? '').trim())
      .filter((t) => t && t.length <= 60)
      .slice(0, 8)
    for (const text of paragraphs) {
      const node = createNode(text)
      doc.nodes.push(node)
      doc.edges.push(createEdge(rootId, node.id))
    }
  }
  return doc
}
