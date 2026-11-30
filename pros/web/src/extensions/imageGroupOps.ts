import type { Node as PMNode } from '@tiptap/pm/model'
import { NodeSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { gestureComposition, stampGesture } from '../utils/rteHistoryGesture'
import { nodeAtSafe } from '../utils/rtePmSafe'
import {
  groupInsertIndex,
  groupUsesAspect,
  imagesFromColumns,
  insertRatio,
  moveItem,
  normalizeGroupGap,
  normalizeGroupLayout,
  normalizeGroupRatios,
  planImageStack,
  planMixedStack,
  ratiosToAttr,
  removeRatio,
  repairGroupAttrs,
  rowCanAccept,
  type MiniNode,
} from '../utils/rteImageGroup'

function groupInfo(doc: PMNode, imagePos: number): { groupPos: number; index: number } | null {
  const node = doc.nodeAt(imagePos)
  if (!node || node.type.name !== 'image') return null
  const $pos = doc.resolve(imagePos)
  if ($pos.parent.type.name !== 'imageGroup') return null
  return { groupPos: $pos.before($pos.depth), index: $pos.index() }
}

function imageForGroup(node: PMNode): PMNode {
  return node.type.create({ ...node.attrs, layout: 'block' }, null, node.marks)
}

function dispatchChecked(view: EditorView, tr: Transaction, selectPos?: number): boolean {
  try {
    tr.doc.check()
  } catch {
    return false
  }
  if (selectPos != null) {
    try {
      tr = tr.setSelection(NodeSelection.create(tr.doc, selectPos)).scrollIntoView()
    } catch {
      tr = tr.scrollIntoView()
    }
  } else {
    tr = tr.scrollIntoView()
  }
  view.dispatch(tr)
  view.focus()
  return true
}

export function setGroupGap(view: EditorView, groupPos: number, gap: number): boolean {
  if (!view.editable) return false
  const node = view.state.doc.nodeAt(groupPos)
  if (!node || node.type.name !== 'imageGroup') return false
  const next = normalizeGroupGap(gap)
  if (normalizeGroupGap(node.attrs.gap) === next) return false
  const tr = view.state.tr.setNodeMarkup(groupPos, undefined, { ...node.attrs, gap: next })
  return dispatchChecked(view, tr, groupPos)
}

export function setGroupLayout(
  view: EditorView,
  groupPos: number,
  layout: 'row' | '12' | '21' | 'rows',
  options?: { suggest?: boolean },
): boolean {
  if (!view.editable) return false
  const node = view.state.doc.nodeAt(groupPos)
  if (!node || node.type.name !== 'imageGroup') return false
  const next = normalizeGroupLayout(layout)
  if ((next === '12' || next === '21') && node.childCount !== 3) return false
  if (next === 'rows' && node.childCount !== 2) return false
  const previous = normalizeGroupLayout(node.attrs.layout)
  if (previous === next) return false
  const tr = view.state.tr.setNodeMarkup(groupPos, undefined, {
    ...node.attrs,
    layout: next,
    layoutBefore: options?.suggest ? node.attrs.layoutBefore || previous : null,
    ...(next === 'row' ? {} : { ratios: null, ratioMode: null }),
  })
  return dispatchChecked(view, tr, groupPos)
}

export function setGroupAlign(view: EditorView, groupPos: number, align: 'left' | 'center' | 'right'): boolean {
  if (!view.editable) return false
  const node = view.state.doc.nodeAt(groupPos)
  if (!node || node.type.name !== 'imageGroup') return false
  const tr = view.state.tr.setNodeMarkup(groupPos, undefined, { ...node.attrs, align })
  return dispatchChecked(view, tr, groupPos)
}

export function setGroupRatios(view: EditorView, groupPos: number, ratios: number[]): boolean {
  if (!view.editable) return false
  const node = view.state.doc.nodeAt(groupPos)
  if (!node || node.type.name !== 'imageGroup' || ratios.length !== node.childCount) return false
  const tr = stampGesture(
    view.state.tr.setNodeMarkup(groupPos, undefined, {
      ...node.attrs,
      ratios: ratiosToAttr(ratios),
      ratioMode: 'custom',
    }),
    gestureComposition(view, `ratios:${groupPos}`),
  )
  return dispatchChecked(view, tr)
}

export function splitImageGroup(view: EditorView, groupPos: number): boolean {
  if (!view.editable) return false
  const node = view.state.doc.nodeAt(groupPos)
  if (!node || node.type.name !== 'imageGroup' || node.childCount < 2) return false
  const images: PMNode[] = []
  node.forEach((child) => images.push(child.type.create(child.attrs, child.content, child.marks)))
  const tr = view.state.tr.replaceWith(groupPos, groupPos + node.nodeSize, images)
  return dispatchChecked(view, tr, groupPos)
}

export function reorderInGroup(
  view: EditorView,
  groupPos: number,
  fromIndex: number,
  targetIndex: number,
  side: 'left' | 'right',
): boolean {
  if (!view.editable) return false
  const group = view.state.doc.nodeAt(groupPos)
  if (!group || group.type.name !== 'imageGroup') return false
  const dest = groupInsertIndex(fromIndex, targetIndex, side)
  const images: PMNode[] = []
  group.forEach((child) => images.push(child))
  const ratios = normalizeGroupRatios(images.length, group.attrs.ratios)
  const nextImages = moveItem(images, fromIndex, dest)
  const nextRatios = moveItem(ratios, fromIndex, dest)
  if (!nextImages || !nextRatios) return false
  const next = group.type.create(
    groupUsesAspect(group.attrs.ratioMode)
      ? { ...group.attrs, ratios: null, ratioMode: null, layout: 'row' }
      : { ...group.attrs, ratios: ratiosToAttr(nextRatios), ratioMode: 'custom', layout: 'row' },
    nextImages.map((child) => child.type.create(child.attrs, child.content, child.marks)),
  )
  const tr = view.state.tr.replaceWith(groupPos, groupPos + group.nodeSize, next)
  return dispatchChecked(view, tr, groupPos)
}

/** 从图组拔出一张后，单张解散；不再是三张时取消 12 / 21。 */
function afterImageLeavesGroup(tr: Transaction, mappedGroup: number, original: PMNode, removedIndex: number): Transaction {
  const group = tr.doc.nodeAt(mappedGroup)
  if (!group || group.type.name !== 'imageGroup' || original.type.name !== 'imageGroup') return tr
  if (group.childCount <= 1) {
    if (group.childCount === 1) return tr.replaceWith(mappedGroup, mappedGroup + group.nodeSize, group.child(0)!)
    return tr.delete(mappedGroup, mappedGroup + group.nodeSize)
  }
  const previous = normalizeGroupLayout(original.attrs.layout)
  const collage = previous === '12' || previous === '21' || previous === 'rows' || previous === 'mix'
  const layout = collage ? 'row' : group.childCount === 3 ? previous : 'row'
  const custom = !groupUsesAspect(original.attrs.ratioMode)
  const layoutChanged = previous !== layout
  if (!collage && !custom && !layoutChanged) return tr
  return tr.setNodeMarkup(mappedGroup, undefined, {
    ...group.attrs,
    layout,
    stackAt: null,
    ...(collage
      ? { ratios: null, ratioMode: null }
      : custom
        ? {
            ratios: ratiosToAttr(removeRatio(normalizeGroupRatios(original.childCount, original.attrs.ratios), removedIndex)),
            ratioMode: 'custom',
          }
        : {}),
  })
}

export function stackInGroup(
  view: EditorView,
  fromPos: number,
  targetPos: number,
  side: 'above' | 'below',
): boolean {
  if (!view.editable) return false
  const src = groupInfo(view.state.doc, fromPos)
  const dst = groupInfo(view.state.doc, targetPos)
  if (!src || !dst || src.groupPos !== dst.groupPos || src.index === dst.index) return false
  const group = view.state.doc.nodeAt(src.groupPos)
  if (!group || group.type.name !== 'imageGroup') return false
  const images: PMNode[] = []
  group.forEach((child) => images.push(child))
  const three = planImageStack(group.childCount, src.index, dst.index, side)
  const mixed = three ? null : planMixedStack(group.childCount, src.index, dst.index, side)
  if (!three && !mixed) return false
  const order = three ? three.order : mixed!.order
  const ordered = order.map((index) => {
    const child = images[index]!
    return child.type.create(child.attrs, child.content, child.marks)
  })
  const next = group.type.create(
    {
      ...group.attrs,
      layout: three ? three.layout : 'mix',
      stackAt: mixed ? mixed.stackAt : null,
      ratios: null,
      ratioMode: null,
    },
    ordered,
  )
  const tr = view.state.tr.replaceWith(src.groupPos, src.groupPos + group.nodeSize, next)
  return dispatchChecked(view, tr, src.groupPos)
}

function nodeToMini(node: PMNode): MiniNode {
  const content: MiniNode[] = []
  node.forEach((child) => content.push(nodeToMini(child)))
  return {
    type: node.type.name,
    attrs: node.attrs as Record<string, unknown>,
    text: node.isText ? node.text || '' : undefined,
    content,
  }
}

export function buildImageGroupMigration(state: EditorState): Transaction | null {
  const groupType = state.schema.nodes.imageGroup
  if (!groupType) return null
  const hits: Array<{ pos: number; images: PMNode[]; ratios: number[] }> = []
  state.doc.descendants((node, pos) => {
    if (node.type.name !== 'columns') return true
    const planned = imagesFromColumns(nodeToMini(node))
    if (!planned) return false
    const images: PMNode[] = []
    node.forEach((column) => {
      column.forEach((child) => {
        if (child.type.name === 'image') images.push(child)
      })
    })
    if (images.length === planned.images.length) hits.push({ pos, images, ratios: planned.ratios })
    return false
  })
  const singletons: number[] = []
  const repairs: Array<{ pos: number; attrs: Record<string, unknown> | null; unconceal: boolean }> = []
  state.doc.descendants((node, pos) => {
    if (node.type.name !== 'imageGroup') return true
    if (node.childCount <= 1) singletons.push(pos)
    else {
      const attrs = repairGroupAttrs(node.childCount, node.attrs as Record<string, unknown>)
      let images = 0
      let visible = 0
      node.forEach((child) => {
        if (child.type.name !== 'image') return
        images += 1
        if (!child.attrs.concealed) visible += 1
      })
      const unconceal = images > 0 && visible === 0
      if (attrs || unconceal) repairs.push({ pos, attrs, unconceal })
    }
    return false
  })
  if (!hits.length && !singletons.length && !repairs.length) return null
  let tr = state.tr
  const ordered = [
    ...hits.map((hit) => ({ pos: hit.pos, kind: 'columns' as const, hit })),
    ...singletons.map((pos) => ({ pos, kind: 'single' as const, hit: null })),
  ].sort((a, b) => b.pos - a.pos)
  for (const item of ordered) {
    const pos = tr.mapping.map(item.pos, -1)
    const current = nodeAtSafe(tr.doc, pos)
    if (!current) continue
    if (item.kind === 'columns' && item.hit && current.type.name === 'columns') {
      const group = groupType.create(
        { align: 'center', ratios: ratiosToAttr(item.hit.ratios) },
        item.hit.images.map((image) => imageForGroup(image)),
      )
      tr = tr.replaceWith(pos, pos + current.nodeSize, group)
      continue
    }
    if (item.kind === 'single' && current.type.name === 'imageGroup' && current.childCount <= 1) {
      if (current.childCount === 1) tr = tr.replaceWith(pos, pos + current.nodeSize, current.child(0)!)
      else tr = tr.delete(pos, pos + current.nodeSize)
    }
  }
  for (const item of [...repairs].sort((a, b) => b.pos - a.pos)) {
    const pos = tr.mapping.map(item.pos, -1)
    const current = nodeAtSafe(tr.doc, pos)
    if (!current || current.type.name !== 'imageGroup' || current.childCount < 2) continue
    if (item.attrs) tr = tr.setNodeMarkup(pos, undefined, item.attrs)
    if (!item.unconceal) continue
    const group = nodeAtSafe(tr.doc, pos)
    if (!group) continue
    const jobs: number[] = []
    let cursor = pos + 1
    group.forEach((child) => {
      if (child.type.name === 'image' && child.attrs.concealed) jobs.push(cursor)
      cursor += child.nodeSize
    })
    for (let index = jobs.length - 1; index >= 0; index -= 1) {
      const at = jobs[index]!
      const image = nodeAtSafe(tr.doc, at)
      if (image) tr = tr.setNodeMarkup(at, undefined, { ...image.attrs, concealed: false })
    }
  }
  tr.setMeta('imageGroupMigrate', true)
  try {
    tr.doc.check()
  } catch {
    return null
  }
  return tr
}

export function clearGroupRatios(view: EditorView, groupPos: number): boolean {
  if (!view.editable) return false
  const node = view.state.doc.nodeAt(groupPos)
  if (!node || node.type.name !== 'imageGroup') return false
  const tr = view.state.tr.setNodeMarkup(groupPos, undefined, {
    ...node.attrs,
    ratios: null,
    ratioMode: null,
  })
  return dispatchChecked(view, tr, groupPos)
}

export function placeBeside(view: EditorView, from: number, target: number, side: 'left' | 'right'): boolean {
  if (!view.editable) return false
  const { state } = view
  const moving = state.doc.nodeAt(from)
  const host = state.doc.nodeAt(target)
  if (!moving || !host || moving.type.name !== 'image' || host.type.name !== 'image' || from === target) return false
  const groupType = state.schema.nodes.imageGroup
  if (!groupType) return false
  const src = groupInfo(state.doc, from)
  const dst = groupInfo(state.doc, target)
  if (src && dst && src.groupPos === dst.groupPos) {
    return reorderInGroup(view, src.groupPos, src.index, dst.index, side)
  }
  const destCount = dst ? state.doc.nodeAt(dst.groupPos)?.childCount || 1 : 1
  if (!rowCanAccept(destCount, 1)) return false

  const movingCopy = imageForGroup(moving)
  let tr = state.tr.delete(from, from + moving.nodeSize)
  if (src) {
    const mappedGroup = tr.mapping.map(src.groupPos, -1)
    const original = state.doc.nodeAt(src.groupPos)
    if (original) tr = afterImageLeavesGroup(tr, mappedGroup, original, src.index)
  }

  const mappedTarget = tr.mapping.map(target, -1)
  const hostNow = tr.doc.nodeAt(mappedTarget)
  if (!hostNow || hostNow.type.name !== 'image') return false
  const dstNow = groupInfo(tr.doc, mappedTarget)
  let selectAt = mappedTarget
  if (dstNow) {
    const group = tr.doc.nodeAt(dstNow.groupPos)
    if (!group || group.type.name !== 'imageGroup') return false
    const images: PMNode[] = []
    group.forEach((child) => images.push(imageForGroup(child)))
    const index = side === 'left' ? dstNow.index : dstNow.index + 1
    images.splice(index, 0, movingCopy)
    const attrs = groupUsesAspect(group.attrs.ratioMode)
      ? { ...group.attrs, ratios: null, ratioMode: null, layout: 'row' }
      : {
          ...group.attrs,
          ratios: ratiosToAttr(insertRatio(normalizeGroupRatios(group.childCount, group.attrs.ratios), index)),
          ratioMode: 'custom',
          layout: 'row',
        }
    const next = group.type.create(attrs, images)
    tr = tr.replaceWith(dstNow.groupPos, dstNow.groupPos + group.nodeSize, next)
    selectAt = dstNow.groupPos
  } else {
    const left = side === 'left' ? movingCopy : imageForGroup(hostNow)
    const right = side === 'left' ? imageForGroup(hostNow) : movingCopy
    const group = groupType.create({ align: 'center' }, [left, right])
    tr = tr.replaceWith(mappedTarget, mappedTarget + hostNow.nodeSize, group)
    selectAt = mappedTarget
  }
  return dispatchChecked(view, tr, selectAt)
}

export function extractOrMoveImage(view: EditorView, from: number, insertAt: number): boolean {
  if (!view.editable) return false
  const { state } = view
  const moving = state.doc.nodeAt(from)
  if (!moving || moving.type.name !== 'image') return false
  if (insertAt >= from && insertAt <= from + moving.nodeSize) return false
  const src = groupInfo(state.doc, from)
  if (src) {
    const group = state.doc.nodeAt(src.groupPos)
    if (group && insertAt > src.groupPos && insertAt < src.groupPos + group.nodeSize) {
      return false
    }
  }
  // 拖到段落之间时保留环绕、裁剪和题注。只有收进图片组才改成独占一行。
  const copy = moving
  let tr = state.tr.delete(from, from + moving.nodeSize)
  if (src) {
    const mappedGroup = tr.mapping.map(src.groupPos, -1)
    const original = state.doc.nodeAt(src.groupPos)
    if (original) tr = afterImageLeavesGroup(tr, mappedGroup, original, src.index)
  }
  let dest = tr.mapping.map(insertAt, -1)
  if (dest < 0) dest = 0
  if (dest > tr.doc.content.size) dest = tr.doc.content.size
  tr = tr.insert(dest, copy)
  return dispatchChecked(view, tr, dest)
}

export function moveImageGroup(view: EditorView, from: number, insertAt: number): boolean {
  if (!view.editable) return false
  const node = view.state.doc.nodeAt(from)
  if (!node || node.type.name !== 'imageGroup') return false
  if (insertAt >= from && insertAt <= from + node.nodeSize) return false
  let tr = view.state.tr.delete(from, from + node.nodeSize)
  let dest = tr.mapping.map(insertAt, -1)
  if (dest < 0) dest = 0
  if (dest > tr.doc.content.size) dest = tr.doc.content.size
  const copy = node.copy(node.content)
  tr = tr.insert(dest, copy)
  return dispatchChecked(view, tr, dest)
}

export function insertImagesBeside(
  view: EditorView,
  target: number,
  side: 'left' | 'right',
  images: PMNode[],
): boolean {
  if (!view.editable || !images.length) return false
  const host = view.state.doc.nodeAt(target)
  if (!host || host.type.name !== 'image') return false
  const groupType = view.state.schema.nodes.imageGroup
  if (!groupType) return false
  const prepared = images.map((image) => imageForGroup(image)).filter((image) => image.type.name === 'image')
  if (!prepared.length) return false
  const dst = groupInfo(view.state.doc, target)
  const destCount = dst ? view.state.doc.nodeAt(dst.groupPos)?.childCount || 1 : 1
  if (!rowCanAccept(destCount, prepared.length)) return false
  if (dst) {
    const group = view.state.doc.nodeAt(dst.groupPos)
    if (!group || group.type.name !== 'imageGroup') return false
    const kids: PMNode[] = []
    group.forEach((child) => kids.push(imageForGroup(child)))
    const index = side === 'left' ? dst.index : dst.index + 1
    kids.splice(index, 0, ...prepared)
    const custom = !groupUsesAspect(group.attrs.ratioMode)
    let ratios = custom ? normalizeGroupRatios(group.childCount, group.attrs.ratios) : null
    if (ratios) {
      for (let added = 0; added < prepared.length; added += 1) ratios = insertRatio(ratios, index + added)
    }
    const next = group.type.create(
      custom
        ? { ...group.attrs, ratios: ratiosToAttr(ratios || []), ratioMode: 'custom', layout: 'row' }
        : { ...group.attrs, ratios: null, ratioMode: null, layout: 'row' },
      kids,
    )
    return dispatchChecked(view, view.state.tr.replaceWith(dst.groupPos, dst.groupPos + group.nodeSize, next), dst.groupPos)
  }
  const hostCopy = imageForGroup(host)
  const content = side === 'left' ? [...prepared, hostCopy] : [hostCopy, ...prepared]
  const group = groupType.create({ align: 'center' }, content)
  return dispatchChecked(view, view.state.tr.replaceWith(target, target + host.nodeSize, group), target)
}
