import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { Node as PmNode } from '@tiptap/pm/model'
import type { Selection } from '@tiptap/pm/state'
import { resolveSafe } from '../../../utils/rtePmSafe'
import { BLOCK_IDENTITY_ATTR } from '../../../extensions/blockIdentity'
import { findIdentityNode } from './collabBlockLock'
import type { Awareness, CollabCaretUser } from './collabAwareness'

/**
 * 他人选区实时可见（清单 62）。
 *
 * 现状问题：协同光标（CollaborationCaret）只画「光标位置」，
 * 别人选中的一段文字看不到，双方容易同时改同一段。
 *
 * 做法：把选区写进 awareness 的 `remoteSelection` 字段，并用「块 id + 块内偏移」
 * 定位，而不是裸位置：
 *
 * ```json
 * {
 *   "remoteSelection": {
 *     "anchor": { "blockId": "b-1", "offset": 3 },
 *     "head":   { "blockId": "b-1", "offset": 12 },
 *     "at": 1730000000000
 *   }
 * }
 * ```
 *
 * 为什么不用绝对位置：协同文档里位置会随别人插删段落整体漂移，
 * 裸位置一漂就错位；块 id 是稳定的，块内偏移只在同一个块内漂移，
 * 越界时按内容长度裁剪即可。
 */

export const REMOTE_SELECTION_FIELD = 'remoteSelection'

export type CollabSelectionAnchor = {
  /** 锚点所在块的 data-block-id；不在身份块内时为空。 */
  blockId?: string
  /** 块内偏移（相对块正文起点）。 */
  offset?: number
  /** 兜底绝对位置（没有块结构时用）。 */
  pos?: number
}

export type CollabRemoteSelection = {
  /** 来源 awareness clientId。 */
  clientId: number
  /** 协作者昵称。 */
  name?: string
  /** 协作者配色。 */
  color?: string
  anchor: CollabSelectionAnchor
  head: CollabSelectionAnchor
  /** 广播时间戳（毫秒）。 */
  at?: number
}

export type RemoteSelectionRange = {
  clientId: number
  from: number
  to: number
  color?: string
  name?: string
}

/** 解析 awareness state 里的选区；格式不对就当作没有选区。 */
export function parseRemoteSelectionState(state: unknown): CollabRemoteSelection | null {
  if (!state || typeof state !== 'object') return null
  const raw = (state as Record<string, unknown>)[REMOTE_SELECTION_FIELD]
  if (!raw || typeof raw !== 'object') return null
  const obj = raw as Record<string, unknown>
  const anchor = parseAnchor(obj.anchor)
  const head = parseAnchor(obj.head)
  if (!anchor || !head) return null
  const sel: CollabRemoteSelection = { clientId: -1, anchor, head }
  if (typeof obj.name === 'string' && obj.name) sel.name = obj.name
  if (typeof obj.color === 'string' && obj.color) sel.color = obj.color
  if (typeof obj.at === 'number' && Number.isFinite(obj.at)) sel.at = obj.at
  return sel
}

function parseAnchor(raw: unknown): CollabSelectionAnchor | null {
  if (!raw || typeof raw !== 'object') return null
  const obj = raw as Record<string, unknown>
  const anchor: CollabSelectionAnchor = {}
  if (typeof obj.blockId === 'string' && obj.blockId) anchor.blockId = obj.blockId
  if (typeof obj.offset === 'number' && Number.isFinite(obj.offset)) anchor.offset = obj.offset
  if (typeof obj.pos === 'number' && Number.isFinite(obj.pos)) anchor.pos = obj.pos
  if (anchor.blockId == null && anchor.pos == null) return null
  return anchor
}

/** 发布本地选区；传 null 表示取消选区广播。 */
export function publishRemoteSelection(
  awareness: Awareness,
  payload: { anchor: CollabSelectionAnchor; head: CollabSelectionAnchor; user?: CollabCaretUser } | null,
  now = Date.now(),
): void {
  if (!payload) {
    awareness.setLocalStateField(REMOTE_SELECTION_FIELD, null)
    return
  }
  const body: Record<string, unknown> = {
    anchor: payload.anchor,
    head: payload.head,
    at: now,
  }
  if (payload.user?.name) body.name = payload.user.name
  if (payload.user?.color) body.color = payload.user.color
  awareness.setLocalStateField(REMOTE_SELECTION_FIELD, body)
}

