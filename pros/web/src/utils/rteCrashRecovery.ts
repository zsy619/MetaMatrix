/**
 * 088 · 崩溃自动恢复：未保存正文的本地暂存。
 *
 * 场景：用户改完文档还没保存就刷新 / 崩了 / 关了标签页，正文丢失。
 * 这里把未保存的 HTML 暂存在 localStorage（**只存正文内容，不是鉴权数据**），
 * 下次打开同一篇文档时检测到残留就提示「恢复上次未保存的内容」，用户可恢复也可丢弃。
 *
 * 约束：
 * - 只在本地存，不上传服务器；服务端存的仍然是最后一次成功保存的版本；
 * - 超过保留期（默认 24 小时）的残留视为过期，直接忽略并清理；
 * - 单条正文有长度上限，超长时截断，避免撑爆 localStorage 配额；
 * - 任何存储异常（隐私模式、配额满、JSON 损坏）都降级为「没有残留」，绝不抛错。
 */

/** 暂存键（localStorage）。 */
export const UNSAVED_DRAFTS_KEY = 'mm.rte.unsaved-drafts'

/** 默认保留时长：24 小时。 */
export const DEFAULT_UNSAVED_MAX_AGE_MS = 24 * 60 * 60 * 1000

/** 单条正文最大长度（字符），超出部分截断。 */
export const DEFAULT_UNSAVED_MAX_LENGTH = 1_500_000

/** 一条未保存草稿。 */
export interface UnsavedDraft {
  /** 文档 id */
  docId: string
  /** 未保存的正文 HTML */
  html: string
  /** 暂存时间戳（毫秒） */
  savedAt: number
}

/** localStorage 的最小接口，便于测试注入。 */
export interface DraftStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export interface UnsavedOptions {
  /** 注入的存储，默认 localStorage */
  storage?: DraftStorage | null
  /** 注入的时钟，默认 Date.now */
  now?: () => number
  /** 保留时长（毫秒），默认 24 小时；传 0 表示不过期 */
  maxAgeMs?: number
  /** 单条正文长度上限 */
  maxLength?: number
}

type DraftMap = Record<string, UnsavedDraft>

function defaultStorage(): DraftStorage | null {
  try {
    const storage = globalThis.localStorage
    return storage ?? null
  } catch {
    return null
  }
}

function resolveStorage(options: UnsavedOptions): DraftStorage | null {
  if ('storage' in options) return options.storage ?? null
  return defaultStorage()
}

function resolveNow(options: UnsavedOptions): () => number {
  return options.now ?? (() => Date.now())
}

function readAll(storage: DraftStorage | null): DraftMap {
  if (!storage) return {}
  try {
    const raw = storage.getItem(UNSAVED_DRAFTS_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const map: DraftMap = {}
    const entries = Object.entries(parsed as Record<string, unknown>)
    for (const [key, value] of entries) {
      const draft = value as Partial<UnsavedDraft>
      if (!draft || typeof draft.html !== 'string') continue
      map[key] = {
        docId: typeof draft.docId === 'string' ? draft.docId : key,
        html: draft.html,
        savedAt: typeof draft.savedAt === 'number' ? draft.savedAt : 0,
      }
    }
    return map
  } catch {
    // 存储内容损坏：当作没有残留，不让编辑器因草稿读取失败而打不开。
    return {}
  }
}

function writeAll(storage: DraftStorage | null, map: DraftMap): boolean {
  if (!storage) return false
  try {
    storage.setItem(UNSAVED_DRAFTS_KEY, JSON.stringify(map))
    return true
  } catch {
    // 配额满或隐私模式：放弃暂存，不影响正常保存。
    return false
  }
}

function isExpired(draft: UnsavedDraft, now: number, maxAgeMs: number): boolean {
  if (maxAgeMs <= 0) return false
  if (!draft.savedAt) return true
  return now - draft.savedAt > maxAgeMs
}

/**
 * 暂存一份未保存的正文。
 *
 * @returns 实际写入的草稿（超长会被截断）；没有存储环境时返回 null
 */
export function stashUnsaved(
  docId: string,
  html: string,
  options: UnsavedOptions = {},
): UnsavedDraft | null {
  const storage = resolveStorage(options)
  if (!storage || !docId) return null
  const now = resolveNow(options)()
  const maxLength = Math.max(1, options.maxLength ?? DEFAULT_UNSAVED_MAX_LENGTH)
  const draft: UnsavedDraft = {
    docId,
    html: html.length > maxLength ? html.slice(0, maxLength) : html,
    savedAt: now,
  }
  const map = readAll(storage)
  map[docId] = draft
  if (!writeAll(storage, map)) return null
  return draft
}

/**
 * 读取某篇文档的未保存草稿（**不删除**）。
 *
 * 用于「检测到残留 → 提示恢复」。恢复成功后请调用 consumeUnsaved，
 * 用户选择丢弃请调用 clearUnsaved。
 */
export function takeUnsaved(docId: string, options: UnsavedOptions = {}): UnsavedDraft | null {
  const storage = resolveStorage(options)
  if (!storage || !docId) return null
  const now = resolveNow(options)()
  const maxAgeMs = options.maxAgeMs ?? DEFAULT_UNSAVED_MAX_AGE_MS
  const map = readAll(storage)
  const draft = map[docId]
  if (!draft) return null
  if (isExpired(draft, now, maxAgeMs)) {
    // 过期残留：顺手清掉，避免每次打开都看到过期提示。
    delete map[docId]
    writeAll(storage, map)
    return null
  }
  return draft
}

/**
 * 取出并删除草稿（恢复成功后调用，避免同一份内容反复提示）。
 */
export function consumeUnsaved(docId: string, options: UnsavedOptions = {}): UnsavedDraft | null {
  const draft = takeUnsaved(docId, options)
  if (draft) clearUnsaved(docId, options)
  return draft
}

/**
 * 丢弃草稿（用户点「放弃」时调用）。
 */
export function clearUnsaved(docId: string, options: UnsavedOptions = {}): void {
  const storage = resolveStorage(options)
  if (!storage || !docId) return
  const map = readAll(storage)
  if (!(docId in map)) return
  delete map[docId]
  writeAll(storage, map)
}

/**
 * 列出全部未过期草稿（用于「恢复中心」这类入口）。
 */
export function listUnsaved(options: UnsavedOptions = {}): UnsavedDraft[] {
  const storage = resolveStorage(options)
  if (!storage) return []
  const now = resolveNow(options)()
  const maxAgeMs = options.maxAgeMs ?? DEFAULT_UNSAVED_MAX_AGE_MS
  return Object.values(readAll(storage))
    .filter((draft) => !isExpired(draft, now, maxAgeMs))
    .sort((a, b) => b.savedAt - a.savedAt)
}
