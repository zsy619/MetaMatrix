import type { Component } from 'vue'
import type { RteToolbarTool } from '../toolbarToolTypes'

type EditToolbarToolsDeps = {
  icon: (key: string) => Component | undefined
  canUndo: () => boolean
  canRedo: () => boolean
  findOpen: () => boolean
  formatPainter: () => { sticky?: boolean } | null | undefined
  formatPainterArmed: () => boolean
  pastePlainTextMode: () => boolean
  undo: () => void
  redo: () => void
  clearFormat: () => void
  openFindDialog: () => void
  toggleFormatPainter: () => void
  togglePastePlain: () => void
}

/** 编辑组工具定义。命令与状态通过依赖注入，保持组件状态留在编辑器根组件。 */
export function createEditToolbarTools(deps: EditToolbarToolsDeps): RteToolbarTool[] {
  const icon = deps.icon
  return [
    {
      key: 'undo',
      label: '撤销',
      title: deps.canUndo() ? '撤销 (Ctrl/⌘+Z)' : '没有可撤销的操作',
      icon: '↶',
      iconComp: icon('undo'),
      run: deps.undo,
      disabled: () => !deps.canUndo(),
    },
    {
      key: 'redo',
      label: '重做',
      title: deps.canRedo() ? '重做 (Ctrl/⌘+Shift+Z)' : '没有可重做的操作',
      icon: '↷',
      iconComp: icon('redo'),
      run: deps.redo,
      disabled: () => !deps.canRedo(),
    },
    {
      key: 'clear',
      label: '清除格式',
      title: '清除选中文字的加粗、颜色等格式',
      icon: '⌫',
      iconComp: icon('clear'),
      run: deps.clearFormat,
    },
    {
      key: 'find',
      label: '查找',
      title: deps.findOpen() ? '查找与替换已打开 (Ctrl/⌘+F)' : '查找与替换 (Ctrl/⌘+F)',
      icon: '🔍',
      iconComp: icon('find'),
      active: deps.findOpen,
      run: deps.openFindDialog,
    },
    {
      key: 'formatPainter',
      label: deps.formatPainter()?.sticky ? '连刷' : deps.formatPainter() ? '刷中' : '格式刷',
      title: deps.formatPainter()?.sticky
        ? '格式刷连续使用中，按 Esc 退出'
        : deps.formatPainter()
          ? '格式刷已启用，按 Esc 退出'
          : '格式刷（单击一次，双击连续，Esc 退出）',
      icon: '🖌',
      iconComp: icon('formatPainter'),
      active: deps.formatPainterArmed,
      run: deps.toggleFormatPainter,
    },
    {
      key: 'pastePlain',
      label: '纯文本',
      title: deps.pastePlainTextMode() ? '纯文本粘贴已开启，再点一次恢复' : '粘贴为纯文本，再点一次关闭',
      icon: 'TXT',
      iconComp: icon('pastePlain'),
      active: deps.pastePlainTextMode,
      run: deps.togglePastePlain,
    },
    { key: 'div-ops', label: '', icon: '', kind: 'divider' },
  ]
}
