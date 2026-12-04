import * as Y from 'yjs'
import {
  defaultOfflineQueueStore,
  isCollabWritable,
  readOwnerEpoch,
  writeOwnerEpoch,
  type OfflineQueueStore,
} from './collabOfflineQueue'
import {
  Awareness,
  applyAwarenessUpdate,
  encodeAwarenessUpdate,
  type CollabCaretProvider,
  type CollabCaretUser,
  presenceUserIds,
  pruneAwarenessByPresence,
} from './collabAwareness'
import {
  buildBackpressureTelemetry,
  CollabBackpressureMonitor,
  degradeNoticeText,
  formatBackpressureTelemetry,
  mergeYUpdatesInChunks,
  recoverNoticeText,
  type CollabBackpressureMetrics,
  type CollabBackpressureThresholds,
  type CollabLinkState,
} from './collabBackpressure'
import type { SessionRecorder } from './collabSessionRecorder'

const AWARENESS_REMOTE = 'remote'

const REMOTE_ORIGIN = 'remote'
const DEFAULT_HEARTBEAT_MS = 20_000
const DEFAULT_RECONNECT_BASE_MS = 500
const MAX_RECONNECT_MS = 10_000
const DEFAULT_SNAPSHOT_EVERY = 50
/** 背压评估节拍：多久判一次积压 / 超时 / 心跳过期。 */
const DEFAULT_BACKPRESSURE_TICK_MS = 2_000

export function createCollabYDoc(): Y.Doc {
  return new Y.Doc()
}

/** 把 Yjs 更新编成 base64，供 WebSocket / HTTP 操作日志传输。 */
export function encodeYUpdate(update: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < update.length; i += 1) {
    binary += String.fromCharCode(update[i]!)
  }
  return btoa(binary)
}

export function decodeYUpdate(payload: string): Uint8Array {
  const binary = atob(payload)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i)
  }
  return out
}

/** 应用远端增量。origin 标成 remote，避免再回传给发送方。 */
export function applyRemoteUpdate(doc: Y.Doc, update: Uint8Array): void {
  Y.applyUpdate(doc, update, REMOTE_ORIGIN)
}

export function bindLocalUpdates(doc: Y.Doc, send: (update: Uint8Array) => void): () => void {
  const handler = (update: Uint8Array, origin: unknown) => {
    if (origin === REMOTE_ORIGIN) return
    send(update)
  }
  doc.on('update', handler)
  return () => {
    doc.off('update', handler)
  }
}

export function collabSocketURL(
  documentId: string,
  token: string,
  opts?: { apiBase?: string; location?: { protocol: string; host: string }; ticket?: string },
): string {
  const base = (opts?.apiBase ?? (import.meta.env.VITE_API_BASE as string | undefined) ?? '/api').replace(/\/$/, '')
  // 优先用一次性票据；没有票据时退回旧的 token 直传（兼容旧服务端）。
  const credential = opts?.ticket
    ? `ticket=${encodeURIComponent(opts.ticket)}`
    : `token=${encodeURIComponent(token)}`
  const path = `${base}/documents/${encodeURIComponent(documentId)}/collab?${credential}`
  if (/^https?:\/\//i.test(path)) {
    return path.replace(/^http/i, 'ws')
  }
  const loc = opts?.location ?? (typeof location === 'undefined' ? { protocol: 'http:', host: 'localhost' } : location)
  const proto = loc.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${proto}//${loc.host}${path.startsWith('/') ? path : `/${path}`}`
}

export type CollabSocket = {
  send: (data: string) => void
  close: () => void
  readyState: number
  addEventListener: (type: string, listener: (ev: Event) => void) => void
  removeEventListener: (type: string, listener: (ev: Event) => void) => void
}

