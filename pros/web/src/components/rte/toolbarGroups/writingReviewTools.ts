import type { Component } from 'vue'
import type { RteToolbarTool } from '../toolbarToolTypes'

type WritingReviewToolsDeps = {
  icon: (key: string) => Component | undefined
  isActive: (name: string) => boolean
  /** 脚注面板是否已打开 */
  footnotePanelOpen: () => boolean
  /** 敏感词检查是否开启 */
  sensitiveOn: () => boolean
  /** 修订标记是否开启 */
  revisionOn: () => boolean
  /** 是否处于建议模式 */
  suggesting: () => boolean
  /** 当前待处理修订数量（决定「接受 / 拒绝」是否可用） */
  suggestionCount: () => number
  /** 编辑器缩放倍率（决定缩放菜单标题） */
  editorZoom: () => number
  /** 缩放菜单标题（随倍率变化） */
  zoomTitle: () => string
  /** 是否处于专注模式 */
  focusMode: () => boolean
  /** 是否启用暗色编辑区 */
  darkEditor: () => boolean
  /** 是否显示纸张参考线 */
  paperGuide: () => boolean
  /** 标题自动编号是否开启 */
  headingAutoNumber: () => boolean
  /** 段落样式菜单是否打开 */
  paraStyleOpen: () => boolean
  /** 编号样式菜单是否打开 */
  listStyleOpen: () => boolean
  toggleEmphasisDot: () => void
  copyAsMarkdown: () => void
  showCjkTypographyTip: () => void
  insertToggleBlock: () => void
  insertAudio: () => void
  insertLinkCardBlock: () => void
  insertFootnoteAtCursor: () => void
  openFootnotePanel: () => void
  doRenumberCaptions: () => void
  insertQrCode: () => void
  speakSelection: () => void
  stopSpeaking: () => void
  toggleSensitiveCheck: () => void
  toggleRevisionHighlight: () => void
  resetRevisionBaseline: () => void
  toggleSuggesting: () => void
  acceptAllSuggestions: () => void
  rejectAllSuggestions: () => void
  toggleHeadingAutoNumber: () => void
  insertAutoRuby: () => void
  insertRubyAnnotation: () => Promise<void>
  insertTimelineBlock: () => void
  addTimelineNode: () => void
  deleteTimelineNode: () => void
  insertStatusChipBlock: () => Promise<void>
  insertProgressBarBlock: () => Promise<void>
  insertTabsBlockAtCursor: () => Promise<void>
  /** 流程图模板（id / label） */
  mermaidTemplates: ReadonlyArray<{ id: string; label: string }>
  insertMermaidAtCursor: (id: string) => void
  insertDiagramAtCursor: () => void
  insertQueryAtCursor: () => void
  openXrefDialog: () => void
  insertMentionFromToolbar: () => void
  openCrossDoc: () => void
  openMentionPermission: () => void
}

/**
 * 书写 / 结构 / 审阅 / 视图类工具。
 * 这一段工具最多，逐条写在根组件里会淹没其它逻辑，故整体搬到这里。
 */
