import type { Component } from 'vue'
import type { RteToolbarTool } from '../toolbarToolTypes'

/** 文本整理动作 */
export type TextTidyAction = 'half' | 'full' | 'pangu' | 'squeeze'

type TextTidyToolsDeps = {
  icon: (key: string) => Component | undefined
  runTextMenu: (action: TextTidyAction) => void
}

/** 文本整理工具（整理入口 + 半角 / 全角 / 中英空格 / 收空格）。 */
export function createTextTidyTools(deps: TextTidyToolsDeps): RteToolbarTool[] {
  const icon = deps.icon

  return [
    {
      key: 'textTidy',
      label: '整理',
      title: '半角、全角、空格和按行整理',
      icon: '理',
      iconComp: icon('tidy'),
      kind: 'textTidy',
    },
    {
      key: 'tidyHalf',
      label: '半角',
      title: '把全角字母数字转成半角',
      icon: '半',
      iconComp: icon('halfWidth'),
      run: () => deps.runTextMenu('half'),
    },
    {
      key: 'tidyFull',
      label: '全角',
      title: '把半角字母数字转成全角',
      icon: '全',
      iconComp: icon('fullWidth'),
      run: () => deps.runTextMenu('full'),
    },
    {
      key: 'tidyPangu',
      label: '中英空格',
      title: '汉字和英文数字之间补空格',
      icon: '空',
      iconComp: icon('cjkSpace'),
      run: () => deps.runTextMenu('pangu'),
    },
    {
      key: 'tidySqueeze',
      label: '收空格',
      title: '连续空格收成一个',
      icon: '挤',
      iconComp: icon('squeezeSpace'),
      run: () => deps.runTextMenu('squeeze'),
    },
  ]
}