export type LiveCollabOptions = {
  documentId: string
  token: string
  /**
   * 换取一次性握手票据。票据短时效且只能用一次，所以每次连接（含重连）
   都要重新取；取不到时回落到 token 直传。
   */
  ticketProvider?: () => Promise<string>
  ydoc: Y.Doc
  htmlProvider?: () => string
  onError?: (err: Error) => void
  /** 断线重试与恢复。attempt 从 1 开始；online 表示这次重连已经连上。 */
  onLink?: (info: { state: 'offline' | 'online'; attempt: number }) => void
  onPresence?: (users: unknown[]) => void
  onHello?: (info: { canWrite: boolean; role: string }) => void
  /** 写权限被收回或连接被服务端踢掉时调用；宿主应立刻把编辑器改为只读。 */
  onRevoked?: (info: { canWrite: boolean; role: string; message: string }) => void
  socketURL?: string
  socketFactory?: (url: string) => CollabSocket
  /** 应用层心跳间隔。0 表示关闭（协议层 ping 仍由服务端发起）。 */
  heartbeatIntervalMs?: number
  /** 重连起始等待；成功连上后会清零。 */
  reconnectBaseMs?: number
  schedule?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>
  clearSchedule?: (id: ReturnType<typeof setTimeout>) => void
  /** 未发出增量的持久化存储；默认 IndexedDB（失败则 localStorage）。不写入凭证。 */
  offlineStore?: OfflineQueueStore
  /** 写入 awareness 的本地用户（名称与配色）。浏览者也可以上报光标。 */
  user?: CollabCaretUser
  /**
   * 每发送这么多条增量后再发一份 Y.encodeStateAsUpdate 快照，方便服务端丢掉已被覆盖的操作日志。
   * 默认 50；0 表示不自动发快照。这不是完整文档历史 GC。
   */
  snapshotEvery?: number
  /**
   * 背压阈值覆盖（清单 40）。不给则用 DEFAULT_BACKPRESSURE_THRESHOLDS。
   */
  backpressureThresholds?: Partial<CollabBackpressureThresholds>
  /** 背压评估节拍（毫秒）；0 关闭。默认 2000。 */
  backpressureTickMs?: number
  /**
   * 背压状态变化回调（降级 / 恢复）。宿主据此在协同状态条上给非阻塞提示。
   */
  onBackpressure?: (info: CollabBackpressureNotice) => void
  /**
   * 降级 / 恢复埋点上报。默认写 console（结构化字段）。
   */
  onTelemetry?: (payload: ReturnType<typeof buildBackpressureTelemetry>) => void
  /**
   * 会话录制器（清单 32）：记录「谁在何时改了哪个块」的元数据。
   * 录制器只落操作元数据与长度摘要，不落正文原文。
   */
  recorder?: SessionRecorder
  /** 取当前操作者与当前块 id（用于录制）。取不到就留空。 */
  recorderContext?: () => { actorId?: string | null; blockId?: string | null } | null
  /** 时间源，测试可注入。 */
  now?: () => number
}

/** 断线重试时给用户看的那一句。连上之后返回空串。 */
export function collabLinkText(info: { state: 'offline' | 'online'; attempt: number }): string {
  if (info.state !== 'offline' || info.attempt < 1) return ''
  return `连接已断开，正在重试第 ${info.attempt} 次`
}

/** 背压提示载荷。 */
export type CollabBackpressureNotice = {
  /** 是否处于降级模式。 */
  degraded: boolean
  /** 降级原因（中文短句）；恢复时为空串。 */
  reason: string
  /** 给用户看的中文提示文案。 */
  text: string
  /** 当时的度量快照。 */
  metrics: CollabBackpressureMetrics
}

/**
 * 把本地 Y.Doc 接到 Hertz 协同通道：发送本地增量（可附 HTML 供服务端双写），
 * 并应用远端 ops / update。断线后自动重连并先 sync 再冲刷待发增量。
 * 未发出的 Yjs 更新按文档隔离写入本地持久化队列，刷新或重新进房后恢复并重试；
 * 发送成功后从队列移除。浏览者（hello.canWrite=false / role=viewer）不发送本地增量。
 * 旧 HTML 级 crdtDoc 旁路已只读，新的协同编辑只走本通道。
 */
export class LiveCollabSession {
  private readonly opts: LiveCollabOptions
  private readonly offline: OfflineQueueStore
  private socket: CollabSocket | null = null
  private unbind: (() => void) | null = null
  private opened = false
  private stopped = false
  private lastSeq = 0
  private pending: Uint8Array[] = []
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private attempts = 0
  private connectWait: ((err?: Error) => void) | null = null
  private sentSinceSnapshot = 0
  private unbindAwareness: (() => void) | null = null
  private readonly bp: CollabBackpressureMonitor
  private readonly now: () => number
  private bpTimer: ReturnType<typeof setInterval> | null = null
  private batchBuffer: Uint8Array[] = []
  private batchTimer: ReturnType<typeof setTimeout> | null = null
  private degraded = false
  readonly awareness: Awareness
  readonly provider: CollabCaretProvider
  canWrite = true
  role = ''

