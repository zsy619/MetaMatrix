/** 输入法还在组字时，快捷键不应吃掉未上屏的字。 */
export function shortcutBlockedByIme(event: { isComposing?: boolean; keyCode?: number }): boolean {
  return event.isComposing === true || event.keyCode === 229
}
