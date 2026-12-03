/**
 * 知识库左侧面板宽度记忆。
 *
 * 用户拖动分隔条调整宽度后，下次进入或刷新页面要回到同一位置，
 * 因此宽度落在本机 localStorage（纯 UI 偏好，不涉及任何鉴权信息）。
 */

export const KB_LEFT_PANEL_KEY = 'metamatrix:kb:left-panel-width'
export const KB_LEFT_PANEL_DEFAULT = 280
export const KB_LEFT_PANEL_MIN = 200
export const KB_LEFT_PANEL_MAX = 520

/** 把任意输入夹到合法宽度区间；非法值回落到默认宽度。 */
export function clampKbPanelWidth(value: unknown): number {
  const num = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(num)) return KB_LEFT_PANEL_DEFAULT
  return Math.min(KB_LEFT_PANEL_MAX, Math.max(KB_LEFT_PANEL_MIN, Math.round(num)))
}

/** 读取上次记住的宽度；没有记录或记录损坏时返回默认宽度。 */
export function readKbPanelWidth(): number {
  try {
    const raw = window.localStorage.getItem(KB_LEFT_PANEL_KEY)
    if (!raw) return KB_LEFT_PANEL_DEFAULT
    const num = Number(raw)
    if (!Number.isFinite(num)) return KB_LEFT_PANEL_DEFAULT
    return clampKbPanelWidth(num)
  } catch {
    return KB_LEFT_PANEL_DEFAULT
  }
}

/** 记住新的宽度（拖动结束或拖动过程中调用皆可）。 */
export function writeKbPanelWidth(value: number): void {
  try {
    window.localStorage.setItem(KB_LEFT_PANEL_KEY, String(clampKbPanelWidth(value)))
  } catch {
    // 隐私模式 / 配额满时忽略：宽度记忆只是体验优化，不应影响功能
  }
}
