import type { Component } from 'vue'
import type { RteToolbarTool } from '../toolbarToolTypes'

type PagePrintToolsDeps = {
  icon: (key: string) => Component | undefined
  openPageSetup: () => void
  openPrintPreview: () => Promise<void>
  paperGuideVisible: () => boolean
  togglePaperGuide: () => void
  editorBorderOpen: () => boolean
  printLinkUrls: () => boolean
  togglePrintLinkUrls: () => void
  insertPageBreak: () => void
}

/** 页面与打印工具（纸张、参考线、边框、分页、分栏）；状态与动作由编辑器根组件注入。 */
export function createPagePrintTools(deps: PagePrintToolsDeps): RteToolbarTool[] {
  const icon = deps.icon

  return [
    { key: 'pageSetup', label: '页面', title: '纸张、页边距、页眉页脚', icon: '纸', iconComp: icon('pageBreak'), run: deps.openPageSetup },
    { key: 'printPreview', label: '打印预览', title: '按当前纸张看打印效果', icon: '看', iconComp: icon('print'), run: () => void deps.openPrintPreview() },
    {
      key: 'paperGuide',
      label: '参考线',
      title: deps.paperGuideVisible() ? '纸张参考线已显示，再点一次关闭' : '在编辑区显示纸张边界',
      icon: '框',
      iconComp: icon('guide'),
      run: deps.togglePaperGuide,
      active: () => deps.paperGuideVisible(),
    },
    {
      key: 'editorBorder',
      label: '边框',
      title: '设置纸张正文虚线框：线型、粗细和颜色。记在本机，所有编辑器共用',
      icon: '框',
      iconComp: icon('guide'),
      kind: 'editorBorder',
      active: () => deps.editorBorderOpen(),
    },
    {
      key: 'printUrls',
      label: '印出链接',
      title: deps.printLinkUrls() ? '打印时会印出网址，再点一次关闭' : '打印时在链接后面印出网址',
      icon: '链',
      iconComp: icon('printLink'),
      run: deps.togglePrintLinkUrls,
      active: () => deps.printLinkUrls(),
    },
    {
      key: 'pageBreak',
      label: '分页符',
      title: '插入分页符，打印和导出 PDF 时从这里换页',
      icon: '=======',
      iconComp: icon('pageBreak'),
      run: deps.insertPageBreak,
    },
    { key: 'columns', label: '分栏', title: '把内容分成 2 到 6 栏', icon: '▥', iconComp: icon('columns'), kind: 'columns' },
  ]
}
