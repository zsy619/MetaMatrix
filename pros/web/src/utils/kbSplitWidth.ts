/**
 * 分屏（清单 004）左栏宽度记忆。
 *
 * 与左侧目录树面板宽度（kbPanelWidth.ts）是两套独立记忆：
 * 一个管「目录树占多宽」，一个管「分屏时对照文档占多宽」。
 *
 * 单位是**像素** —— el-splitter 的 `size` 传数字时按像素解释，
 * 只有带 "%" 后缀才是百分比（见 element-plus 的 useSize 实现）。
 */

export const KB_SPLIT_PANEL_KEY = 'metamatrix:kb:split-panel-width'
export const KB_SPLIT_PANEL_DEFAULT = 560
export const KB_SPLIT_PANEL_MIN = 320

/** 上限：不设死上限，由容器的 min 约束兜底；这里只保证下限与合法值。 */
export function clampKbSplitWidth(value: unknown): number {
  // null / '' / undefined 都会被 Number() 转成 0（是有限数），
  // 那会被当成「想要 0 宽」而抬到下限，而不是「没给值」。
  // 这里先排掉非数值的空输入。
  if (value == null || value === '') return KB_SPLIT_PANEL_DEFAULT
  const num = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(num)) return KB_SPLIT_PANEL_DEFAULT
  return Math.max(KB_SPLIT_PANEL_MIN, Math.round(num))
}

/** 读取上次记住的分屏宽度；没有记录或记录损坏时返回默认宽度。 */
export function readKbSplitWidth(): number {
  try {
    const raw = window.localStorage.getItem(KB_SPLIT_PANEL_KEY)
    if (!raw) return KB_SPLIT_PANEL_DEFAULT
    const num = Number(raw)
    if (!Number.isFinite(num)) return KB_SPLIT_PANEL_DEFAULT
    return clampKbSplitWidth(num)
  } catch {
    return KB_SPLIT_PANEL_DEFAULT
  }
}

/** 记住新的分屏宽度。 */
export function writeKbSplitWidth(value: number): void {
  try {
    window.localStorage.setItem(KB_SPLIT_PANEL_KEY, String(clampKbSplitWidth(value)))
  } catch {
    // 隐私模式 / 配额满时忽略：宽度记忆只是体验优化
  }
}
