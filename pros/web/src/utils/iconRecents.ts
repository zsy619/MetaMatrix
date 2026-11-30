/**
 * 最近使用的图标（仅存本地，不上传服务器）。
 *
 * 图标选择器打开时把最近选过的图标顶到第一个分组，省去每次在
 * 3000+ 图标里翻找「上次用的那个」。
 */

const STORAGE_KEY = 'mm.icon-picker.recents'
const MAX_RECENTS = 24

/** localStorage 的最小接口，便于测试注入。 */
export interface IconRecentsStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

/** 默认存储：浏览器环境用 localStorage，其它环境（SSR / 测试）返回 null。 */
function defaultStorage(): IconRecentsStorage | null {
  try {
    const storage = globalThis.localStorage
    return storage ?? null
  } catch {
    return null
  }
}

/** 读取最近使用列表（最新在前）。 */
export function readIconRecents(storage: IconRecentsStorage | null = defaultStorage()): string[] {
  if (!storage) return []
  try {
    const raw = storage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((value): value is string => typeof value === 'string' && value.length > 0)
      .slice(0, MAX_RECENTS)
  } catch {
    return []
  }
}

/**
 * 记一次使用：去重后置顶，超过上限丢弃最旧的。
 *
 * @returns 更新后的列表（最新在前）
 */
export function pushIconRecent(
  char: string,
  storage: IconRecentsStorage | null = defaultStorage(),
): string[] {
  const current = readIconRecents(storage)
  if (!char) return current
  const next = [char, ...current.filter((value) => value !== char)].slice(0, MAX_RECENTS)
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(next))
  } catch {
    /* 隐私模式 / 配额满：忽略，最近使用只是便利功能 */
  }
  return next
}

/** 清空最近使用。 */
export function clearIconRecents(
  storage: IconRecentsStorage | null = defaultStorage(),
): string[] {
  try {
    storage?.removeItem(STORAGE_KEY)
  } catch {
    /* 同上 */
  }
  return []
}

/** 存储键（测试与清理用）。 */
export const ICON_RECENTS_KEY = STORAGE_KEY