  constructor(opts: LiveCollabOptions) {
    this.opts = opts
    this.offline = opts.offlineStore ?? defaultOfflineQueueStore()
    this.now = opts.now ?? (() => Date.now())
    this.bp = new CollabBackpressureMonitor({
      thresholds: opts.backpressureThresholds,
      now: this.now,
      heartbeatEnabled: (opts.heartbeatIntervalMs ?? DEFAULT_HEARTBEAT_MS) > 0,
    })
    this.awareness = new Awareness(opts.ydoc)
    this.provider = { awareness: this.awareness }
    if (opts.user) this.awareness.setLocalStateField('user', opts.user)
  }

  async start(): Promise<void> {
    this.stopped = false
    // 先挂上插座监听再等本地队列：否则测试和浏览器可能在 restore 完成前就触发 open。
    const restoring = this.restoreQueue()
    if (!this.unbind) {
      this.unbind = bindLocalUpdates(this.opts.ydoc, (update) => {
        if (!this.writable()) return
        if (!this.opened) {
          this.enqueue(update)
          return
        }
        this.sendUpdate(update)
      })
    }
    this.bindAwareness()
    this.startBackpressureWatch()
    try {
      await this.connect()
    } finally {
      await restoring
      if (this.opened && this.writable()) this.flushPending()
    }
  }

  noteHtml(_html: string): void {
    // HTML 随下一条 Yjs update 一起发给服务端做 current_data 双写；
    // 这里保留方法，方便宿主在 onHtml 里显式刷新快照来源。
  }

  stop(): void {
    this.stopped = true
    this.connectWait?.(new Error('collab stopped'))
    this.connectWait = null
    this.clearReconnect()
    this.clearHeartbeat()
    this.clearBackpressureWatch()
    this.clearBatchTimer()
    // 攒着的增量交给离线队列持久化，退出后还能补发。
    this.parkBatchBuffer()
    try {
      this.awareness.setLocalState(null)
      this.flushAwareness()
    } catch {
      /* ignore */
    }
    this.unbindAwareness?.()
    this.unbindAwareness = null
    this.unbind?.()
    this.unbind = null
    try {
      this.socket?.close()
    } catch {
      /* ignore */
    }
    try {
      // 清掉 y-protocols 的 30s 检查定时器，避免测试进程挂起。
      this.awareness.destroy()
    } catch {
      /* ignore */
    }
    this.socket = null
    this.opened = false
    // 内存队列清空，但持久化队列保留，刷新 / 再次进房后还能恢复。
    this.pending = []
  }

  private async connect(): Promise<void> {
    if (this.stopped) return
    let url = this.opts.socketURL
    if (!url) {
      let ticket: string | undefined
      if (this.opts.ticketProvider) {
        try {
          ticket = await this.opts.ticketProvider()
        } catch {
          // 票据拿不到（弱网 / 旧服务端）时退回 token 直传。
          ticket = undefined
        }
      }
      url = collabSocketURL(this.opts.documentId, this.opts.token, { ticket })
    }
    const factory = this.opts.socketFactory ?? ((u: string) => new WebSocket(u) as CollabSocket)
    const socket = factory(url)
    this.socket = socket
    await new Promise<void>((resolve, reject) => {
      this.connectWait = (err) => {
        this.connectWait = null
        if (err) reject(err)
        else resolve()
      }
      const onOpen = () => {
        this.opened = true
        const recovered = this.attempts > 0
        this.attempts = 0
        this.connectWait = null
        this.bp.noteLink('online')
        if (recovered) this.opts.onLink?.({ state: 'online', attempt: 0 })
        resolve()
      }
      const onError = () => {
        this.opts.onError?.(new Error('collab socket error'))
        this.connectWait = null
        reject(new Error('collab socket error'))
      }
      const onClose = () => {
        this.opened = false
        this.clearHeartbeat()
        this.bp.noteLink('offline')
        // 降级模式里攒着的增量不能丢：放回离线队列，等重连后一起发。
        this.parkBatchBuffer()
        if (!this.stopped) this.scheduleReconnect()
      }
      socket.addEventListener('open', onOpen)
      socket.addEventListener('error', onError)
      socket.addEventListener('close', onClose)
      socket.addEventListener('message', (ev: Event) => {
        const data = (ev as MessageEvent).data
        this.handleMessage(typeof data === 'string' ? data : '')
      })
    }).catch((err) => {
      this.opened = false
      if (!this.stopped) this.scheduleReconnect()
      throw err
    })
    if (this.stopped) return
    this.startHeartbeat()
    this.sendJSON({ type: 'sync', after: this.lastSeq })
    // 已经对过所有权代数的会话，等这次 hello 再决定要不要把离线更新发出去。
    if (!this.ownerEpochHeld) this.flushPending()
    this.flushAwareness()
    // 请房间里其他人再发一遍光标，并让服务端把 awareness-sync 转出去。
    this.sendJSON({ type: 'awareness-sync' })
  }

