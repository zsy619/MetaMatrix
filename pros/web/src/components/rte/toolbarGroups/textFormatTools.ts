import type { Component } from 'vue'
import type { RteToolbarTool } from '../toolbarToolTypes'

type TextFormatToolbarToolsDeps = {
  icon: (key: string) => Component | undefined
  isActive: (name: string) => boolean
  toggleBold: () => void
  toggleItalic: () => void
  toggleUnderline: () => void
  toggleStrike: () => void
  toggleSubscript: () => void
  toggleSuperscript: () => void
  toggleCode: () => void
}

/** 常用行内格式工具定义；状态判断与命令由编辑器根组件注入。 */
export function createTextFormatToolbarTools(deps: TextFormatToolbarToolsDeps): RteToolbarTool[] {
  const icon = deps.icon
  return [
    {
      key: 'bold',
      label: '加粗',
      title: '加粗 (Ctrl/⌘+B)',
      icon: 'B',
      iconComp: icon('bold'),
      active: () => deps.isActive('bold'),
      run: deps.toggleBold,
    },
    {
      key: 'italic',
      label: '斜体',
      title: '斜体 (Ctrl/⌘+I)',
      icon: 'I',
      iconComp: icon('italic'),
      active: () => deps.isActive('italic'),
      run: deps.toggleItalic,
    },
    {
      key: 'underline',
      label: '下划线',
      title: '下划线 (Ctrl/⌘+U)',
      icon: 'U',
      iconComp: icon('underline'),
      active: () => deps.isActive('underline'),
      run: deps.toggleUnderline,
    },
    {
      key: 'strike',
      label: '删除线',
      title: '删除线 (Ctrl/⌘+Shift+X)',
      icon: 'S̶',
      iconComp: icon('strike'),
      active: () => deps.isActive('strike'),
      run: deps.toggleStrike,
    },
    {
      key: 'subscript',
      label: '下标',
      title: '下标 (Ctrl/⌘+,)',
      icon: 'x₂',
      iconComp: icon('subscript'),
      active: () => deps.isActive('subscript'),
      run: deps.toggleSubscript,
    },
    {
      key: 'superscript',
      label: '上标',
      title: '上标 (Ctrl/⌘+.)',
      icon: 'x²',
      iconComp: icon('superscript'),
      active: () => deps.isActive('superscript'),
      run: deps.toggleSuperscript,
    },
    {
      key: 'codeInline',
      label: '行内代码',
      title: '行内代码 (Ctrl/⌘+E)',
      icon: '`',
      iconComp: icon('codeInline'),
      active: () => deps.isActive('code'),
      run: deps.toggleCode,
    },
  ]
}
