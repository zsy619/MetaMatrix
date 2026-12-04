import * as Y from 'yjs'

/**
 * 协同通道背压与降级（清单 40）。
 *
 * 现状：正文协同走自研的「Yjs over WebSocket」通道（见 yDocCollab.ts）。
 * 服务端每收到一条 update 就落一条操作日志（kb_crdt_updates），
 * 客户端本地另有一条离线队列（collabOfflineQueue.ts）持久化未发出的增量。
 *
 * 原来的问题：发出去就完事——没有「未确认」计数、没有超时判定、没有降级动作。
 * 弱网 / 服务端消费不过来时，本地队列越积越多、请求频率却越来越高，
 * 形成「越卡越发、越发越卡」的正反馈。
 *
 * 本模块提供四件事：
 * 1. 度量：待发送消息数、待确认事务数、连接状态、最近一次成功同步时间；
 * 2. 判定：何时进入降级、何时恢复（纯函数，可在 node 环境单测）；
 * 3. 降级动作：把多条增量合并成一次批量提交（Y.mergeUpdates），降低请求频率；
 * 4. 埋点：降级 / 恢复各打一条结构化事件（不含任何正文内容）。
 *
 * 隐私边界：本模块只处理计数、时间戳与错误原因，不接触正文文本。
 */

// ---------------------------------------------------------------------------
// 阈值
// ---------------------------------------------------------------------------

/** 背压判定阈值。 */
export interface CollabBackpressureThresholds {
  /**
   * 已发出但服务端一直没回音的增量条数上限（且超过 sendTimeoutMs 仍无回音）。
   * 默认 30 条。
   */
  pendingAckLimit: number
  /**
   * 本地离线队列（还没发出去的消息）条数上限，超过即判定积压。
   * 默认 30 条。
   */
  pendingQueueLimit: number
  /**
   * 连续「发出后迟迟没有服务端回包」的次数上限，达到即判定降级。
   * 默认 3 次。
   */
  timeoutStreakLimit: number
  /**
   * 发出增量后多久没等到服务端回包就算一次超时。默认 30 秒
   * （必须大于心跳间隔 20 秒，否则正常打字也会误判）。
   */
  sendTimeoutMs: number
  /**
   * 连接不稳定（断开 / 重连中）持续多久判定降级。默认 15 秒。
   */
  unstableLimitMs: number
  /**
   * 降级后批量推送间隔。默认 3 秒。
   */
  batchIntervalMs: number
  /**
   * 降级后单条批量消息最多合并多少条增量。默认 20 条。
   */
  batchMaxSize: number
  /**
   * 心跳多久没回来算「心跳异常」。默认 45 秒（心跳间隔 20 秒的两倍多）。
   */
  heartbeatStaleMs: number
}

export const DEFAULT_BACKPRESSURE_THRESHOLDS: CollabBackpressureThresholds = {
  pendingAckLimit: 30,
  pendingQueueLimit: 30,
  timeoutStreakLimit: 3,
  sendTimeoutMs: 30_000,
  unstableLimitMs: 15_000,
  batchIntervalMs: 3_000,
  batchMaxSize: 20,
  heartbeatStaleMs: 45_000,
}

/** 合并用户传入的部分阈值。 */
export function resolveBackpressureThresholds(
  partial?: Partial<CollabBackpressureThresholds>,
): CollabBackpressureThresholds {
  if (!partial) return { ...DEFAULT_BACKPRESSURE_THRESHOLDS }
  return { ...DEFAULT_BACKPRESSURE_THRESHOLDS, ...partial }
}

// ---------------------------------------------------------------------------
// 度量与判定
// ---------------------------------------------------------------------------

/** 连接链路状态。 */
export type CollabLinkState = 'online' | 'connecting' | 'offline'

/** 背压度量快照。 */
export interface CollabBackpressureMetrics {
  /** 连接链路状态。 */
  link: CollabLinkState
  /** 待发送消息数：还在本地离线队列里、没发出去的条数。 */
  pendingMessages: number
  /** 待确认事务数：自上次服务端回音以来发出的增量条数。 */
  pendingAcks: number
  /** 连续发送超时次数。 */
  timeoutStreak: number
  /** 连接不稳定的持续时长（毫秒）；链路在线时为 0。 */
  unstableMs: number
  /** 距上次收到服务端消息的时长（毫秒）；从未收到过则为 0。 */
  sinceLastInboundMs: number
  /** 是否开启了应用层心跳（没开就不拿心跳判超时，避免误判）。 */
  heartbeatEnabled: boolean
  /** 是否已处于低频批量（降级）模式。 */
  degraded: boolean
  /** 降级原因（中文，可直接展示）。未降级时为空串。 */
  reason: string
  /** 最近一次收到服务端消息的时间戳（0 表示还没有过）。 */
  lastSyncAt: number
  /** 最近一次心跳回包的时间戳（0 表示还没有过）。 */
  lastHeartbeatAt: number
}

