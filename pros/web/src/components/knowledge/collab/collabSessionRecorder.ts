/**
 * 协同会话录制器（清单 32 的前端部分）。
 *
 * 目的：把一次协同会话里「谁在什么时候动了哪块」记成可回放的元数据序列，
 * 便于事后复盘（谁改了哪一段、改动的规模多大）、以及将来做「会话回放」。
 *
 * 隐私边界（重要）：
 * - **不落正文原文**。记录里只有：操作类型、块 id、操作者 id、时间戳、
 *   以及 payload 的**摘要**（参与字段名 + 内容长度）。
 * - 任何被判定为「正文」的内容都不会进入记录：调用方传字符串时只取长度，
 *   传对象时只取 key 名，字节数组只取字节数。
 * - 记录只活在内存里，不写 localStorage / IndexedDB，不随文档上传，
 *   也不会离开这台浏览器；调用方需要落库时必须自行去掉 blockId 等敏感维度。
 *
 * 容量：环形淘汰，超过 limit 时丢最旧的一条，默认保留 500 条。
 */

/** 一条记录里的 payload 摘要：只描述「规模」，不含内容。 */
export interface SessionRecordPayloadSummary {
  /** 参与运算的字段名（最多 20 个）。只是 key，不是值。 */
  keys: string[]
  /** 内容总长度（字符数或字节数），用来判断改动规模。 */
  length: number
  /** 载荷形态：text / object / binary / empty。 */
  shape: 'text' | 'object' | 'binary' | 'empty'
}

/** 一条会话记录。 */
export interface SessionRecordEntry {
  /** 操作类型，如 update / batch / enqueue / flush / degrade / recover。 */
  type: string
  /** 关联的块 id（正文块的 data-block-id）；拿不到时为空串。 */
  blockId: string
  /** 操作者 user id；匿名时为空串。 */
  actorId: string
  /** 记录时间戳（毫秒）。 */
  ts: number
  /** payload 摘要（不含原文）。 */
  payload: SessionRecordPayloadSummary
}

/** 写入记录时的入参：payload 会被摘要化，原文不会保留。 */
export interface SessionRecordInput {
  /** 操作类型。 */
  type: string
  /** 关联块 id。 */
  blockId?: string | null
  /** 操作者 id。 */
  actorId?: string | null
  /** 任意载荷；只取摘要，不落原文。 */
  payload?: unknown
  /** 时间戳；不给则用记录器自己的时间源。 */
  ts?: number
}

/** 记录器接口。 */
export interface SessionRecorder {
  /** 记录一条；返回落库后的条目。 */
  record(entry: SessionRecordInput): SessionRecordEntry
  /** 按时间正序返回全部记录（副本）。 */
  list(): SessionRecordEntry[]
  /** 导出为可回放的 JSON 数组（时间正序）。 */
  export(): SessionRecordEntry[]
  /** 导出为 JSON 字符串。 */
  exportJSON(): string
  /** 清空全部记录。 */
  clear(): void
  /** 当前记录条数。 */
  size(): number
  /** 容量上限。 */
  limit(): number
}

export interface SessionRecorderOptions {
  /** 环形容量上限，默认 500 条。 */
  limit?: number
  /** 时间源，测试可注入。 */
  now?: () => number
}

const DEFAULT_LIMIT = 500
const MAX_KEYS = 20
const MAX_TYPE_LENGTH = 32
const MAX_BLOCK_ID_LENGTH = 128
const MAX_ACTOR_ID_LENGTH = 64

/**
 * 把任意载荷压成摘要：只留字段名与长度，不留内容。
 */
export function summarizePayload(payload: unknown): SessionRecordPayloadSummary {
  if (payload === undefined || payload === null) {
    return { keys: [], length: 0, shape: 'empty' }
  }
  if (typeof payload === 'string') {
    return { keys: [], length: payload.length, shape: 'text' }
  }
  if (typeof payload === 'number' || typeof payload === 'boolean') {
    return { keys: [], length: String(payload).length, shape: 'text' }
  }
  if (payload instanceof Uint8Array) {
    return { keys: [], length: payload.byteLength, shape: 'binary' }
  }
  if (ArrayBuffer.isView(payload)) {
    return { keys: [], length: payload.byteLength, shape: 'binary' }
  }
  if (typeof payload === 'object') {
    const keys = Object.keys(payload as Record<string, unknown>).slice(0, MAX_KEYS)
    let length = 0
    try {
      length = JSON.stringify(payload)?.length ?? 0
    } catch {
      length = 0
    }
    return { keys, length, shape: 'object' }
  }
  return { keys: [], length: 0, shape: 'empty' }
}

function clampText(value: string | null | undefined, max: number): string {
  const text = typeof value === 'string' ? value.trim() : ''
  if (!text) return ''
  return text.length > max ? text.slice(0, max) : text
}

/**
 * 创建会话记录器。环形淘汰最旧记录；只落元数据，不落正文原文。
 */
export function createSessionRecorder(opts: SessionRecorderOptions = {}): SessionRecorder {
  // limit 至少 1 条：传 0 / 负数视为「只想留最小容量」，不静默回落到默认值。
  const raw = opts.limit ?? DEFAULT_LIMIT
  const limit = Number.isFinite(raw) && raw >= 1 ? Math.floor(raw) : 1
  const now = opts.now ?? (() => Date.now())
  const entries: SessionRecordEntry[] = []

  const record = (input: SessionRecordInput): SessionRecordEntry => {
    const entry: SessionRecordEntry = {
      type: clampText(input?.type, MAX_TYPE_LENGTH) || 'unknown',
      blockId: clampText(input?.blockId, MAX_BLOCK_ID_LENGTH),
      actorId: clampText(input?.actorId, MAX_ACTOR_ID_LENGTH),
      ts: typeof input?.ts === 'number' && Number.isFinite(input.ts) ? input.ts : now(),
      payload: summarizePayload(input?.payload),
    }
    entries.push(entry)
    while (entries.length > limit) entries.shift()
    return { ...entry, payload: { ...entry.payload, keys: [...entry.payload.keys] } }
  }

  const list = (): SessionRecordEntry[] =>
    entries.map((e) => ({ ...e, payload: { ...e.payload, keys: [...e.payload.keys] } }))

  return {
    record,
    list,
    export: list,
    exportJSON: () => JSON.stringify(list()),
    clear: () => {
      entries.length = 0
    },
    size: () => entries.length,
    limit: () => limit,
  }
}

