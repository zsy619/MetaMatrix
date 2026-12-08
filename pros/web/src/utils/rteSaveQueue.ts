/**
 * 保存请求「在途合并」队列（清单 v2 #84）。
 *
 * 解决三件事：
 *   1. 同一文档同一时刻最多一笔在途写，不再出现「三次编辑三个 PUT」的抖动；
 *   2. 飞行期间产生的新内容挂在同一笔的尾巴上，等上一笔回来后**合并成一次**发出；
 *   3. 最后一次内容一定落库 —— 队列里存的是全量快照，被最新一版覆盖不会丢内容。
 *
 * 失败不吞：可配置重试次数，重试用尽后把最新 payload 重新挂回队列，
 * 并通过 onError 上报；调用方拿到的 Promise 始终代表「这次内容已落库」。
 *
 * 纯逻辑，不依赖 DOM，可在 node 环境直接单测。
 */

export type SaveQueueSend<T> = (payload: T) => Promise<unknown>

export interface SaveQueueOptions<T> {
  /** 队列归属的 key，通常是文档 id。同 key 复用同一队列，不同 key 互不阻塞。 */
  key: string
  /** 真正落库的写操作。抛错视为本次写失败。 */
  send: SaveQueueSend<T>
  /** 合并窗口（毫秒）。0 = 立刻发；在途期间挂起的新内容不受此延迟约束。 */
  delayMs?: number
  /** 失败后的自动重试次数，默认 0（调用方通常已有自己的幂等键策略）。 */
  retry?: number
  /** 失败上报：队列不吞错误。 */
  onError?: (error: unknown, payload: T) => void
  /** 落盘成功回调。 */
  onFlush?: (payload: T) => void
}

export interface SaveQueue<T> {
  readonly key: string
  /** 排入一次写入。返回的 Promise 在「本次内容（或更新的内容）已落库」后 resolve。 */
  schedule(payload: T): Promise<void>
  /** 立刻把挂起的内容发出去并等待落库（离开页面前强制落盘）。 */
  flush(): Promise<void>
  /** 释放队列：等待中的调用方收到失败，未发出的内容不再补发。 */
  dispose(): void
  /** 待发内容数（0 或 1）。 */
  pendingCount(): number
  /** 是否有一笔在途写。 */
  isInFlight(): boolean
}

/** 不可重试的错误：语义冲突一类，重试只会重复冲突。 */
export class NonRetryableSaveError extends Error {
  /** 原始错误：队列会把包装剥掉，调用方拿到的仍是它认识的那个错误。 */
  readonly originalError: unknown

  constructor(originalError: unknown) {
    super(originalError instanceof Error ? originalError.message : '保存失败（不重试）')
    this.name = 'NonRetryableSaveError'
    this.originalError = originalError
  }
}

export function isNonRetryableSaveError(error: unknown): error is NonRetryableSaveError {
  return error instanceof NonRetryableSaveError
}

type QueueItem<T> = {
  payload: T
  seq: number
  attempt: number
  /** 失败后挂起：等下一次 schedule / flush 显式再发，不自动重试。 */
  hold: boolean
}

type Waiter = {
  seq: number
  resolve: () => void
  reject: (error: unknown) => void
}

/** 一次写请求的结果：成功只带序号，失败带上原始错误。 */
type AttemptOutcome = { seq: number; error?: unknown }

const queues = new Map<string, SaveQueue<unknown>>()