/** 判定结果。 */
export interface BackpressureVerdict {
  /** 是否应该进入降级模式。 */
  degrade: boolean
  /** 是否应该退出降级模式回到实时模式。 */
  recover: boolean
  /** 原因（中文，可直接展示）。 */
  reason: string
}

/**
 * 纯判定函数：给定度量与阈值，给出「该降级 / 该恢复 / 继续现状」的结论。
 *
 * 降级触发条件（任一命中即降级）：
 * 1. 本地离线队列超过 pendingQueueLimit —— 发送端产出快于通道消费；
 * 2. 待确认条数超过 pendingAckLimit，且超过 sendTimeoutMs 没有任何回音
 *    —— 服务端确认跟不上（单纯的条数高不算异常，快速打字时很正常）；
 * 3. 连续发送超时次数达到 timeoutStreakLimit —— 链路半开 / 服务端无响应；
 * 4. 连接不稳定持续超过 unstableLimitMs —— 反复断开重连；
 * 5. 心跳超过 heartbeatStaleMs 没有回来 —— socket 还开着但服务端已经死了。
 *
 * 恢复条件（必须同时满足）：
 * - 积压清空：待发送与待确认都为 0；
 * - 没有连续超时；
 * - 心跳正常（从未收到过心跳不算异常）。
 *
 * 注意：2/3/5 只在「应用层心跳开启」时才参与判定——没发 ping 就没有 pong，
 * 用心跳判超时必然误判。
 */
export function evaluateBackpressure(
  metrics: CollabBackpressureMetrics,
  thresholds: CollabBackpressureThresholds,
  now = Date.now(),
): BackpressureVerdict {
  const heartbeatStale =
    metrics.heartbeatEnabled &&
    metrics.lastHeartbeatAt > 0 &&
    now - metrics.lastHeartbeatAt > thresholds.heartbeatStaleMs

  if (metrics.pendingMessages > thresholds.pendingQueueLimit) {
    return {
      degrade: true,
      recover: false,
      reason: `本地队列积压（待发送 ${metrics.pendingMessages} 条）`,
    }
  }
  if (
    metrics.link === 'online' &&
    metrics.heartbeatEnabled &&
    metrics.sinceLastInboundMs > thresholds.sendTimeoutMs &&
    metrics.pendingAcks > thresholds.pendingAckLimit
  ) {
    return {
      degrade: true,
      recover: false,
      reason: `服务端长时间未确认（待确认 ${metrics.pendingAcks} 条）`,
    }
  }
  if (
    metrics.link === 'online' &&
    metrics.heartbeatEnabled &&
    metrics.timeoutStreak >= thresholds.timeoutStreakLimit
  ) {
    return {
      degrade: true,
      recover: false,
      reason: `连续 ${metrics.timeoutStreak} 次同步超时`,
    }
  }
  if (metrics.unstableMs >= thresholds.unstableLimitMs) {
    return {
      degrade: true,
      recover: false,
      reason: `连接不稳定已持续 ${Math.round(metrics.unstableMs / 1000)} 秒`,
    }
  }
  if (heartbeatStale) {
    return {
      degrade: true,
      recover: false,
      reason: '协同心跳超时，连接可能已断开',
    }
  }

  const drained = metrics.pendingAcks === 0 && metrics.pendingMessages === 0
  if (metrics.degraded && drained && metrics.timeoutStreak === 0) {
    return { degrade: false, recover: true, reason: '' }
  }
  return { degrade: false, recover: false, reason: '' }
}

// ---------------------------------------------------------------------------
// 提示文案
// ---------------------------------------------------------------------------

/** 降级提示文案（非阻塞，状态条 / toast 用）。 */
export function degradeNoticeText(reason?: string): string {
  const base = '协同连接降级中：正在低频批量推送，编辑内容不会丢失'
  const extra = (reason || '').trim()
  return extra ? `${base}（${extra}）` : base
}