  private writable(): boolean {
    return isCollabWritable({ canWrite: this.canWrite, role: this.role })
  }

  private enqueue(update: Uint8Array): void {
    this.pending.push(update)
    this.bp.setPendingMessages(this.pending.length)
    void this.persistQueue()
  }

  private async restoreQueue(): Promise<void> {
    try {
      const payloads = await this.offline.load(this.opts.documentId)
      if (!payloads.length) return
      const restored = payloads.map((p) => decodeYUpdate(p))
      this.pending = [...restored, ...this.pending]
      this.bp.setPendingMessages(this.pending.length)
    } catch {
      /* 本地队列损坏时忽略，避免挡住进房 */
    }
  }

  private async persistQueue(): Promise<void> {
    try {
      const payloads = this.pending.map((u) => encodeYUpdate(u))
      if (payloads.length === 0) await this.offline.clear(this.opts.documentId)
      else await this.offline.save(this.opts.documentId, payloads)
    } catch {
      /* 持久化失败不阻断在线协同 */
    }
  }

  private flushPending(): void {
    if (!this.writable()) return
    const queued = this.pending
    this.pending = []
    this.bp.setPendingMessages(0)
    for (const update of queued) this.sendUpdate(update)
    void this.persistQueue()
  }

  private sendUpdate(update: Uint8Array): void {
    if (!this.writable()) return
    if (!this.socket || !this.opened) {
      this.enqueue(update)
      return
    }
    // 降级模式：把增量攒起来，按批合并成一条消息发出去，降低请求频率。
    if (this.degraded) {
      this.batchBuffer.push(update)
      this.ensureBatchTimer()
      this.recordSession('batch', update)
      return
    }
    try {
      this.socket.send(
        JSON.stringify({
          type: 'update',
          kind: 'update',
          payload: encodeYUpdate(update),
          html: this.opts.htmlProvider?.() ?? '',
        }),
      )
      this.sentSinceSnapshot += 1
      this.maybeSendSnapshot()
      this.bp.noteSent()
      this.recordSession('update', update)
    } catch {
      this.enqueue(update)
    }
  }

  /** 降级模式下的批量缓冲：到点合并成一条 update 发出。 */
  private ensureBatchTimer(): void {
    if (this.batchTimer != null) return
    const interval = this.bp.thresholds.batchIntervalMs
    const schedule = this.opts.schedule ?? setTimeout
    this.batchTimer = schedule(() => {
      this.batchTimer = null
      this.flushBatch()
    }, interval)
  }

  private clearBatchTimer(): void {
    if (this.batchTimer == null) return
    const clear = this.opts.clearSchedule ?? clearTimeout
    clear(this.batchTimer)
    this.batchTimer = null
  }

  /**
   * 把批量缓冲里的增量放回离线队列。
   * 断线 / 退出时调用，保证降级模式下攒下的内容不会丢。
   */
  private parkBatchBuffer(): void {
    if (!this.batchBuffer.length) return
    const buffered = this.batchBuffer
    this.batchBuffer = []
    for (const update of buffered) this.enqueue(update)
  }

