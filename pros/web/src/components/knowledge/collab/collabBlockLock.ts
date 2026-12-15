import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { Node as PmNode } from '@tiptap/pm/model'
import { resolveSafe } from '../../../utils/rtePmSafe'
import { BLOCK_IDENTITY_ATTR } from '../../../extensions/blockIdentity'
import type { Awareness, CollabCaretUser } from './collabAwareness'
import './collabBlockLock.css'

/**
 * 块级编辑锁（清单 61）。
 *
 * 目的：同一时刻只允许一个人真正改某个块，避免两个人同时打字互相覆盖。
 *
 * 传输通道：复用协同 awareness（不新增 WebSocket 消息类型），
 * 在本地 state 里放一个 `blockLock` 字段：
 *
 * ```json
 * { "blockLock": { "blockId": "…", "name": "张三", "color": "#2563eb", "at": 1730000000000 } }
 * ```
 *
 * - `blockId` 是正文块稳定 id（data-block-id），不是位置，所以别人插删段落不会让锁错位。
 * - `at` 是占用开始时间戳，用来裁决「先到先得」冲突。
 * - 释放锁 = 把字段置 null。
 *
 * 冲突策略（policy）：
 * - `first-wins`（默认，先到先得）：时间戳早的持有该块，晚的一方被拦下。
 * - `local-priority`（本地优先）：本地正在编辑的块不因远端加锁而中断。
 *
 * 只读拦截：插件的 filterTransaction 比较「锁定的块在事务前后是否变了」，
 * 变了就整笔拒绝（返回 false），用户输入不会落到别人的块里。
 */

/** awareness 里的字段名。 */
export const BLOCK_LOCK_FIELD = 'blockLock'

export type BlockLockPolicy = 'first-wins' | 'local-priority'

export type CollabBlockLock = {
  /** 被占用的块 id（data-block-id）。 */
  blockId: string
  /** 占用者昵称（展示用）。 */
  name?: string
  /** 占用者配色（#RRGGBB）。 */
  color?: string
  /** 占用开始时间戳（毫秒）。先到先得策略用它裁决冲突。 */
  at?: number
}

/** 带来源端信息的锁。 */
export type BlockLockEntry = CollabBlockLock & {
  /** awareness clientId；本地端为 awareness.clientID。 */
  clientId: number
  /** 占用者用户 id。 */
  userId?: string
}

export type BlockLockDecision = {
  /** 是否允许继续编辑。 */
  allowed: boolean
  /** 判定原因。 */
  reason: 'no-block' | 'ok' | 'locked-by-remote'
  /** 占用该块的人（被拦下时给出）。 */
  lockedBy?: BlockLockEntry
  /** 给用户看的中文提示。 */
  message: string
}

/** 解析 awareness state 里的锁；格式不对就当作没锁。 */
export function parseBlockLockState(state: unknown): CollabBlockLock | null {
  if (!state || typeof state !== 'object') return null
  const raw = (state as Record<string, unknown>)[BLOCK_LOCK_FIELD]
  if (!raw || typeof raw !== 'object') return null
  const obj = raw as Record<string, unknown>
  const blockId = typeof obj.blockId === 'string' ? obj.blockId.trim() : ''
  if (!blockId) return null
  const lock: CollabBlockLock = { blockId }
  if (typeof obj.name === 'string' && obj.name) lock.name = obj.name
  if (typeof obj.color === 'string' && obj.color) lock.color = obj.color
  if (typeof obj.at === 'number' && Number.isFinite(obj.at)) lock.at = obj.at
  return lock
}

/** 发布本地锁；传 null 表示释放。 */
export function publishBlockLock(awareness: Awareness, lock: CollabBlockLock | null): void {
  awareness.setLocalStateField(BLOCK_LOCK_FIELD, lock)
}

/** 发布本地锁（带上昵称与配色），并自动盖时间戳。 */
export function publishBlockLockFor(
  awareness: Awareness,
  blockId: string | null,
  user?: CollabCaretUser,
  now = Date.now(),
): void {
  if (!blockId) {
    publishBlockLock(awareness, null)
    return
  }
  const lock: CollabBlockLock = { blockId, at: now }
  if (user?.name) lock.name = user.name
  if (user?.color) lock.color = user.color
  publishBlockLock(awareness, lock)
}

/** 本地当前持有的锁。 */
export function localBlockLock(awareness: Awareness): CollabBlockLock | null {
  return parseBlockLockState(awareness.getLocalState())
}

/** 远端（不含自己）持有的锁。 */
export function remoteBlockLocks(
  awareness: Awareness,
  localClientId = awareness.clientID,
): BlockLockEntry[] {
  const out: BlockLockEntry[] = []
  awareness.getStates().forEach((state, clientId) => {
    if (clientId === localClientId || !state) return
    const lock = parseBlockLockState(state)
    if (!lock) return
    const entry: BlockLockEntry = { ...lock, clientId }
    const userId = (state as { user?: { id?: string } }).user?.id
    if (userId) entry.userId = userId
    out.push(entry)
  })
  return out
}

