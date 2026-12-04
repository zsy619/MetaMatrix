import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import {
  CollabBackpressureMonitor,
  DEFAULT_BACKPRESSURE_THRESHOLDS,
  buildBackpressureTelemetry,
  degradeNoticeText,
  evaluateBackpressure,
  formatBackpressureTelemetry,
  mergeYUpdates,
  mergeYUpdatesInChunks,
  recoverNoticeText,
  resolveBackpressureThresholds,
  type CollabBackpressureMetrics,
} from './collabBackpressure'
import { LiveCollabSession } from './yDocCollab'
import { memoryOfflineQueueStore } from './collabOfflineQueue'
import { createSessionRecorder } from './collabSessionRecorder'

function metrics(overrides: Partial<CollabBackpressureMetrics> = {}): CollabBackpressureMetrics {
  return {
    link: 'online',
    pendingMessages: 0,
    pendingAcks: 0,
    timeoutStreak: 0,
    unstableMs: 0,
    sinceLastInboundMs: 0,
    heartbeatEnabled: true,
    degraded: false,
    reason: '',
    lastSyncAt: 0,
    lastHeartbeatAt: 0,
    ...overrides,
  }
}

describe('collabBackpressure 阈值', () => {
  it('默认阈值符合约定：积压 30 条 / 超时 3 次 / 30 秒 / 不稳定 15 秒', () => {
    const t = DEFAULT_BACKPRESSURE_THRESHOLDS
    expect(t.pendingAckLimit).toBe(30)
    expect(t.pendingQueueLimit).toBe(30)
    expect(t.timeoutStreakLimit).toBe(3)
    expect(t.sendTimeoutMs).toBe(30_000)
    expect(t.unstableLimitMs).toBe(15_000)
    expect(t.batchIntervalMs).toBe(3_000)
    expect(t.batchMaxSize).toBe(20)
    expect(t.heartbeatStaleMs).toBe(45_000)
  })

  it('部分阈值覆盖时其余保持默认', () => {
    const t = resolveBackpressureThresholds({ pendingQueueLimit: 5 })
    expect(t.pendingQueueLimit).toBe(5)
    expect(t.timeoutStreakLimit).toBe(DEFAULT_BACKPRESSURE_THRESHOLDS.timeoutStreakLimit)
  })
})

describe('collabBackpressure 降级判定', () => {
  const t = DEFAULT_BACKPRESSURE_THRESHOLDS

  it('本地队列积压超阈值时降级，并给出积压条数', () => {
    const verdict = evaluateBackpressure(metrics({ pendingMessages: 31 }), t)
    expect(verdict.degrade).toBe(true)
    expect(verdict.reason).toContain('本地队列积压')
    expect(verdict.reason).toContain('31')
  })

  it('待确认条数高但刚有回音时不降级（快速打字不算异常）', () => {
    const verdict = evaluateBackpressure(
      metrics({ pendingAcks: 40, sinceLastInboundMs: 1_000 }),
      t,
    )
    expect(verdict.degrade).toBe(false)
  })

  it('待确认条数高且长时间没有回音时降级', () => {
    const verdict = evaluateBackpressure(
      metrics({ pendingAcks: 40, sinceLastInboundMs: 31_000 }),
      t,
    )
    expect(verdict.degrade).toBe(true)
    expect(verdict.reason).toContain('未确认')
  })

  it('连续超时达到上限时降级', () => {
    const verdict = evaluateBackpressure(metrics({ timeoutStreak: 3 }), t)
    expect(verdict.degrade).toBe(true)
    expect(verdict.reason).toContain('超时')
  })

  it('连接不稳定超过阈值时降级', () => {
    const verdict = evaluateBackpressure(metrics({ link: 'offline', unstableMs: 15_000 }), t)
    expect(verdict.degrade).toBe(true)
    expect(verdict.reason).toContain('连接不稳定')
  })

  it('心跳过期才降级；没开心跳时不拿心跳判超时', () => {
    const stale = metrics({ lastHeartbeatAt: 1, sinceLastInboundMs: 46_000 })
    expect(evaluateBackpressure(stale, t, 50_000).degrade).toBe(true)
    const noHeartbeat = metrics({
      lastHeartbeatAt: 1,
      sinceLastInboundMs: 46_000,
      heartbeatEnabled: false,
    })
    expect(evaluateBackpressure(noHeartbeat, t, 50_000).degrade).toBe(false)
  })

  it('积压清空且没有连续超时后恢复', () => {
    const verdict = evaluateBackpressure(metrics({ degraded: true }), t)
    expect(verdict.recover).toBe(true)
  })

  it('还有积压时不恢复', () => {
    const verdict = evaluateBackpressure(metrics({ degraded: true, pendingMessages: 3 }), t)
    expect(verdict.recover).toBe(false)
  })
})