/** 恢复提示文案。 */
export function recoverNoticeText(): string {
  return '协同连接已恢复实时同步'
}

// ---------------------------------------------------------------------------
// 批量合并
// ---------------------------------------------------------------------------

/**
 * 把多条 Yjs 增量合并成一条。合并后的仍是合法 Yjs 更新，
 * 服务端照常 apply，因此降级模式下不需要服务端配合。
 */
export function mergeYUpdates(updates: Uint8Array[]): Uint8Array {
  const usable = updates.filter((u) => u && u.length > 0)
  if (!usable.length) return new Uint8Array(0)
  if (usable.length === 1) return usable[0]!
  return Y.mergeUpdates(usable)
}

/**
 * 分批合并：每批最多 maxSize 条，避免单条消息过大被服务端拒收。
 */
export function mergeYUpdatesInChunks(
  updates: Uint8Array[],
  maxSize: number,
): Uint8Array[] {
  const size = Math.max(1, Math.floor(maxSize) || 1)
  const out: Uint8Array[] = []
  for (let i = 0; i < updates.length; i += size) {
    const chunk = updates.slice(i, i + size)
    const merged = mergeYUpdates(chunk)
    if (merged.length > 0) out.push(merged)
  }
  return out
}

// ---------------------------------------------------------------------------
// 监控器
// ---------------------------------------------------------------------------

/** 降级 / 恢复埋点载荷。 */
export interface CollabBackpressureTelemetry {
  /** 事件名。 */
  event: 'degrade' | 'recover'
  /** 原因（降级时给出；恢复时为空串）。 */
  reason: string
  /** 事件发生时间戳。 */
  at: number
  /** 当时的度量快照。 */
  metrics: CollabBackpressureMetrics
}

/** 构造埋点载荷。 */
export function buildBackpressureTelemetry(
  event: 'degrade' | 'recover',
  metrics: CollabBackpressureMetrics,
  at = Date.now(),
): CollabBackpressureTelemetry {
  return { event, reason: metrics.reason, at, metrics }
}

/** 埋点序列化成一行结构化字符串，便于 console 或日志采集。 */
export function formatBackpressureTelemetry(payload: CollabBackpressureTelemetry): string {
  return JSON.stringify({
    scope: 'collab.backpressure',
    event: payload.event,
    reason: payload.reason,
    at: payload.at,
    pendingMessages: payload.metrics.pendingMessages,
    pendingAcks: payload.metrics.pendingAcks,
    timeoutStreak: payload.metrics.timeoutStreak,
    unstableMs: payload.metrics.unstableMs,
    link: payload.metrics.link,
  })
}

/** 背压事件。 */
export type CollabBackpressureEvent =
  | { type: 'degraded'; reason: string; metrics: CollabBackpressureMetrics }
  | { type: 'recovered'; metrics: CollabBackpressureMetrics }
  | { type: 'update'; metrics: CollabBackpressureMetrics }

/** 背压变化回调。 */
export type CollabBackpressureListener = (
  event: CollabBackpressureEvent,
  metrics: CollabBackpressureMetrics,
) => void

export interface CollabBackpressureMonitorOptions {
  /** 阈值覆盖。 */
  thresholds?: Partial<CollabBackpressureThresholds>
  /** 时间源，测试可注入。 */
  now?: () => number
  /** 状态变化回调。 */
  onChange?: CollabBackpressureListener
  /** 是否开启了应用层心跳（关掉时不拿心跳判超时）。 */
  heartbeatEnabled?: boolean
}

/**
 * 背压监控器：只做计数与判定，不碰 socket、不碰 DOM。
 * 宿主（LiveCollabSession）在发送 / 收到消息 / 连接变化时喂给它，
 * 再周期性调用 evaluate() 让超时与心跳过期被及时发现。
 */
export class CollabBackpressureMonitor {
  readonly thresholds: CollabBackpressureThresholds
  readonly heartbeatEnabled: boolean
  private readonly now: () => number
  private readonly listener?: CollabBackpressureListener
  private link: CollabLinkState = 'connecting'
  private pendingMessages = 0
  private pendingAcks = 0
  private timeoutStreak = 0
  private unstableSince = 0
  private lastSyncAt = 0
  private lastHeartbeatAt = 0
  private lastInboundAt = 0
  /** 第一条未确认增量发出的时刻（用来算「服务端静默多久」）。 */
  private firstUnackedAt = 0
  private timeoutAnchorAt = 0
  private degraded = false
  private reason = ''