  /** 把缓冲区里的增量分批合并后发出（合并后仍是合法 Yjs 更新，服务端照常 apply）。 */
  private flushBatch(): void {
    if (!this.batchBuffer.length) return
    if (!this.socket || !this.opened || !this.writable()) return
    const buffered = this.batchBuffer
    this.batchBuffer = []
    const chunks = mergeYUpdatesInChunks(buffered, this.bp.thresholds.batchMaxSize)
    for (const chunk of chunks) {
      try {
        this.socket.send(
          JSON.stringify({
            type: 'update',
            kind: 'update',
            payload: encodeYUpdate(chunk),
            html: this.opts.htmlProvider?.() ?? '',
            batched: true,
          }),
        )
        this.sentSinceSnapshot += 1
        this.bp.noteSent()
      } catch {
        // 发送失败就把这一批放回离线队列，交给重连后重试。
        this.enqueue(chunk)
      }
    }
    this.maybeSendSnapshot()
    const bytes = buffered.reduce((sum, u) => sum + u.byteLength, 0)
    this.recordSession('flush', { count: buffered.length, bytes })
  }

  /** 用当前 Y.Doc 的整包状态发 snapshot，供服务端压缩更早的增量。失败不影响后续增量。 */
  private maybeSendSnapshot(): void {
    const every = this.opts.snapshotEvery ?? DEFAULT_SNAPSHOT_EVERY
    if (every <= 0 || this.sentSinceSnapshot < every) return
    if (!this.writable() || !this.socket || !this.opened) return
    try {
      const snapshot = Y.encodeStateAsUpdate(this.opts.ydoc)
      this.socket.send(
        JSON.stringify({
          type: 'update',
          kind: 'snapshot',
          payload: encodeYUpdate(snapshot),
          html: this.opts.htmlProvider?.() ?? '',
        }),
      )
      this.sentSinceSnapshot = 0
    } catch {
      /* 快照失败时下次达到阈值再试，不丢增量 */
    }
  }

  private startHeartbeat(): void {
    this.clearHeartbeat()
    const interval = this.opts.heartbeatIntervalMs ?? DEFAULT_HEARTBEAT_MS
    if (interval <= 0) return
    this.heartbeatTimer = setInterval(() => {
      this.sendJSON({ type: 'ping' })
    }, interval)
  }

  private clearHeartbeat(): void {
    if (this.heartbeatTimer != null) {
      clearInterval(this.heartbeatTimer)
      this.heartbeatTimer = null
    }
  }

  private scheduleReconnect(): void {
    if (this.stopped || this.reconnectTimer != null) return
    const base = this.opts.reconnectBaseMs ?? DEFAULT_RECONNECT_BASE_MS
    const delay = Math.min(MAX_RECONNECT_MS, base * 2 ** this.attempts)
    this.attempts += 1
    this.opts.onLink?.({ state: 'offline', attempt: this.attempts })
    const schedule = this.opts.schedule ?? setTimeout
    this.reconnectTimer = schedule(() => {
      this.reconnectTimer = null
      void this.connect().catch(() => undefined)
    }, delay)
  }

  private clearReconnect(): void {
    if (this.reconnectTimer == null) return
    const clear = this.opts.clearSchedule ?? clearTimeout
    clear(this.reconnectTimer)
    this.reconnectTimer = null
  }

  private sendJSON(body: Record<string, unknown>): void {
    if (!this.socket || !this.opened) return
    this.socket.send(JSON.stringify(body))
  }

