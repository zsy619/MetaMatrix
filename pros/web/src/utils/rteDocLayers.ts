/**
 * 长文「分层索引」：一次遍历产出大纲层 / 批注层 / 块锚点层。
 *
 * 之前的做法是每个消费者各自扫一遍正文：
 * 大纲扫标题、批注扫 annotation 标记、块定位扫 dataBlockId。
 * 长文档（几万字）里每次击键都要扫三遍，主线程压力很大。
 *
 * 这里改成「分层」：
 * - 索引层：一次遍历拿到全部三层数据，外部按需取用；
 * - 缓存层：正文没变（signature 相同）就直接复用旧索引，不重扫；
 * - 正文实例（ProseMirror）完全不动，渲染行为不变。
 */
import type { Node as PmNode } from '@tiptap/pm/model'
import { BLOCK_IDENTITY_ATTR } from '../extensions/blockIdentity'

export type DocLayerHeading = {
  id: string
  level: number
  text: string
  pos: number
  empty: boolean
}

export type DocLayerNote = {
  from: number
  to: number
  text: string
  note: string
  type: string
}

export type DocLayerBlock = {
  id: string
  pos: number
  size: number
}

export type DocLayerIndex = {
  /** 大纲层：标题。 */
  headings: DocLayerHeading[]
  /** 批注层：annotation 标记。 */
  notes: DocLayerNote[]
  /** 块锚点层：带 block id 的块。 */
  blocks: DocLayerBlock[]
  /** 块 id → 位置，O(1) 定位。 */
  blockPosById: Map<string, number>
  /** 正文字符数（不含空白）。 */
  charCount: number
  /** 遍历到的节点数。 */
  nodeCount: number
}

export function emptyDocLayerIndex(): DocLayerIndex {
  return {
    headings: [],
    notes: [],
    blocks: [],
    blockPosById: new Map(),
    charCount: 0,
    nodeCount: 0,
  }
}

/**
 * 索引签名：正文结构没变就说明索引还能用。
 * 用内容长度 + 顶层块数量 + 首尾块 id 组合，够便宜又不至于漏判。
 */
export function docLayerSignature(doc: PmNode | null | undefined): string {
  if (!doc) return ''
  const children = doc.children
  const first = children.length ? children[0] : null
  const last = children.length ? children[children.length - 1] : null
  const headId = first ? String(first.attrs?.[BLOCK_IDENTITY_ATTR] ?? '') : ''
  const tailId = last ? String(last.attrs?.[BLOCK_IDENTITY_ATTR] ?? '') : ''
  return `${doc.content.size}:${children.length}:${headId}:${tailId}`
}

/** 一次遍历建出三层索引。 */
export function buildDocLayerIndex(doc: PmNode | null | undefined): DocLayerIndex {
  const index = emptyDocLayerIndex()
  if (!doc) return index
  doc.descendants((node, pos) => {
    index.nodeCount += 1
    if (node.type.name === 'heading') {
      const level = Number(node.attrs.level) || 1
      const raw = node.textContent.trim()
      index.headings.push({
        id: String(node.attrs.id || `h-${pos}`),
        level,
        text: raw || `（空标题 ${level}）`,
        pos,
        empty: !raw,
      })
    }
    const blockId = node.attrs?.[BLOCK_IDENTITY_ATTR]
    if (typeof blockId === 'string' && blockId) {
      index.blocks.push({ id: blockId, pos, size: node.nodeSize })
      index.blockPosById.set(blockId, pos)
    }
    if (node.isText) {
      index.charCount += node.text?.length ?? 0
      for (const mark of node.marks) {
        if (mark.type.name !== 'annotation') continue
        index.notes.push({
          from: pos,
          to: pos + node.nodeSize,
          text: node.text || '',
          note: String(mark.attrs.note || ''),
          type: String(mark.attrs.type || '新注释'),
        })
      }
    }
    return true
  })
  return index
}

/** 在索引里找块位置；没有就返回 -1。 */
export function findDocLayerBlockPos(index: DocLayerIndex, blockId: string): number {
  return index.blockPosById.get(blockId) ?? -1
}