/** 所有端（含自己）的锁。 */
export function allBlockLocks(awareness: Awareness): BlockLockEntry[] {
  const out: BlockLockEntry[] = []
  awareness.getStates().forEach((state, clientId) => {
    if (!state) return
    const lock = parseBlockLockState(state)
    if (!lock) return
    const entry: BlockLockEntry = { ...lock, clientId }
    const userId = (state as { user?: { id?: string } }).user?.id
    if (userId) entry.userId = userId
    out.push(entry)
  })
  return out
}

/** 某个块是否被占用（可排除某个端，例如排除自己）。 */
export function isBlockLocked(
  blockId: string | null | undefined,
  locks: BlockLockEntry[],
  exceptClientId?: number,
): boolean {
  if (!blockId) return false
  return locks.some((l) => l.blockId === blockId && l.clientId !== exceptClientId)
}

/** 取出所有被占用的块 id。 */
export function lockedBlockIds(locks: BlockLockEntry[]): string[] {
  return Array.from(new Set(locks.map((l) => l.blockId).filter(Boolean)))
}

/**
 * 裁决「我要编辑这个块」是否允许。
 *
 * - first-wins：比较 at，早的持锁；本地没有锁或比远端晚 → 被拦。
 * - local-priority：本地已持有该块 → 允许（远端需要让位）。
 */
export function resolveBlockLockDecision(opts: {
  blockId: string | null | undefined
  local?: CollabBlockLock | null
  remotes: BlockLockEntry[]
  policy?: BlockLockPolicy
}): BlockLockDecision {
  const { blockId, local, remotes } = opts
  const policy = opts.policy ?? 'first-wins'
  if (!blockId) {
    return { allowed: true, reason: 'no-block', message: '不在任何块内' }
  }
  const conflicts = remotes.filter((l) => l.blockId === blockId)
  if (!conflicts.length) {
    return { allowed: true, reason: 'ok', message: '可以编辑' }
  }
  const earliest = conflicts.reduce((min, cur) =>
    (cur.at ?? 0) < (min.at ?? 0) ? cur : min,
  )
  const localHolds = local?.blockId === blockId
  if (policy === 'local-priority' && localHolds) {
    return { allowed: true, reason: 'ok', message: '可以编辑（本地优先）' }
  }
  if (localHolds && (local?.at ?? 0) <= (earliest.at ?? 0)) {
    return { allowed: true, reason: 'ok', message: '可以编辑（先到先得）' }
  }
  const who = earliest.name ? `「${earliest.name}」` : '对方'
  return {
    allowed: false,
    reason: 'locked-by-remote',
    lockedBy: earliest,
    message: `该块正被${who}编辑，暂时不能修改`,
  }
}

/* ------------------------------------------------------------------ *
 * 正文结构工具：按 data-block-id 定位块
 * ------------------------------------------------------------------ */

export type IdentityNodeHit = {
  node: PmNode
  /** 节点在文档中的起始位置（含开标记）。 */
  pos: number
}

/** 找到带指定 data-block-id 的节点。 */
export function findIdentityNode(doc: PmNode, blockId: string): IdentityNodeHit | null {
  if (!blockId) return null
  const box: { hit: IdentityNodeHit | null } = { hit: null }
  doc.descendants((node, pos) => {
    if (box.hit) return false
    const id = node.attrs?.[BLOCK_IDENTITY_ATTR]
    if (typeof id === 'string' && id === blockId) {
      box.hit = { node, pos }
      return false
    }
    return true
  })
  return box.hit
}

/** 块的正文内容范围（不含开闭标记）。 */
export function blockContentRange(doc: PmNode, blockId: string): { from: number; to: number } | null {
  const hit = findIdentityNode(doc, blockId)
  if (!hit) return null
  const from = hit.pos + 1
  const to = Math.max(from, hit.pos + hit.node.nodeSize - 1)
  return { from, to }
}

/** 某个位置所在的最内层身份块 id。 */
export function blockIdAt(doc: PmNode, pos: number): string | null {
  const $pos = resolveSafe(doc, pos)
  if (!$pos) return null
  for (let depth = $pos.depth; depth >= 0; depth -= 1) {
    const id = $pos.node(depth).attrs?.[BLOCK_IDENTITY_ATTR]
    if (typeof id === 'string' && id) return id
  }
  return null
}

/** 节点内容是否发生变化（用于判断「这笔事务改了被锁的块」）。 */
function nodeChanged(before: PmNode | null, after: PmNode | null): boolean {
  if (!before && !after) return false
  if (!before || !after) return true
  return JSON.stringify(before.toJSON()) !== JSON.stringify(after.toJSON())
}

export type BlockedHit = {
  blockId: string
  entry: BlockLockEntry
  message: string
}

/**
 * 判断这笔事务是否动了别人锁住的块。
 *
 * 做法：把被锁块在「事务前」和「事务后」的节点内容做对比。
 * 只锁了的块数量很少（通常 0~2 个），逐块比对成本可以忽略，
 * 而且比按位置区间判断更稳——别人插删段落不会让锁错位。
 */