  private handleMessage(raw: string): void {
    if (!raw) return
    let msg: {
      type?: string
      ops?: { payload?: string; seq?: number }[]
      op?: { payload?: string; seq?: number }
      payload?: string
      users?: unknown[]
      message?: string
      seq?: number
      canWrite?: boolean
      role?: string
      ownerEpoch?: number
      userId?: string
    }
    try {
      msg = JSON.parse(raw) as typeof msg
    } catch {
      return
    }
    if (msg.type === 'hello') {
      this.bp.noteInbound()
      this.applyOwnerEpoch(msg.ownerEpoch)
      this.applyAccess({ canWrite: msg.canWrite, role: msg.role })
      this.flushPending()
      return
    }
    if (msg.type === 'revoked') {
      this.applyAccess({ canWrite: false, role: msg.role }, msg.message || 'collab room is read-only')
      return
    }
    if (msg.type === 'pong') {
      this.bp.noteHeartbeat()
      return
    }
    if (msg.type === 'ops' && Array.isArray(msg.ops)) {
      for (const op of msg.ops) {
        if (op.payload) applyRemoteUpdate(this.opts.ydoc, decodeYUpdate(op.payload))
        if (typeof op.seq === 'number' && op.seq > this.lastSeq) this.lastSeq = op.seq
      }
      this.bp.noteInbound()
      return
    }
    if (msg.type === 'update') {
      const payload = msg.op?.payload ?? msg.payload
      if (payload) applyRemoteUpdate(this.opts.ydoc, decodeYUpdate(payload))
      const seq = msg.op?.seq ?? msg.seq
      if (typeof seq === 'number' && seq > this.lastSeq) this.lastSeq = seq
      this.bp.noteInbound()
      return
    }
    if (msg.type === 'presence' && msg.users) {
      pruneAwarenessByPresence(this.awareness, presenceUserIds(msg.users))
      this.opts.onPresence?.(msg.users)
      this.bp.noteInbound()
      return
    }
    if (msg.type === 'awareness-leave' && msg.userId) {
      const keep = new Set<string>()
      this.awareness.getStates().forEach((state, clientId) => {
        if (clientId === this.awareness.clientID) return
        const id = (state as { user?: { id?: string } } | null)?.user?.id
        if (id && id !== msg.userId) keep.add(id)
      })
      const localId = (this.awareness.getLocalState() as { user?: { id?: string } } | null)?.user?.id
      if (localId) keep.add(localId)
      pruneAwarenessByPresence(this.awareness, keep)
      return
    }
    if (msg.type === 'awareness' && msg.payload) {
      try {
        applyAwarenessUpdate(this.awareness, decodeYUpdate(msg.payload), AWARENESS_REMOTE)
      } catch {
        /* 损坏的 awareness 包忽略 */
      }
      return
    }
    if (msg.type === 'awareness-sync') {
      this.flushAwareness()
      return
    }
    if (msg.type === 'error' && msg.message) {
      if (isCollabRevokedMessage(msg.message)) {
        this.applyAccess({ canWrite: false, role: this.role }, msg.message)
        return
      }
      this.opts.onError?.(new Error(msg.message))
    }
  }


  /** 进过带代数的房间之后，重连先等 hello，避免把转移前的更新发出去。 */
  private ownerEpochHeld = false

  /** 所有权代数变了就丢掉转移前的离线更新。代数没到（旧服务端）时保持原队列。 */
  private applyOwnerEpoch(epoch: number | undefined): void {
    if (typeof epoch !== 'number' || epoch <= 0) return
    this.ownerEpochHeld = true
    const previous = readOwnerEpoch(this.opts.documentId)
    if (previous === epoch) return
    this.pending = []
    this.bp.setPendingMessages(0)
    void this.offline.clear(this.opts.documentId)
    writeOwnerEpoch(this.opts.documentId, epoch)
  }

  private applyAccess(info: { canWrite?: boolean; role?: string }, revokedMessage?: string): void {
    this.canWrite = info.canWrite !== false
    if (typeof info.role === 'string') this.role = info.role
    if (!this.writable()) {
      this.pending = []
      this.bp.setPendingMessages(0)
      void this.persistQueue()
    }
    this.opts.onHello?.({ canWrite: this.canWrite, role: this.role })
    if (revokedMessage) {
      this.opts.onRevoked?.({ canWrite: this.canWrite, role: this.role, message: revokedMessage })
    }
  }

  /* ------------------------------------------------------------------ *
   * 背压与降级（清单 40）
   * ------------------------------------------------------------------ */

  /** 启动背压评估节拍：定期看积压 / 超时 / 心跳是否异常。 */
  private startBackpressureWatch(): void {
    this.clearBackpressureWatch()
    const interval = this.opts.backpressureTickMs ?? DEFAULT_BACKPRESSURE_TICK_MS
    if (interval <= 0) return
    this.bpTimer = setInterval(() => {
      this.evaluateBackpressure()
    }, interval)
  }