/** 远端（不含自己）的选区。 */
export function remoteSelections(
  awareness: Awareness,
  localClientId = awareness.clientID,
): CollabRemoteSelection[] {
  const out: CollabRemoteSelection[] = []
  awareness.getStates().forEach((state, clientId) => {
    if (clientId === localClientId || !state) return
    const sel = parseRemoteSelectionState(state)
    if (!sel) return
    sel.clientId = clientId
    const user = (state as { user?: CollabCaretUser }).user
    if (!sel.name && user?.name) sel.name = user.name
    if (!sel.color && user?.color) sel.color = user.color
    out.push(sel)
  })
  return out
}

/* ------------------------------------------------------------------ *
 * 锚点 ↔ 位置
 * ------------------------------------------------------------------ */

/** 某个位置所在的最内层身份块 id。 */
export function nearestBlockId(doc: PmNode, pos: number): string | null {
  const $pos = resolveSafe(doc, pos)
  if (!$pos) return null
  for (let depth = $pos.depth; depth >= 0; depth -= 1) {
    const id = $pos.node(depth).attrs?.[BLOCK_IDENTITY_ATTR]
    if (typeof id === 'string' && id) return id
  }
  return null
}

/** 由编辑器选区构造广播锚点。 */
export function anchorFromSelection(doc: PmNode, selection: Selection): CollabSelectionAnchor {
  const pos = selection.from
  const blockId = nearestBlockId(doc, pos)
  const anchor: CollabSelectionAnchor = { pos }
  if (!blockId) return anchor
  const hit = findIdentityNode(doc, blockId)
  if (!hit) return anchor
  const contentStart = hit.pos + 1
  anchor.blockId = blockId
  anchor.offset = Math.max(0, pos - contentStart)
  return anchor
}

/** 锚点还原成文档绝对位置；无法定位时返回 null。 */
export function resolveAnchorPos(doc: PmNode, anchor: CollabSelectionAnchor): number | null {
  if (anchor.blockId) {
    const hit = findIdentityNode(doc, anchor.blockId)
    if (hit) {
      const contentStart = hit.pos + 1
      const contentEnd = Math.max(contentStart, hit.pos + hit.node.nodeSize - 1)
      const offset = Math.max(0, anchor.offset ?? 0)
      return Math.min(contentStart + offset, contentEnd)
    }
  }
  if (typeof anchor.pos === 'number') {
    const max = doc.content.size
    if (!Number.isFinite(anchor.pos)) return null
    return Math.max(0, Math.min(Math.round(anchor.pos), max))
  }
  return null
}

/** 把远端选区解析成文档里的区间；空选区或定位失败返回 null。 */
export function resolveRemoteSelection(
  doc: PmNode,
  sel: CollabRemoteSelection,
): { from: number; to: number } | null {
  const a = resolveAnchorPos(doc, sel.anchor)
  const b = resolveAnchorPos(doc, sel.head)
  if (a == null || b == null) return null
  const from = Math.min(a, b)
  const to = Math.max(a, b)
  if (from === to) return null
  return { from, to }
}

/** 解析全部远端选区为可绘制区间。 */
export function resolveRemoteSelectionRanges(
  doc: PmNode,
  selections: CollabRemoteSelection[],
): RemoteSelectionRange[] {
  const out: RemoteSelectionRange[] = []
  for (const sel of selections) {
    const range = resolveRemoteSelection(doc, sel)
    if (!range) continue
    const item: RemoteSelectionRange = { clientId: sel.clientId, ...range }
    if (sel.color) item.color = sel.color
    if (sel.name) item.name = sel.name
    out.push(item)
  }
  return out
}

/** 颜色转半透明背景（#RRGGBB → rgba）。 */
export function selectionBackground(color?: string): string {
  const hex = (color || '').trim()
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return 'rgba(37, 99, 235, 0.16)'
  const r = parseInt(hex.slice(1, 3), 16)
  const g = parseInt(hex.slice(3, 5), 16)
  const b = parseInt(hex.slice(5, 7), 16)
  return `rgba(${r}, ${g}, ${b}, 0.16)`
}

/** 他人选区装饰（半透明高亮 + 昵称 data 属性）。 */
export function buildRemoteSelectionDecorations(
  doc: PmNode,
  selections: CollabRemoteSelection[],
): DecorationSet {
  const decorations: Decoration[] = []
  for (const range of resolveRemoteSelectionRanges(doc, selections)) {
    decorations.push(
      Decoration.inline(range.from, range.to, {
        class: 'collab-remote-selection',
        style: `background-color:${selectionBackground(range.color)}`,
        'data-collab-selection-name': range.name || '协作者',
      }),
    )
  }
  return DecorationSet.create(doc, decorations)
}