describe('collabBackpressure 监控器', () => {
  it('发出后计数增加，收到回音后清零', () => {
    const monitor = new CollabBackpressureMonitor()
    monitor.noteLink('online')
    monitor.noteSent(3)
    expect(monitor.snapshot().pendingAcks).toBe(3)
    monitor.noteInbound()
    expect(monitor.snapshot().pendingAcks).toBe(0)
    expect(monitor.snapshot().lastSyncAt).toBeGreaterThan(0)
  })

  it('降级与恢复各产生一次事件', () => {
    const events: string[] = []
    let now = 1_000
    const monitor = new CollabBackpressureMonitor({
      now: () => now,
      onChange: (event) => events.push(event.type),
    })
    monitor.noteLink('online')
    monitor.setPendingMessages(50)
    monitor.evaluate()
    expect(events).toEqual(['degraded'])
    expect(monitor.isDegraded()).toBe(true)
    expect(monitor.snapshot().reason).toContain('本地队列积压')

    now += 1_000
    monitor.setPendingMessages(0)
    monitor.evaluate()
    expect(events).toEqual(['degraded', 'recovered'])
    expect(monitor.isDegraded()).toBe(false)
  })

  it('超时计数只在有未确认消息时累加', () => {
    let now = 0
    const monitor = new CollabBackpressureMonitor({
      now: () => now,
      thresholds: { sendTimeoutMs: 10, timeoutStreakLimit: 99 },
    })
    monitor.noteLink('online')
    monitor.evaluate(1_000)
    expect(monitor.snapshot().timeoutStreak).toBe(0)
    monitor.noteSent()
    monitor.evaluate(11_000)
    expect(monitor.snapshot().timeoutStreak).toBe(1)
    monitor.evaluate(22_000)
    expect(monitor.snapshot().timeoutStreak).toBe(2)
  })
})

describe('collabBackpressure 批量合并', () => {
  it('合并后的更新与逐条 apply 结果一致', () => {
    const doc = new Y.Doc()
    const updates: Uint8Array[] = []
    doc.on('update', (u: Uint8Array) => updates.push(u))
    doc.getMap('m').set('a', 1)
    doc.getMap('m').set('b', 2)
    doc.getMap('m').set('c', 3)
    expect(updates.length).toBe(3)

    const target = new Y.Doc()
    Y.applyUpdate(target, mergeYUpdates(updates))
    expect(target.getMap('m').get('a')).toBe(1)
    expect(target.getMap('m').get('c')).toBe(3)
  })

  it('分批合并按上限切块，空输入返回空数组', () => {
    const doc = new Y.Doc()
    const updates: Uint8Array[] = []
    doc.on('update', (u: Uint8Array) => updates.push(u))
    for (let i = 0; i < 5; i += 1) doc.getMap('m').set(`k${i}`, i)
    expect(mergeYUpdatesInChunks(updates, 2).length).toBe(3)
    expect(mergeYUpdatesInChunks([], 2).length).toBe(0)
    expect(mergeYUpdates([]).length).toBe(0)
  })
})