function buildQueue<T>(options: SaveQueueOptions<T>): SaveQueue<T> {
  const key = options.key
  const delayMs = Math.max(0, options.delayMs ?? 0)
  const maxRetry = Math.max(0, options.retry ?? 0)

  let pending: QueueItem<T> | null = null
  let waiters: Waiter[] = []
  let timer: ReturnType<typeof setTimeout> | null = null
  let flight: Promise<AttemptOutcome> | null = null
  let seq = 0
  let disposed = false
  let lastError: unknown = null

  function clearTimer(): void {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
  }

  /** 落库成功：把序号不超过本次的等待方全部放行（更新的内容已包含它们）。 */
  function settle(upToSeq: number): void {
    const rest: Waiter[] = []
    for (const waiter of waiters) {
      if (waiter.seq <= upToSeq) waiter.resolve()
      else rest.push(waiter)
    }
    waiters = rest
  }

  function fail(upToSeq: number, error: unknown): void {
    const rest: Waiter[] = []
    for (const waiter of waiters) {
      if (waiter.seq <= upToSeq) waiter.reject(error)
      else rest.push(waiter)
    }
    waiters = rest
  }

  /**
   * 发一次写请求。**不在这里结算等待方**：
   * 结算必须发生在 flight 清空之后，否则调用方（如文档 store 的 saving 标志）
   * 在 await schedule() 醒来时仍看到「有在途写」，标志就再也回不到 false。
   */
  async function attempt(item: QueueItem<T>): Promise<AttemptOutcome> {
    try {
      await options.send(item.payload)
      options.onFlush?.(item.payload)
      lastError = null
      return { seq: item.seq }
    } catch (raw) {
      const error = isNonRetryableSaveError(raw) ? raw.originalError : raw
      if (!isNonRetryableSaveError(raw) && item.attempt < maxRetry) {
        item.attempt += 1
        return attempt(item)
      }
      lastError = error
      options.onError?.(error, item.payload)
      // 最新内容挂回队列：等下一次 schedule / flush 再试，绝不静默丢弃。
      if (!pending || pending.seq < item.seq) {
        pending = { ...item, hold: true }
      }
      return { seq: item.seq, error }
    }
  }

  function drain(): void {
    if (disposed) return
    // 已有在途写：新内容挂在尾巴上，等它回来再合并成一次发出。
    if (flight) return
    if (!pending || pending.hold) return
    const item = pending
    pending = null
    const run = attempt(item)
    flight = run
    const settleFlight = (outcome: AttemptOutcome) => {
      // 先清 flight，再放行等待方：等待方醒来时队列已经是「空闲」状态。
      flight = null
      if (outcome.error !== undefined) fail(outcome.seq, outcome.error)
      else settle(outcome.seq)
      if (pending && !pending.hold) startTimer(0)
    }
    void run.then(settleFlight, (raw) => {
      flight = null
      fail(item.seq, raw)
      if (pending && !pending.hold) startTimer(0)
    })
  }

  function startTimer(delay: number): void {
    clearTimer()
    if (delay <= 0) {
      drain()
      return
    }
    timer = setTimeout(() => {
      timer = null
      drain()
    }, delay)
  }

  function schedule(payload: T): Promise<void> {
    if (disposed) return Promise.reject(new Error('保存队列已释放'))
    seq += 1
    // 覆盖为最新一版：payload 是全量快照，中间版本被覆盖不会丢内容。
    pending = { payload, seq, attempt: 0, hold: false }
    const promise = new Promise<void>((resolve, reject) => {
      waiters.push({ seq, resolve, reject })
    })
    startTimer(delayMs)
    return promise
  }

  async function flush(): Promise<void> {
    if (disposed) return
    clearTimer()
    lastError = null
    if (pending) pending.hold = false
    for (;;) {
      const current = flight
      if (current) {
        await current
        continue
      }
      if (pending && !pending.hold) {
        drain()
        continue
      }
      break
    }
    if (lastError) throw lastError
  }

  function dispose(): void {
    if (disposed) return
    disposed = true
    clearTimer()
    const error = new Error('保存队列已释放')
    for (const waiter of waiters) waiter.reject(error)
    waiters = []
    pending = null
    if (queues.get(key) === queue) queues.delete(key)
  }

  const queue: SaveQueue<T> = {
    key,
    schedule,
    flush,
    dispose,
    pendingCount: () => (pending ? 1 : 0),
    isInFlight: () => flight !== null,
  }
  return queue
}

/** 队列上限：超出后释放最早且空闲的队列，避免长会话堆积。 */
const MAX_QUEUES = 24

function pruneQueues(): void {
  if (queues.size <= MAX_QUEUES) return
  for (const queue of [...queues.values()]) {
    if (queues.size <= MAX_QUEUES) break
    if (queue.pendingCount() > 0 || queue.isInFlight()) continue
    queue.dispose()
  }
}

/**
 * 取（必要时创建）某个 key 的队列。同 key 复用同一实例，
 * 因此同一文档不会出现两笔在途写；不同 key 互不阻塞。
 */
export function createSaveQueue<T>(options: SaveQueueOptions<T>): SaveQueue<T> {
  const existing = queues.get(options.key)
  if (existing) return existing as SaveQueue<T>
  const queue = buildQueue(options)
  queues.set(options.key, queue as SaveQueue<unknown>)
  pruneQueues()
  return queue
}

/**
 * 创建一个**不进入全局注册表**的队列。
 *
 * 调用方自己按 key 建表时用它（例如 store 内部按文档 id 维护队列）：
 * 同 key 复用同一实例由调用方保证，避免多个 store 实例共享同一发送函数。
 */
export function createIsolatedSaveQueue<T>(options: SaveQueueOptions<T>): SaveQueue<T> {
  return buildQueue(options)
}

/** createSaveQueue 的 key-first 写法。 */
export function getSaveQueue<T>(
  key: string,
  options: Omit<SaveQueueOptions<T>, 'key'>,
): SaveQueue<T> {
  return createSaveQueue<T>({ ...options, key })
}

/** 指定 key 上还没发出的内容数（0 或 1）。 */
export function pendingCount(key: string): number {
  return queues.get(key)?.pendingCount() ?? 0
}

/** 立刻把某个 key 上挂起的内容发出去并等待落库。 */
export function flushSaveQueue(key: string): Promise<void> {
  const queue = queues.get(key)
  return queue ? queue.flush() : Promise.resolve()
}

export function disposeSaveQueue(key: string): void {
  queues.get(key)?.dispose()
}

/** 仅供测试：清空全部队列。 */
export function resetSaveQueues(): void {
  for (const queue of [...queues.values()]) queue.dispose()
  queues.clear()
}