  constructor(opts: CollabBackpressureMonitorOptions = {}) {
    this.thresholds = resolveBackpressureThresholds(opts.thresholds)
    this.now = opts.now ?? (() => Date.now())
    this.listener = opts.onChange
    this.heartbeatEnabled = opts.heartbeatEnabled !== false
    this.timeoutAnchorAt = this.now()
  }

  /** 链路状态变化。 */
  noteLink(link: CollabLinkState): void {
    if (this.link === link) return
    this.link = link
    if (link === 'online') {
      this.unstableSince = 0
      this.timeoutAnchorAt = this.now()
      this.timeoutStreak = 0
    } else if (!this.unstableSince) {
      this.unstableSince = this.now()
    }
  }

  /** 发出了一条本地增量（尚未被服务端确认）。 */
  noteSent(count = 1): void {
    if (this.pendingAcks === 0) this.firstUnackedAt = this.now()
    this.pendingAcks += Math.max(0, count)
  }

  /**
   * 收到了服务端回推（ops / update / pong / presence 等）。
   *
   * 服务端不回显自己收到的 update（broadcast 会跳过发送方），
   * 所以「确认」只能用回音来推断：WebSocket 是有序的，服务端能回包，
   * 说明我们此前发出的增量已经被它按序消费掉了。
   */
  noteInbound(): void {
    this.pendingAcks = 0
    this.firstUnackedAt = 0
    const at = this.now()
    this.lastInboundAt = at
    this.lastSyncAt = at
    this.timeoutAnchorAt = at
    this.timeoutStreak = 0
  }

  /** 收到心跳回包。 */
  noteHeartbeat(): void {
    this.lastHeartbeatAt = this.now()
    this.noteInbound()
  }

  /** 手动记一次发送超时。 */
  noteTimeout(): void {
    this.timeoutStreak += 1
    this.timeoutAnchorAt = this.now()
  }

  /** 待发送（本地队列里）的消息条数。 */
  setPendingMessages(count: number): void {
    this.pendingMessages = Math.max(0, count)
  }

  /** 当前是否处于降级模式。 */
  isDegraded(): boolean {
    return this.degraded
  }

  /** 度量快照。 */
  snapshot(now = this.now()): CollabBackpressureMetrics {
    const unstableMs =
      this.link === 'online' || !this.unstableSince
        ? 0
        : Math.max(0, now - this.unstableSince)
    return {
      link: this.link,
      pendingMessages: this.pendingMessages,
      pendingAcks: this.pendingAcks,
      timeoutStreak: this.timeoutStreak,
      unstableMs,
      // 服务端静默时长：有过回音就算「距上次回音」，从没回过音就算「距首条未确认增量」。
      sinceLastInboundMs: this.lastInboundAt
        ? Math.max(0, now - this.lastInboundAt)
        : this.firstUnackedAt
          ? Math.max(0, now - this.firstUnackedAt)
          : 0,
      heartbeatEnabled: this.heartbeatEnabled,
      degraded: this.degraded,
      reason: this.reason,
      lastSyncAt: this.lastSyncAt,
      lastHeartbeatAt: this.lastHeartbeatAt,
    }
  }

  /**
   * 评估一次：更新超时计数与心跳过期，产出降级 / 恢复事件。
   * 返回本次产生的事件（没有事件时返回 null）。
   */
  evaluate(now = this.now()): CollabBackpressureEvent | null {
    // 有未确认消息且迟迟没有回包 → 记一次超时。
    if (
      this.heartbeatEnabled &&
      this.link === 'online' &&
      this.pendingAcks > 0 &&
      now - this.timeoutAnchorAt >= this.thresholds.sendTimeoutMs
    ) {
      this.timeoutStreak += 1
      this.timeoutAnchorAt = now
    }
    const metrics = this.snapshot(now)
    const verdict = evaluateBackpressure(metrics, this.thresholds, now)
    if (verdict.degrade && !this.degraded) {
      this.degraded = true
      this.reason = verdict.reason
      const event: CollabBackpressureEvent = {
        type: 'degraded',
        reason: verdict.reason,
        metrics: this.snapshot(now),
      }
      this.listener?.(event, event.metrics)
      return event
    }
    if (verdict.recover && this.degraded) {
      this.degraded = false
      this.reason = ''
      const event: CollabBackpressureEvent = {
        type: 'recovered',
        metrics: this.snapshot(now),
      }
      this.listener?.(event, event.metrics)
      return event
    }
    return null
  }
}

