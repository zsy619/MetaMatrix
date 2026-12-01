/**
 * 本机草稿：保存失败、断网或标签页被关掉时，正文还留在 IndexedDB 里，下次打开能找回。
 * 存储适配器可注入（单测用内存实现；浏览器无 IndexedDB 时退回 localStorage）。
 */

export type RteDraft = {
  html: string
  /** 开始写这份草稿时服务端的 saveVersion，用来判断服务端之后有没有被别人改过。 */
  baseVersion: number
  at: number
}

export type DraftAdapter = {
  get: (key: string) => Promise<RteDraft | undefined>
  put: (key: string, draft: RteDraft) => Promise<void>
  del: (key: string) => Promise<void>
}

export function memoryDraftAdapter(): DraftAdapter & { size: () => number } {
  const map = new Map<string, RteDraft>()
  return {
    get: async (k) => map.get(k),
    put: async (k, d) => {
      map.set(k, d)
    },
    del: async (k) => {
      map.delete(k)
    },
    size: () => map.size,
  }
}

const DB_NAME = 'mm-rte-drafts'
const STORE = 'drafts'

function idbRequest<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export function indexedDbDraftAdapter(factory: IDBFactory): DraftAdapter {
  let opened: Promise<IDBDatabase> | null = null
  const open = () =>
    (opened ??= new Promise<IDBDatabase>((resolve, reject) => {
      const req = factory.open(DB_NAME, 1)
      req.onupgradeneeded = () => req.result.createObjectStore(STORE)
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    }))
  const store = async (mode: IDBTransactionMode) => (await open()).transaction(STORE, mode).objectStore(STORE)
  return {
    get: async (k) => (await idbRequest((await store('readonly')).get(k))) as RteDraft | undefined,
    put: async (k, d) => {
      await idbRequest((await store('readwrite')).put(d, k))
    },
    del: async (k) => {
      await idbRequest((await store('readwrite')).delete(k))
    },
  }
}

export function localStorageDraftAdapter(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>): DraftAdapter {
  const name = (k: string) => `${DB_NAME}:${k}`
  return {
    get: async (k) => {
      try {
        const raw = storage.getItem(name(k))
        return raw ? (JSON.parse(raw) as RteDraft) : undefined
      } catch {
        return undefined
      }
    },
    put: async (k, d) => {
      try {
        storage.setItem(name(k), JSON.stringify(d))
      } catch {
        /* 配额满时放弃草稿，不影响正常编辑 */
      }
    },
    del: async (k) => storage.removeItem(name(k)),
  }
}

export function defaultDraftAdapter(): DraftAdapter {
  if (typeof indexedDB !== 'undefined') return indexedDbDraftAdapter(indexedDB)
  if (typeof localStorage !== 'undefined') return localStorageDraftAdapter(localStorage)
  return memoryDraftAdapter()
}

const normalize = (html: string) => html.replace(/\s+/g, ' ').replace(/>\s+</g, '><').trim()

export type DraftVerdict = 'none' | 'restore' | 'stale'

/**
 * 判断打开文档时要不要提示恢复：
 * - 没有草稿或与服务端内容相同：none；
 * - 服务端版本没变、草稿内容不同：restore；
 * - 服务端之后又有人保存过：stale（直接丢弃，避免用旧草稿覆盖新内容）。
 */
export function evaluateDraft(
  draft: RteDraft | undefined,
  server: { html: string; saveVersion: number },
): DraftVerdict {
  if (!draft) return 'none'
  if (draft.baseVersion !== server.saveVersion) return 'stale'
  return normalize(draft.html) === normalize(server.html) ? 'none' : 'restore'
}

export function createDraftKeeper(
  adapter: DraftAdapter,
  options: {
    debounceMs?: number
    now?: () => number
    schedule?: (fn: () => void, ms: number) => () => void
  } = {},
) {
  const debounceMs = options.debounceMs ?? 1500
  const now = options.now ?? Date.now
  const schedule =
    options.schedule ??
    ((fn: () => void, ms: number) => {
      const id = setTimeout(fn, ms)
      return () => clearTimeout(id)
    })
  const cancels = new Map<string, () => void>()
  const latest = new Map<string, RteDraft>()

  async function writeNow(key: string) {
    cancels.get(key)?.()
    cancels.delete(key)
    const draft = latest.get(key)
    if (!draft) return
    latest.delete(key)
    await adapter.put(key, draft)
  }

  return {
    queue(key: string, html: string, baseVersion: number) {
      latest.set(key, { html, baseVersion, at: now() })
      cancels.get(key)?.()
      cancels.set(
        key,
        schedule(() => {
          cancels.delete(key)
          void writeNow(key)
        }, debounceMs),
      )
    },
    flush: writeNow,
    read: (key: string) => adapter.get(key),
    async clear(key: string) {
      cancels.get(key)?.()
      cancels.delete(key)
      latest.delete(key)
      await adapter.del(key)
    },
  }
}
