import type { Component } from 'vue'
import type { RteToolbarTool } from '../toolbarToolTypes'

type FontColorToolbarToolsDeps = {
  icon: (key: string) => Component | undefined
  isActive: (name: string) => boolean
  currentFontSize: () => string
  currentFontFamily: () => string
  currentLineHeight: () => string
}

/** 字体、颜色与高亮工具定义；菜单交互状态仍由编辑器根组件管理。 */
export function createFontColorToolbarTools(deps: FontColorToolbarToolsDeps): RteToolbarTool[] {
  const icon = deps.icon
  return [
    {
      key: 'highlight',
      label: '高亮',
      title: '高亮颜色，再点一次可取消',
      icon: '🖍',
      iconComp: icon('highlight'),
      kind: 'highlight',
      active: () => deps.isActive('highlight'),
    },
    { key: 'color', label: '颜色', title: '设置文字颜色', icon: 'A', iconComp: icon('color'), kind: 'color' },
    {
      key: 'fontSize',
      label: '字号',
      title: '设置字号，如小四、12 磅',
      icon: 'Aa',
      iconComp: icon('fontSize'),
      kind: 'fontSize',
      active: () => !!deps.currentFontSize(),
    },
    {
      key: 'fontFamily',
      label: '字体',
      title: '设置字体，如宋体、黑体',
      icon: 'F',
      iconComp: icon('fontFamily'),
      kind: 'fontFamily',
      active: () => !!deps.currentFontFamily(),
    },
    {
      key: 'lineHeight',
      label: '行距',
      title: '设置行距，如 1.5 倍',
      icon: '↕',
      iconComp: icon('lineHeight'),
      kind: 'lineHeight',
      active: () => !!deps.currentLineHeight(),
    },
  ]
}
