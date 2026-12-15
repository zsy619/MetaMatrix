/** 第八轮：只读快捷键、大文档粘贴、目录扫描节奏、弹层焦点。 */

export function pasteVolume(chars: number): 'ok' | 'warn' | 'reject' {
  if (!Number.isFinite(chars) || chars < 200_000) return 'ok'
  if (chars < 1_200_000) return 'warn'
  return 'reject'
}

export function previewShortcutAllowed(input: {
  key: string
  alt: boolean
  shift: boolean
}): boolean {
  const key = input.key.toLowerCase()
  if (!input.alt && !input.shift && (key === 'c' || key === 'a' || key === '/')) return true
  if (input.alt && !input.shift && (key === 'p' || key === 'e' || key === '\\' || key === '|')) {
    return true
  }
  return false
}

/** 正文越长，标题/批注扫描越疏，避免每次击键都序列化整篇 HTML。 */
export function docChromeDelay(nodeSize: number): number {
  if (!Number.isFinite(nodeSize) || nodeSize < 20_000) return 280
  if (nodeSize < 80_000) return 520
  return 900
}

/**
 * 把正文 HTML 交给父级的等待时间。
 * 连续击键会把计时拨回起点，停手后才序列化，避免打字途中 getHTML 卡住这一帧。
 */
export function htmlEmitDelay(nodeSize: number): number {
  if (!Number.isFinite(nodeSize) || nodeSize < 12_000) return 180
  if (nodeSize < 40_000) return 360
  if (nodeSize < 80_000) return 640
  return 1000
}

export function snapshotDue(
  previousSize: number,
  nextSize: number,
  elapsedMs: number,
  minGapMs = 15000,
  minDelta = 80,
): boolean {
  if (previousSize <= 0) return true
  if (nextSize === previousSize && elapsedMs < minGapMs) return false
  if (elapsedMs >= minGapMs) return true
  return Math.abs(nextSize - previousSize) >= minDelta
}

export function topOpenModal(
  flags: Readonly<Record<string, boolean>>,
  order: readonly string[],
): string | null {
  for (const id of order) {
    if (flags[id]) return id
  }
  return null
}

export const DIALOG_FOCUS_SELECTOR =
  'input:not([type="hidden"]):not([disabled]), textarea:not([disabled]), select:not([disabled]), button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'

export function focusDialogRoot(
  root: { querySelector: (selector: string) => unknown } | null,
): boolean {
  const el = root?.querySelector(DIALOG_FOCUS_SELECTOR) as { focus?: () => void } | null
  if (!el || typeof el.focus !== 'function') return false
  el.focus()
  return true
}

let dialogReturnFocus: HTMLElement | null = null

/** 打开弹窗前记住焦点。已经在弹窗里时不覆盖，避免嵌套弹窗把返回点丢掉。 */
export function rememberDialogReturnFocus(): void {
  if (typeof document === 'undefined') return
  const active = document.activeElement
  if (!(active instanceof HTMLElement)) return
  if (active.closest('[role="dialog"]')) return
  dialogReturnFocus = active
}

/** 关闭后回到打开前的控件；控件已不在文档里时走 fallback（通常是编辑器）。 */
export function restoreDialogReturnFocus(fallback?: () => void): void {
  const el = dialogReturnFocus
  dialogReturnFocus = null
  if (el && el.isConnected) {
    el.focus()
    return
  }
  fallback?.()
}

export function resetDialogReturnFocusForTests(): void {
  dialogReturnFocus = null
}

export const RTE_OVERLAY_CLOSE_ORDER = [
  'ask',
  'linkImport',
  'markdownImport',
  'image',
  'video',
  'audio',
  'formula',
  'table',
  'tableOps',
  'note',
  'attach',
  'snippet',
  'xref',
  'readTime',
  'linkCard',
  'wave21',
  'find',
  'link',
  'print',
  'pageSetup',
  'wordCount',
  'shortcuts',
  'blockMenu',
  'notes',
  'history',
] as const