  private clearBackpressureWatch(): void {
    if (this.bpTimer != null) {
      clearInterval(this.bpTimer)
      this.bpTimer = null
    }
  }

  /**
   * 评估一次背压状态，并在降级 / 恢复时切换发送模式 + 给宿主发提示。
   * 降级动作：把增量攒起来按批合并发送（低频批量推送）。
   * 恢复动作：立刻把攒下的批次冲掉，回到实时逐条发送。
   */
  private evaluateBackpressure(): void {
    // 积压 = 离线队列里的 + 降级缓冲里还没发出的。
    this.bp.setPendingMessages(this.pending.length + this.batchBuffer.length)
    const event = this.bp.evaluate(this.now())
    if (!event) return
    if (event.type === 'degraded') {
      this.degraded = true
      this.emitBackpressureNotice({
        degraded: true,
        reason: event.reason,
        text: degradeNoticeText(event.reason),
        metrics: event.metrics,
      })
      this.emitTelemetry('degrade', event.metrics)
      this.recordSession('degrade', { reason: event.reason })
      return
    }
    if (event.type === 'recovered') {
      this.degraded = false
      this.clearBatchTimer()
      this.flushBatch()
      this.emitBackpressureNotice({
        degraded: false,
        reason: '',
        text: recoverNoticeText(),
        metrics: event.metrics,
      })
      this.emitTelemetry('recover', event.metrics)
      this.recordSession('recover', { reason: '' })
    }
  }

  private emitBackpressureNotice(notice: CollabBackpressureNotice): void {
    this.opts.onBackpressure?.(notice)
  }

  /** 埋点：默认写 console（结构化字段），宿主可换成自己的上报通道。 */
  private emitTelemetry(
    event: 'degrade' | 'recover',
    metrics: CollabBackpressureMetrics,
  ): void {
    const payload = buildBackpressureTelemetry(event, metrics, this.now())
    if (this.opts.onTelemetry) {
      this.opts.onTelemetry(payload)
      return
    }
    // eslint-disable-next-line no-console
    console.info(formatBackpressureTelemetry(payload))
  }

  /**
   * 往会话录制器里写一条元数据（清单 32）。
   * 只写操作类型、块 id、操作者与长度摘要，绝不写正文原文。
   */
  private recordSession(type: string, payload: unknown): void {
    const recorder = this.opts.recorder
    if (!recorder) return
    const ctx = this.opts.recorderContext?.() ?? null
    recorder.record({
      type,
      blockId: ctx?.blockId ?? null,
      actorId: ctx?.actorId ?? this.opts.user?.id ?? null,
      payload,
      ts: this.now(),
    })
  }

  /** 当前背压度量快照（宿主可放进状态条或调试面板）。 */
  backpressureMetrics(): CollabBackpressureMetrics {
    return this.bp.snapshot(this.now())
  }

  /** 是否处于低频批量（降级）模式。 */
  isDegraded(): boolean {
    return this.degraded
  }

  /** 当前链路状态。 */
  linkState(): CollabLinkState {
    return this.bp.snapshot(this.now()).link
  }

  private bindAwareness(): void {
    if (this.unbindAwareness) return
    const onUpdate = (_changes: unknown, origin: unknown) => {
      if (origin === AWARENESS_REMOTE || origin === 'presence') return
      this.flushAwareness()
    }
    this.awareness.on('update', onUpdate)
    this.unbindAwareness = () => {
      this.awareness.off('update', onUpdate)
    }
  }

  private flushAwareness(): void {
    if (!this.socket || !this.opened) return
    const clients = new Set<number>([this.awareness.clientID])
    for (const id of this.awareness.getStates().keys()) clients.add(id)
    try {
      const update = encodeAwarenessUpdate(this.awareness, Array.from(clients))
      this.sendJSON({ type: 'awareness', payload: encodeYUpdate(update) })
    } catch {
      /* 编码失败不阻断正文协同 */
    }
  }
}

/** 服务端因权限收回踢连接时的错误文案。网络抖动不得走这条，以免误把编辑器打成只读。 */
export function isCollabRevokedMessage(message: string): boolean {
  const text = String(message || '').toLowerCase()
  return text.includes('read-only') || text.includes('access revoked')
}

