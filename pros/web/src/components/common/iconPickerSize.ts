/**
 * 图标选择弹窗的统一尺寸。
 *
 * 以文档标题上的「更换图标」为准：宽 420、高 560。
 * 目录树、画布标题、项目列表和项目表单里的选择器都用这一对数字，
 * 避免有的窄、有的矮。
 */
export const ICON_PICKER_WIDTH = 420
export const ICON_PICKER_HEIGHT = 560

/** 视口放得下时恒为 420×560；放不下才收到视口内，各入口仍然同一套算法。 */
export function iconPickerPanelSize(viewportWidth: number, viewportHeight: number): { width: number; height: number } {
  const margin = 24
  return {
    width: Math.min(ICON_PICKER_WIDTH, Math.max(280, viewportWidth - margin)),
    height: Math.min(ICON_PICKER_HEIGHT, Math.max(360, viewportHeight - margin)),
  }
}
