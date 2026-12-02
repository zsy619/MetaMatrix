/**
 * 快捷键映射（清单 #2）。
 *
 * 现状：编辑器里有一块「快捷键说明」，只读。
 * 问题：不同平台习惯不同（⌘ vs Ctrl、Home vs Fn+←），
 * 说明写得再全也替代不了「我想自己改」。
 *
 * 这里把键位抽成数据：默认键位表 + 用户覆盖表，
 * 覆盖存在 localStorage（纯配置，不是鉴权数据），并提供冲突检测。
 */

export type RteShortcut = string

export type RteKeymapEntry = {
  commandId: string
  title: string
  /** 默认键位，形如 'Mod-k'。 */
  defaultShortcut: RteShortcut
  /**
   * 内置键位：由编辑器自己的 keymap 处理（⌘B 加粗之类）。
   * 内置键位**只展示、不可改** —— 改它要动 ProseMirror keymap，不在本面板能力范围内。
   */
  builtin?: boolean
}

export type RteShortcutConflict = {
  shortcut: RteShortcut
  commandIds: string[]
}

const STORAGE_KEY = 'metamatrix:rte:keymap'

/** 规范化事件对象，只取判定需要的字段（便于单测构造）。 */
export type RteKeyEvent = {
  key: string
  metaKey?: boolean
  ctrlKey?: boolean
  shiftKey?: boolean
  altKey?: boolean
}

/**
 * 解析快捷键串：'Mod-Shift-7' → { key: '7', mod: true, shift: true, alt: false }。
 *
 * 'Mod' 是平台无关写法：在 macOS 上映射 ⌘，其它平台映射 Ctrl。
 * 统一用 Mod 描述，才能让同一张键位表在两套系统上都成立。
 */
export function parseShortcut(shortcut: string): {
  key: string
  mod: boolean
  shift: boolean
  alt: boolean
} | null {
  if (!shortcut) return null
  const parts = shortcut
    .split('-')
    .map((part) => part.trim())
    .filter(Boolean)
  if (!parts.length) return null
  let mod = false
  let shift = false
  let alt = false
  let key = ''
  for (const part of parts) {
    const lower = part.toLowerCase()
    if (lower === 'mod' || lower === 'cmd' || lower === 'ctrl') mod = true
    else if (lower === 'shift') shift = true
    else if (lower === 'alt' || lower === 'option') alt = true
    else key = part
  }
  if (!key) return null
  return { key: key.toLowerCase(), mod, shift, alt }
}

/** 事件是否命中该快捷键。 */
export function shortcutMatches(event: RteKeyEvent, shortcut: string, isMac = false): boolean {
  const parsed = parseShortcut(shortcut)
  if (!parsed) return false
  const modPressed = isMac ? !!event.metaKey : !!event.ctrlKey
  const otherMod = isMac ? !!event.ctrlKey : !!event.metaKey
  // Mod 必须精确落在当前平台的修饰键上：macOS 上按 Ctrl 不算 Mod-K。
  if (parsed.mod !== modPressed) return false
  if (otherMod) return false
  if (parsed.shift !== !!event.shiftKey) return false
  if (parsed.alt !== !!event.altKey) return false
  return event.key.toLowerCase() === parsed.key
}

/** 把键盘事件描述成快捷键串（用于「按下新键位」的录制）。 */
export function shortcutFromEvent(event: RteKeyEvent, isMac = false): string {
  const parts: string[] = []
  if (isMac ? event.metaKey : event.ctrlKey) parts.push('Mod')
  if (isMac && event.ctrlKey) parts.push('Ctrl')
  if (!isMac && event.metaKey) parts.push('Meta')
  if (event.altKey) parts.push('Alt')
  if (event.shiftKey) parts.push('Shift')
  const key = event.key === ' ' ? 'Space' : event.key
  if (key) parts.push(key)
  return parts.join('-')
}

/** 读取用户覆盖表；损坏的 JSON 直接当空表，不让编辑器起不来。 */
export function readOverrides(): Record<string, RteShortcut> {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const out: Record<string, RteShortcut> = {}
    for (const [key, value] of Object.entries(parsed)) {
      // 空串是合法值：表示「该命令禁用快捷键」，不能被当成脏数据丢掉。
      if (typeof value === 'string') out[key] = value
    }
    return out
  } catch {
    return {}
  }
}

export function writeOverrides(overrides: Record<string, RteShortcut>): void {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(overrides))
  } catch {
    // 隐私模式或配额满时写不进去：快捷键自定义失败不应影响编辑。
  }
}

/**
 * 求某命令的最终键位：用户覆盖优先，其次默认。
 * 用户把键位清空（空串）表示「禁用该快捷键」。
 */
export function resolveShortcut(
  commandId: string,
  entries: RteKeymapEntry[],
  overrides: Record<string, RteShortcut> = readOverrides(),
): RteShortcut | '' {
  if (Object.prototype.hasOwnProperty.call(overrides, commandId)) {
    return overrides[commandId]
  }
  return entries.find((entry) => entry.commandId === commandId)?.defaultShortcut ?? ''
}

/** 生成完整键位表（命令 id → 快捷键）。 */
export function buildKeymap(
  entries: RteKeymapEntry[],
  overrides: Record<string, RteShortcut> = readOverrides(),
): Record<string, RteShortcut> {
  const map: Record<string, RteShortcut> = {}
  for (const entry of entries) {
    map[entry.commandId] = resolveShortcut(entry.commandId, entries, overrides)
  }
  return map
}

/**
 * 冲突检测：两个命令抢同一个键位就是冲突。
 * 空键位（禁用）不算冲突。
 */
export function detectConflicts(
  entries: RteKeymapEntry[],
  overrides: Record<string, RteShortcut> = readOverrides(),
): RteShortcutConflict[] {
  const groups = new Map<string, string[]>()
  for (const entry of entries) {
    const shortcut = resolveShortcut(entry.commandId, entries, overrides)
    if (!shortcut) continue
    const normalized = parseShortcut(shortcut)
    if (!normalized) continue
    const key = `${normalized.mod ? 'mod+' : ''}${normalized.shift ? 'shift+' : ''}${
      normalized.alt ? 'alt+' : ''
    }${normalized.key}`
    const list = groups.get(key) ?? []
    list.push(entry.commandId)
    groups.set(key, list)
  }
  return [...groups.entries()]
    .filter(([, ids]) => ids.length > 1)
    .map(([shortcut, commandIds]) => ({ shortcut, commandIds }))
}

/** 设置一条覆盖；传空串表示禁用该命令的快捷键。 */
export function setOverride(commandId: string, shortcut: RteShortcut): Record<string, RteShortcut> {
  const overrides = readOverrides()
  // 空串 = 禁用该命令的快捷键（要保留在表里，不能删）。
  overrides[commandId] = shortcut
  writeOverrides(overrides)
  return overrides
}

/** 恢复某条命令的默认键位。 */
export function resetOverride(commandId: string): Record<string, RteShortcut> {
  const overrides = readOverrides()
  delete overrides[commandId]
  writeOverrides(overrides)
  return overrides
}

/** 恢复全部默认键位。 */
export function resetAllOverrides(): Record<string, RteShortcut> {
  writeOverrides({})
  return {}
}
