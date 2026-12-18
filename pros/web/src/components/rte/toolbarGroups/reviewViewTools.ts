import type { Component } from 'vue'
import type { RteToolbarTool } from '../toolbarToolTypes'

type ReviewViewToolsDeps = {
  icon: (key: string) => Component | undefined
  /** 水印是否已开启 */
  watermarkOn: () => boolean
  /** 字数统计面板是否已打开 */
  wordStatsOpen: () => boolean
  /** 大纲面板是否已打开 */
  outlineOpen: () => boolean
  /** 快捷键面板是否已打开 */
  shortcutsOpen: () => boolean
  /** 是否处于全屏沉浸编辑 */
  immersiveFullscreen: () => boolean
  runDeepOptimize: () => void
  applyGlossaryLinks: () => void
  runHeadingHierarchyCheck: () => void
  runDeadLinkCheck: () => void
  openGovern: (panel: 'watermark' | 'outbound' | 'audit' | 'ai') => void
  openReadTimeDialog: () => void
  toggleImmersiveFullscreen: () => void
  openSnippetDialog: () => void
  toggleOutlinePanel: () => void
  toggleShortcutsPanel: () => void
}

/** 审阅 / 视图类工具（一键整理、术语链接、检查、水印、外链、审计、改写、阅读时长等）。 */
export function createReviewViewTools(deps: ReviewViewToolsDeps): RteToolbarTool[] {
  const icon = deps.icon

  return [
    {
      key: 'deepOptimize',
      label: '一键整理',
      title: '一键整理标题、空段、空格、标点、间距和题注，并列出仍要处理的项',
      icon: '✦',
      iconComp: icon('deepOptimize'),
      run: deps.runDeepOptimize,
    },
    {
      key: 'glossaryLink',
      label: '术语链接',
      title: '把定义列表里的术语，在后文第一次出现时加上链接',
      icon: '术',
      iconComp: icon('link'),
      run: deps.applyGlossaryLinks,
    },
    {
      key: 'headingCheck',
      label: '标题检查',
      title: '检查标题是否跳级或为空',
      icon: 'H✓',
      iconComp: icon('outline'),
      run: deps.runHeadingHierarchyCheck,
    },
    {
      key: 'linkCheck',
      label: '链接检查',
      title: '检查打不开或空着的链接',
      icon: '🔗✓',
      iconComp: icon('link'),
      run: deps.runDeadLinkCheck,
    },
    {
      key: 'watermark',
      label: '水印',
      title: deps.watermarkOn() ? '水印已开启，点此修改' : '给文档加水印',
      icon: '印',
      iconComp: icon('note'),
      active: () => deps.watermarkOn(),
      run: () => deps.openGovern('watermark'),
    },
    {
      key: 'outbound',
      label: '外链',
      title: '设置打开外链前是否先确认',
      icon: '外',
      iconComp: icon('link'),
      run: () => deps.openGovern('outbound'),
    },
    {
      key: 'audit',
      label: '审计',
      title: '查看这篇文档的操作记录',
      icon: '录',
      iconComp: icon('wordStats'),
      run: () => deps.openGovern('audit'),
    },
    {
      key: 'inlineAi',
      label: '改写',
      title: 'AI 改写：优先走模型，未配置模型时用本地规则',
      icon: 'AI',
      iconComp: icon('highlight'),
      run: () => deps.openGovern('ai'),
    },
    {
      key: 'readTime',
      label: '阅读时长',
      title: '阅读时长估算',
      icon: '⌛',
      iconComp: icon('wordStats'),
      run: deps.openReadTimeDialog,
    },
    {
      key: 'immersive',
      label: '全屏',
      title: deps.immersiveFullscreen() ? '已是全屏，按 Esc 退出' : '全屏编辑，按 Esc 退出',
      icon: '⛶',
      iconComp: icon('outline'),
      active: () => deps.immersiveFullscreen(),
      run: deps.toggleImmersiveFullscreen,
    },
    {
      key: 'snippets',
      label: '片段',
      title: '插入保存过的文字片段',
      icon: '✂',
      iconComp: icon('note'),
      run: deps.openSnippetDialog,
    },
    {
      key: 'wordStats',
      label: '字数',
      title: deps.wordStatsOpen() ? '字数统计已打开' : '查看字数和阅读时长',
      icon: '∑',
      iconComp: icon('wordStats'),
      kind: 'wordStats',
      active: () => deps.wordStatsOpen(),
    },
    {
      key: 'outline',
      label: '大纲',
      title: deps.outlineOpen() ? '大纲已打开，再点一次收起' : '按标题浏览文档',
      icon: '☰',
      iconComp: icon('outline'),
      active: () => deps.outlineOpen(),
      run: deps.toggleOutlinePanel,
    },
    {
      key: 'shortcuts',
      label: '快捷键',
      title: '查看全部快捷键',
      icon: '⌨',
      iconComp: icon('shortcuts'),
      kind: 'shortcuts',
      active: () => deps.shortcutsOpen(),
      run: deps.toggleShortcutsPanel,
    },
  ]
}
