/**
 * 个人工作台状态的服务端同步：本机状态首次上云、冲突时三方合并、断网时保留脏标记。
 * 传输层可注入，便于单测。
 */
import type { WorkspaceSaveResult, WorkspaceSnapshot } from '../api/knowledgeWorkspace'

type Json = unknown
type Prefer = 'local' | 'remote'

function isPlainObject(v: Json): v is Record<string, Json> {
  return !!v && typeof v === 'object' && !Array.isArray(v)
}

function hasId(v: Json): v is { id: string } {
  return isPlainObject(v) && typeof v.id === 'string'
}

/**
 * 合并两份状态：
 * - 对象按键递归合并；
 * - 字符串数组取并集（保持先 prefer 方、后另一方的顺序）；
 * - 带 id 的对象数组按 id 合并，同 id 以 prefer 方为准；
 * - 其它数组按 JSON 内容去重；
 * - 标量以 prefer 方为准，prefer 方缺失时取另一方。
 */
export function mergeWorkspaceState(local: Json, remote: Json, prefer: Prefer): Json {
  const [win, lose] = prefer === 'local' ? [local, remote] : [remote, local]
  if (win === undefined) return lose
  if (lose === undefined) return win
  if (isPlainObject(win) && isPlainObject(lose)) {
    const out: Record<string, Json> = {}
    for (const key of new Set([...Object.keys(lose), ...Object.keys(win)])) {
      out[key] = mergeWorkspaceState(
        prefer === 'local' ? win[key] : lose[key],
        prefer === 'local' ? lose[key] : win[key],
        prefer,
      )
    }
    return out
  }
  if (Array.isArray(win) && Array.isArray(lose)) {
    if (win.every((x) => typeof x === 'string') && lose.every((x) => typeof x === 'string')) {
      return [...new Set([...(win as string[]), ...(lose as string[])])]
    }
    if (win.every(hasId) && lose.every(hasId)) {
      const byId = new Map<string, Json>()
      for (const item of lose) byId.set(item.id, item)
      for (const item of win) byId.set(item.id, mergeWorkspaceState(prefer === 'local' ? item : byId.get(item.id), prefer === 'local' ? byId.get(item.id) : item, prefer))
      return [...byId.values()]
    }
    const seen = new Set<string>()
    const out: Json[] = []
    for (const item of [...win, ...lose]) {
      const key = JSON.stringify(item)
      if (seen.has(key)) continue
      seen.add(key)
      out.push(item)
    }
    return out
  }
  return win
}

export type WorkspaceTransport = {
  load: () => Promise<WorkspaceSnapshot>
  save: (state: Record<string, unknown>, version: number) => Promise<WorkspaceSaveResult>
}

export type SyncStatus = 'idle' | 'dirty' | 'saving' | 'offline'

export type WorkspaceSyncOptions = {
  debounceMs?: number
  maxRetries?: number
  schedule?: (fn: () => void, ms: number) => () => void
  onMerged?: (state: Record<string, unknown>) => void
  onStatus?: (status: SyncStatus) => void
}

const defaultSchedule = (fn: () => void, ms: number) => {
  const id = setTimeout(fn, ms)
  return () => clearTimeout(id)
}

export function createWorkspaceSync(transport: WorkspaceTransport, options: WorkspaceSyncOptions = {}) {
  const debounceMs = options.debounceMs ?? 800
  const maxRetries = options.maxRetries ?? 3
  const schedule = options.schedule ?? defaultSchedule
  let version = 0
  let pending: Record<string, unknown> | null = null
  let cancel: (() => void) | null = null
  let inflight: Promise<void> | null = null
  let status: SyncStatus = 'idle'

  const setStatus = (next: SyncStatus) => {
    status = next
    options.onStatus?.(next)
  }

  async function writeOut(): Promise<void> {
    if (!pending) return
    setStatus('saving')
    let attempts = 0
    while (pending && attempts <= maxRetries) {
      const snapshot: Record<string, unknown> = pending
      attempts += 1
      let result: WorkspaceSaveResult
      try {
        result = await transport.save(snapshot, version)
      } catch {
        setStatus('offline')
        return
      }
      if (result.ok) {
        version = result.version
        if (pending === snapshot) pending = null
        continue
      }
      const merged = mergeWorkspaceState(snapshot, result.latest.state, 'local') as Record<string, unknown>
      version = result.latest.version
      pending = merged
      options.onMerged?.(merged)
    }
    setStatus(pending ? 'dirty' : 'idle')
  }

  function flush(): Promise<void> {
    cancel?.()
    cancel = null
    inflight = (inflight ?? Promise.resolve()).then(writeOut)
    return inflight
  }

  return {
    get status() {
      return status
    },
    get version() {
      return version
    },
    /** 首次载入：服务端为空就把本机状态推上去；否则以服务端为准合并本机。 */
    async init(local: Record<string, unknown>): Promise<Record<string, unknown>> {
      let remote: WorkspaceSnapshot
      try {
        remote = await transport.load()
      } catch {
        setStatus('offline')
        return local
      }
      version = remote.version
      if (remote.version === 0) {
        pending = local
        await flush()
        return local
      }
      const merged = mergeWorkspaceState(local, remote.state, 'remote') as Record<string, unknown>
      if (JSON.stringify(merged) !== JSON.stringify(remote.state)) {
        pending = merged
        await flush()
      }
      return merged
    },
    push(state: Record<string, unknown>) {
      pending = state
      setStatus('dirty')
      cancel?.()
      cancel = schedule(() => {
        cancel = null
        void flush()
      }, debounceMs)
    },
    flush,
  }
}