export function findBlockedBlock(
  tr: Transaction,
  locks: BlockLockEntry[],
  local?: CollabBlockLock | null,
  policy: BlockLockPolicy = 'first-wins',
): BlockedHit | null {
  if (!tr.docChanged || !locks.length) return null
  for (const entry of locks) {
    const before = findIdentityNode(tr.before, entry.blockId)
    const after = findIdentityNode(tr.doc, entry.blockId)
    if (!nodeChanged(before?.node ?? null, after?.node ?? null)) continue
    const decision = resolveBlockLockDecision({
      blockId: entry.blockId,
      local: local ?? null,
      remotes: [entry],
      policy,
    })
    if (decision.allowed) continue
    return { blockId: entry.blockId, entry, message: decision.message }
  }
  return null
}

/* ------------------------------------------------------------------ *
 * ProseMirror 插件
 * ------------------------------------------------------------------ */

export type CollabBlockLockOptions = {
  /** 协同 awareness，用于读取远端锁。 */
  awareness: Awareness
  /** 自定义锁来源（例如服务端下发）。默认读 awareness。 */
  getLocks?: () => BlockLockEntry[]
  /** 冲突策略。 */
  policy?: BlockLockPolicy
  /** 本地当前正在编辑的块 id（用于本地优先策略与自锁豁免）。 */
  getLocalBlockId?: () => string | null
  /** 命中被占用块时的回调（宿主用来弹提示）。 */
  onBlocked?: (hit: BlockedHit) => void
}

type BlockLockPluginState = {
  locks: BlockLockEntry[]
  sig: string
  decos: DecorationSet
}

function lockSignature(locks: BlockLockEntry[]): string {
  let sig = ''
  for (const lock of locks) {
    sig += `${lock.clientId}|${lock.blockId}|${lock.userId ?? ''}|${lock.name ?? ''}|${lock.color ?? ''}|${lock.at ?? ''};`
  }
  return sig
}

export const blockLockPluginKey = new PluginKey<BlockLockPluginState>('collabBlockLock')

/** 读插件自己的 state（EditorState 上按 PluginKey 的字符串键挂载）。 */
function lockStateOf(state: EditorState): BlockLockPluginState {
  return (
    blockLockPluginKey.getState(state) ?? {
      locks: [],
      sig: '',
      decos: DecorationSet.create(state.doc, []),
    }
  )
}

function readLocks(opts: CollabBlockLockOptions): BlockLockEntry[] {
  if (opts.getLocks) return opts.getLocks()
  return remoteBlockLocks(opts.awareness)
}

/** 锁占用块的装饰：描边 + 占用者昵称。 */
export function buildLockDecorations(doc: PmNode, locks: BlockLockEntry[]): DecorationSet {
  const decorations: Decoration[] = []
  for (const lock of locks) {
    const hit = findIdentityNode(doc, lock.blockId)
    if (!hit) continue
    decorations.push(
      Decoration.node(hit.pos, hit.pos + hit.node.nodeSize, {
        class: 'collab-block-locked',
        'data-collab-lock-owner': lock.name || '协作者',
        'data-collab-lock-color': lock.color || '',
      }),
    )
  }
  return DecorationSet.create(doc, decorations)
}

/**
 * 块级编辑锁插件。
 *
 * 宿主接入（编辑器 extensions 里加一行）：
 * ```ts
 * collabBlockLockPlugin({ awareness: session.awareness })
 * ```
 */
export function collabBlockLockPlugin(opts: CollabBlockLockOptions): Plugin {
  const key = blockLockPluginKey
  const snapshot = (doc: PmNode): BlockLockPluginState => {
    const locks = readLocks(opts)
    return { locks, sig: lockSignature(locks), decos: buildLockDecorations(doc, locks) }
  }
  return new Plugin({
    key,
    state: {
      init: (_, state): BlockLockPluginState => snapshot(state.doc),
      apply(tr, prev): BlockLockPluginState {
        const meta = tr.getMeta(key) as { refresh?: boolean } | undefined
        if (!meta?.refresh && !tr.docChanged) return prev
        if (!meta?.refresh) return { ...prev, decos: prev.decos.map(tr.mapping, tr.doc) }
        const locks = readLocks(opts)
        const sig = lockSignature(locks)
        if (sig === prev.sig) {
          return tr.docChanged ? { ...prev, decos: prev.decos.map(tr.mapping, tr.doc) } : prev
        }
        return { locks, sig, decos: buildLockDecorations(tr.doc, locks) }
      },
    },
    filterTransaction(tr: Transaction, state: EditorState): boolean {
      if (!tr.docChanged) return true
      const locks = lockStateOf(state).locks
      if (!locks.length) return true
      const policy = opts.policy ?? 'first-wins'
      const localBlockId = opts.getLocalBlockId?.() ?? null
      const localLock: CollabBlockLock | null = localBlockId ? { blockId: localBlockId } : null
      const hit = findBlockedBlock(tr, locks, localLock, policy)
      if (!hit) return true
      opts.onBlocked?.(hit)
      return false
    },
    props: {
      decorations(state: EditorState): DecorationSet {
        return lockStateOf(state).decos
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
        if (current && lockSignature(readLocks(opts)) === current.sig) return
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