describe('collabBackpressure 提示与埋点', () => {
  it('中文文案可直接展示', () => {
    expect(degradeNoticeText('本地队列积压（待发送 40 条）')).toContain('协同连接降级中')
    expect(degradeNoticeText('本地队列积压（待发送 40 条）')).toContain('本地队列积压')
    expect(degradeNoticeText()).toBe('协同连接降级中：正在低频批量推送，编辑内容不会丢失')
    expect(recoverNoticeText()).toBe('协同连接已恢复实时同步')
  })

  it('埋点载荷是结构化 JSON，且不含正文', () => {
    const payload = buildBackpressureTelemetry('degrade', metrics({ pendingMessages: 40 }), 1_000)
    const text = formatBackpressureTelemetry(payload)
    expect(text).toContain('"scope":"collab.backpressure"')
    expect(text).toContain('"event":"degrade"')
    expect(text).toContain('"pendingMessages":40')
  })
})

function createFakeSocket() {
  const listeners: Record<string, Array<(ev: Event) => void>> = {}
  const sent: string[] = []
  return {
    readyState: 1,
    sent,
    listeners,
    send(data: string) {
      sent.push(String(data))
    },
    close() {
      this.readyState = 3
      ;(listeners.close ||= []).forEach((fn) => fn(new Event('close')))
    },
    addEventListener(type: string, fn: EventListener) {
      ;(listeners[type] ||= []).push(fn as (ev: Event) => void)
    },
    removeEventListener() {},
    open() {
      this.readyState = 1
      ;(listeners.open ||= []).forEach((fn) => fn(new Event('open')))
    },
    reply(message: unknown) {
      ;(listeners.message ||= []).forEach((fn) =>
        fn({ data: JSON.stringify(message) } as MessageEvent),
      )
    },
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

describe('LiveCollabSession 背压降级', () => {
  it('积压超阈值后进入低频批量模式，恢复后回到实时发送', async () => {
    const ydoc = new Y.Doc()
    const sock = createFakeSocket()
    const notices: Array<{ degraded: boolean; text: string }> = []
    let fakeNow = 1_000_000

    const session = new LiveCollabSession({
      documentId: 'd1',
      token: 't',
      ydoc,
      socketURL: 'ws://example.test/collab',
      socketFactory: () => sock,
      offlineStore: memoryOfflineQueueStore(),
      now: () => fakeNow,
      // 心跳开着（否则不会拿「服务端无回音」判超时），但间隔足够长，测试期间不会真的发 ping。
      heartbeatIntervalMs: 60_000,
      backpressureTickMs: 10,
      backpressureThresholds: {
        pendingAckLimit: 5,
        pendingQueueLimit: 1000,
        sendTimeoutMs: 1_000,
        timeoutStreakLimit: 99,
        batchIntervalMs: 20,
        batchMaxSize: 10,
      },
      onBackpressure: (notice) => notices.push({ degraded: notice.degraded, text: notice.text }),
    })

    const started = session.start()
    sock.open()
    await started

    // 发 6 条增量，服务端不回音。
    for (let i = 0; i < 6; i += 1) ydoc.getMap('m').set(`k${i}`, i)
    expect(sock.sent.filter((s) => s.includes('"type":"update"')).length).toBe(6)

    // 推进假时钟：服务端静默超过 sendTimeoutMs → 判定积压并降级。
    fakeNow += 5_000
    await sleep(40)
    expect(session.isDegraded()).toBe(true)
    expect(notices.at(-1)?.degraded).toBe(true)
    expect(notices.at(-1)?.text).toContain('协同连接降级中')

    // 降级后新增量不立即发送，按批合并。
    const before = sock.sent.length
    ydoc.getMap('m').set('after', 1)
    ydoc.getMap('m').set('after2', 2)
    await sleep(10)
    expect(sock.sent.length).toBe(before)
    await sleep(40)
    const batched = sock.sent.filter((s) => s.includes('"batched":true'))
    expect(batched.length).toBe(1)

    // 服务端回一句 → 积压清空 → 恢复实时模式。
    sock.reply({ type: 'ops', ops: [{ seq: 1 }] })
    await sleep(40)
    expect(session.isDegraded()).toBe(false)
    expect(notices.at(-1)?.degraded).toBe(false)
    expect(notices.at(-1)?.text).toContain('已恢复')

    const afterRecover = sock.sent.length
    ydoc.getMap('m').set('live', 1)
    await sleep(10)
    const realtime = sock.sent.slice(afterRecover).filter((s) => s.includes('"type":"update"'))
    expect(realtime.length).toBe(1)
    expect(realtime[0]).not.toContain('"batched":true')

    session.stop()
  })

  it('会话录制器只落元数据，不落正文原文', async () => {
    const ydoc = new Y.Doc()
    const sock = createFakeSocket()
    const recorder = createSessionRecorder({ limit: 20 })
    const session = new LiveCollabSession({
      documentId: 'd1',
      token: 't',
      ydoc,
      socketURL: 'ws://example.test/collab',
      socketFactory: () => sock,
      offlineStore: memoryOfflineQueueStore(),
      heartbeatIntervalMs: 0,
      recorder,
      recorderContext: () => ({ actorId: 'user-1', blockId: 'block-1' }),
    })
    const started = session.start()
    sock.open()
    await started

    ydoc.getMap('m').set('secret', '这是一段不该进日志的正文')
    const entries = recorder.export()
    expect(entries.length).toBeGreaterThan(0)
    expect(entries[0]?.actorId).toBe('user-1')
    expect(entries[0]?.blockId).toBe('block-1')
    expect(recorder.exportJSON()).not.toContain('不该进日志的正文')
    session.stop()
  })

  it('降级模式下断线时，缓冲里的增量会回到离线队列而不是丢掉', async () => {
    const ydoc = new Y.Doc()
    const sock = createFakeSocket()
    const store = memoryOfflineQueueStore()
    let fakeNow = 2_000_000
    const session = new LiveCollabSession({
      documentId: 'd1',
      token: 't',
      ydoc,
      socketURL: 'ws://example.test/collab',
      socketFactory: () => sock,
      offlineStore: store,
      now: () => fakeNow,
      heartbeatIntervalMs: 60_000,
      backpressureTickMs: 10,
      backpressureThresholds: {
        pendingAckLimit: 2,
        pendingQueueLimit: 1000,
        sendTimeoutMs: 1_000,
        timeoutStreakLimit: 99,
        batchIntervalMs: 60_000,
      },
    })
    const started = session.start()
    sock.open()
    await started

    for (let i = 0; i < 3; i += 1) ydoc.getMap('m').set(`k${i}`, i)
    fakeNow += 5_000
    await sleep(40)
    expect(session.isDegraded()).toBe(true)

    // 降级后新增的两条会先进批量缓冲（批量间隔很长，不会自动冲掉）。
    ydoc.getMap('m').set('buffered1', 1)
    ydoc.getMap('m').set('buffered2', 2)
    await sleep(20)

    sock.close()
    await sleep(30)
    const parked = await store.load('d1')
    expect(parked.length).toBeGreaterThanOrEqual(2)
    session.stop()
  })

  it('录制器能拿到发送的增量长度摘要', async () => {
    const ydoc = new Y.Doc()
    const sock = createFakeSocket()
    const recorder = createSessionRecorder()
    const session = new LiveCollabSession({
      documentId: 'd1',
      token: 't',
      ydoc,
      socketURL: 'ws://example.test/collab',
      socketFactory: () => sock,
      offlineStore: memoryOfflineQueueStore(),
      heartbeatIntervalMs: 0,
      recorder,
    })
    const started = session.start()
    sock.open()
    await started
    ydoc.getMap('m').set('a', 1)
    const entry = recorder.list().at(-1)
    expect(entry?.type).toBe('update')
    expect(entry?.payload.shape).toBe('binary')
    expect(entry?.payload.length).toBeGreaterThan(0)
    session.stop()
  })
})