export function createWritingReviewTools(deps: WritingReviewToolsDeps): RteToolbarTool[] {
  const icon = deps.icon

  return [
    {
      key: 'caseTransform',
      label: '大小写',
      title: '大小写、整理、揭晓、首字下沉',
      icon: 'Aa',
      iconComp: icon('fontSize'),
      kind: 'caseTransform',
    },
    {
      key: 'emphasisDot',
      label: '着重号',
      title: '给选中的汉字加着重号',
      icon: '••',
      iconComp: icon('highlight'),
      active: () => deps.isActive('emphasisDot'),
      run: deps.toggleEmphasisDot,
    },
    {
      key: 'copyMd',
      label: 'Markdown',
      title: '把正文复制成 Markdown',
      icon: 'MD',
      iconComp: icon('exportText'),
      run: deps.copyAsMarkdown,
    },
    {
      key: 'cjkTip',
      label: '禁则',
      title: '中文标点不要出现在行首或行尾',
      icon: '禁',
      iconComp: icon('note'),
      run: deps.showCjkTypographyTip,
    },
    {
      key: 'toggleBlock',
      label: '折叠',
      title: '插入折叠块',
      icon: '▸',
      iconComp: icon('outline'),
      run: deps.insertToggleBlock,
    },
    {
      key: 'audio',
      label: '音频',
      title: '插入可播放的音频',
      icon: '♪',
      iconComp: icon('audio'),
      run: deps.insertAudio,
    },
    {
      key: 'linkCard',
      label: '网页卡',
      title: '把链接做成一张卡片',
      icon: '⧉',
      iconComp: icon('link'),
      run: deps.insertLinkCardBlock,
    },
    {
      key: 'footnote',
      label: '脚注',
      title: '插入脚注，或打开脚注列表',
      icon: '[n]',
      iconComp: icon('note'),
      active: () => deps.footnotePanelOpen(),
      run: deps.insertFootnoteAtCursor,
    },
    {
      key: 'footnoteList',
      label: '脚注区',
      title: '在文末列出全部脚注',
      icon: '脚',
      iconComp: icon('outline'),
      run: deps.openFootnotePanel,
    },
    {
      key: 'captionNum',
      label: '题注号',
      title: '给图和表的题注重新编号',
      icon: '№',
      iconComp: icon('note'),
      run: deps.doRenumberCaptions,
    },
    {
      key: 'qrcode',
      label: '二维码',
      title: '插入二维码，可改内容和样式',
      icon: '▦',
      iconComp: icon('qrcode'),
      run: deps.insertQrCode,
    },
    {
      key: 'speak',
      label: '朗读',
      title: '朗读选区（无选区则读全文开头）',
      icon: '🔊',
      iconComp: icon('note'),
      run: deps.speakSelection,
    },
    {
      key: 'speakStop',
      label: '停止',
      title: '停止朗读',
      icon: '⏹',
      iconComp: icon('clear'),
      run: deps.stopSpeaking,
    },
    {
      key: 'sensitive',
      label: '敏感词',
      title: deps.sensitiveOn() ? '敏感词检查已开启，再点一次关闭' : '检查敏感词和错别字',
      icon: '⚠',
      iconComp: icon('highlight'),
      active: () => deps.sensitiveOn(),
      run: deps.toggleSensitiveCheck,
    },
    {
      key: 'revision',
      label: '修订',
      title: deps.revisionOn() ? '修订标记已开启，再点一次关闭' : '标出相对基线的改动',
      icon: '✎+',
      iconComp: icon('highlight'),
      active: () => deps.revisionOn(),
      run: deps.toggleRevisionHighlight,
    },
    {
      key: 'revisionBase',
      label: '基线',
      title: '把当前内容记为修订起点',
      icon: '⚓',
      iconComp: icon('note'),
      run: deps.resetRevisionBaseline,
    },
    {
      key: 'suggest',
      label: '建议',
      title: deps.suggesting() ? '建议模式已开启，再点一次关闭' : '把插入和删除记成修订',
      icon: '改',
      iconComp: icon('highlight'),
      active: () => deps.suggesting(),
      run: deps.toggleSuggesting,
    },
    {
      key: 'suggestAccept',
      label: '接受',
      title: '接受全部修订',
      icon: '✓',
      iconComp: icon('note'),
      disabled: () => deps.suggestionCount() === 0,
      run: deps.acceptAllSuggestions,
    },
    {
      key: 'suggestReject',
      label: '拒绝',
      title: '拒绝全部修订',
      icon: '✕',
      iconComp: icon('clear'),
      disabled: () => deps.suggestionCount() === 0,
      run: deps.rejectAllSuggestions,
    },
    {
      key: 'zoom',
      label: '缩放',
      title: deps.zoomTitle(),
      icon: '🔍',
      iconComp: icon('wordStats'),
      kind: 'zoom',
      active: () => deps.editorZoom() !== 1,
    },
    {
      key: 'viewExtras',
      label: '视图',
      title: '专注、暗色和纸张参考线',
      icon: '👁',
      iconComp: icon('outline'),
      kind: 'viewExtras',
      active: () => deps.focusMode() || deps.darkEditor() || deps.paperGuide(),
    },
    { key: 'div-wave21', label: '', icon: '', kind: 'divider' },
    {
      key: 'headingAutoNum',
      label: '标题号',
      title: deps.headingAutoNumber() ? '标题编号已开启，再点一次关闭' : '标题自动编号 1 / 1.1 / 1.1.1',
      icon: '1.',
      iconComp: icon('list'),
      active: () => deps.headingAutoNumber(),
      run: deps.toggleHeadingAutoNumber,
    },
    {
      key: 'paraStyle',
      label: '段样式',
      title: '套用导语、摘要等段落样式',
      icon: '¶',
      iconComp: icon('fontSize'),
      kind: 'paraStyle',
      active: () => deps.paraStyleOpen(),
    },
    {
      key: 'listStyle',
      label: '编号样式',
      title: '选择数字、字母或罗马数字，并可设置起始号',
      icon: 'a.',
      iconComp: icon('list'),
      kind: 'listStyle',
      active: () => deps.listStyleOpen(),
    },
    {
      key: 'ruby',
      label: '注音',
      title: '手动填写注音，或按选中汉字自动加拼音',
      icon: 'あ',
      iconComp: icon('fontSize'),
      kind: 'presetMenu',
      active: () => deps.isActive('ruby'),
      presetOptions: [
        { id: 'manual', label: '手动填写' },
        { id: 'auto', label: '自动注音' },
      ],
      applyPreset: (id: string) => {
        if (id === 'auto') deps.insertAutoRuby()
        else void deps.insertRubyAnnotation()
      },
    },
    {
      key: 'timeline',
      label: '时间线',
      title: '按时间顺序插入一条时间线',
      icon: '⏱',
      iconComp: icon('note'),
      run: deps.insertTimelineBlock,
    },
    {
      key: 'timelineAdd',
      label: '加节点',
      title: '在光标所在节点下方添加一个节点',
      icon: '＋',
      iconComp: icon('list'),
      run: deps.addTimelineNode,
    },
    {
      key: 'timelineDelete',
      label: '删节点',
      title: '删除当前时间线里光标所在的节点',
      icon: '✕',
      iconComp: icon('clear'),
      run: deps.deleteTimelineNode,
    },
    {
      key: 'statusChip',
      label: '徽章',
      title: '插入状态徽章',
      icon: '●',
      iconComp: icon('highlight'),
      run: () => {
        void deps.insertStatusChipBlock()
      },
    },
    {
      key: 'progressBar',
      label: '进度条',
      title: '插入一条进度条',
      icon: '▮',
      iconComp: icon('wordStats'),
      run: () => {
        void deps.insertProgressBarBlock()
      },
    },
    {
      key: 'tabsBlock',
      label: '标签页',
      title: '插入多页标签，每页一段内容',
      icon: '⧉',
      iconComp: icon('columns'),
      run: () => {
        void deps.insertTabsBlockAtCursor()
      },
    },
    {
      key: 'mermaid',
      label: '流程图',
      title: '插入横向、纵向或判断流程图',
      icon: '⌥',
      iconComp: icon('code'),
      kind: 'presetMenu',
      presetOptions: deps.mermaidTemplates.map((item) => ({ id: item.id, label: item.label })),
      applyPreset: (id: string) => deps.insertMermaidAtCursor(id),
    },
    {
      key: 'diagramBlock',
      label: '图',
      title: '嵌入 draw.io，或放一组可定位的图形',
      icon: '◻',
      iconComp: icon('code'),
      run: () => {
        void deps.insertDiagramAtCursor()
      },
    },
    {
      key: 'queryBlock',
      label: '查询',
      title: '按标题列出知识库页面',
      icon: '⌕',
      iconComp: icon('find'),
      run: () => {
        void deps.insertQueryAtCursor()
      },
    },
    {
      key: 'xref',
      label: '交叉引用',
      title: '引用文中的标题、图或表',
      icon: '※',
      iconComp: icon('link'),
      run: deps.openXrefDialog,
    },
    {
      key: 'mentionBtn',
      label: '@提及',
      title: '在正文里 @ 一个人',
      icon: '@',
      iconComp: icon('note'),
      run: deps.insertMentionFromToolbar,
    },
    {
      key: 'crossDoc',
      label: '跨文档',
      title: '从其它文档插入一块同步内容',
      icon: '⇄',
      iconComp: icon('link'),
      run: deps.openCrossDoc,
    },
    {
      key: 'mentionPerm',
      label: '@权限',
      title: '设置本文可以 @ 哪些人',
      icon: '@',
      iconComp: icon('note'),
      run: deps.openMentionPermission,
    },
  ]
}