/* ------------------------------------------------------------------ *
 * ProseMirror 插件
 * ------------------------------------------------------------------ */

export type CollabRemoteSelectionOptions = {
  awareness: Awareness
  /** 自定义选区来源（例如服务端下发）。默认读 awareness。 */
  getSelections?: () => CollabRemoteSelection[]
}

type RemoteSelectionPluginState = {
  selections: CollabRemoteSelection[]
  /** 远端选区没变时跳过按块 id 重定位。 */
  sig: string
  decos: DecorationSet
}

function selectionSignature(list: CollabRemoteSelection[]): string {
  let sig = ''
  for (const sel of list) {
    sig += `${sel.clientId}|${sel.anchor.blockId ?? ''}|${sel.anchor.offset ?? ''}|${sel.anchor.pos ?? ''}|${sel.head.blockId ?? ''}|${sel.head.offset ?? ''}|${sel.head.pos ?? ''}|${sel.color ?? ''}|${sel.name ?? ''};`
  }
  return sig
}

export const remoteSelectionPluginKey = new PluginKey<RemoteSelectionPluginState>(
  'collabRemoteSelection',
)

/** 读插件自己的 state（EditorState 上按 PluginKey 的字符串键挂载）。 */
function selectionStateOf(state: EditorState): RemoteSelectionPluginState {
  return (
    remoteSelectionPluginKey.getState(state) ?? {
      selections: [],
      sig: '',
      decos: DecorationSet.create(state.doc, []),
    }
  )
}

/**
 * 他人选区插件。
 *
 * 宿主接入（编辑器 extensions 里加一行）：
 * ```ts
 * collabRemoteSelectionPlugin({ awareness: session.awareness })
 * ```
 */
export function collabRemoteSelectionPlugin(opts: CollabRemoteSelectionOptions): Plugin {
  const key = remoteSelectionPluginKey
  const read = (): CollabRemoteSelection[] =>
    opts.getSelections ? opts.getSelections() : remoteSelections(opts.awareness)
  const snapshot = (doc: PmNode): RemoteSelectionPluginState => {
    const selections = read()
    return {
      selections,
      sig: selectionSignature(selections),
      decos: buildRemoteSelectionDecorations(doc, selections),
    }
  }
  return new Plugin({
    key,
    state: {
      init: (_, state): RemoteSelectionPluginState => snapshot(state.doc),
      apply(tr, prev): RemoteSelectionPluginState {
        const meta = tr.getMeta(key) as { refresh?: boolean } | undefined
        if (!meta?.refresh && !tr.docChanged) return prev
        if (!meta?.refresh) {
          return { ...prev, decos: prev.decos.map(tr.mapping, tr.doc) }
        }
        const selections = read()
        const sig = selectionSignature(selections)
        if (sig === prev.sig) {
          return tr.docChanged ? { ...prev, decos: prev.decos.map(tr.mapping, tr.doc) } : prev
        }
        return {
          selections,
          sig,
          decos: buildRemoteSelectionDecorations(tr.doc, selections),
        }
      },
    },
    props: {
      decorations(state: EditorState): DecorationSet {
        return selectionStateOf(state).decos
      },
    },
    view(editorView) {
      let pending = false
      let timer: ReturnType<typeof setTimeout> | null = null
      const dispatchRefresh = () => {
        timer = null
        if (editorView.isDestroyed) return
        if (editorView.composing) {
          pending = true
          return
        }
        pending = false
        const current = key.getState(editorView.state)
        if (current && selectionSignature(read()) === current.sig) return
        // 只刷新装饰，不进撤销，也不滚动，避免别人移动选区时把本地光标拽走。
        editorView.dispatch(
          editorView.state.tr.setMeta(key, { refresh: true }).setMeta('addToHistory', false),
        )
      }
      const onChange = () => {
        if (editorView.isDestroyed) return
        if (editorView.composing) {
          pending = true
          return
        }
        if (timer != null) return
        timer = setTimeout(dispatchRefresh, 16)
      }
      const onCompositionEnd = () => {
        if (!pending || editorView.isDestroyed) return
        if (timer != null) clearTimeout(timer)
        timer = setTimeout(dispatchRefresh, 50)
      }
      opts.awareness.on('change', onChange)
      editorView.dom.addEventListener('compositionend', onCompositionEnd)
      return {
        destroy() {
          if (timer != null) clearTimeout(timer)
          opts.awareness.off('change', onChange)
          editorView.dom.removeEventListener('compositionend', onCompositionEnd)
        },
      }
    },
  })
}

