import type { Component } from 'vue'
import type { RteToolbarTool } from '../toolbarToolTypes'

type BlockToolsDeps = {
  icon: (key: string) => Component | undefined
  isActive: (name: string) => boolean
  toggleBlockquote: () => void
  toggleCodeBlock: () => void
}

/** 块级格式与块操作工具；状态和编辑命令由编辑器根组件注入。 */
export function createBlockTools(deps: BlockToolsDeps): RteToolbarTool[] {
  const icon = deps.icon

  return [
    {
      key: 'quote',
      label: '引用',
      title: deps.isActive('blockquote') ? '已在引用中，再点一次取消 (Ctrl/⌘+Shift+9)' : '引用 (Ctrl/⌘+Shift+9)',
      icon: '❝',
      iconComp: icon('quote'),
      active: () => deps.isActive('blockquote'),
      run: deps.toggleBlockquote,
    },
    {
      key: 'callout',
      label: '告示',
      title: '插入提示、警告、成功或错误告示',
      icon: '!',
      iconComp: icon('callout'),
      kind: 'callout',
      active: () => deps.isActive('callout'),
    },
    { key: 'hr', label: '分割线', title: '插入分割线，并可选择样式。也可输入 ---', icon: '┄', iconComp: icon('hr'), kind: 'hr' },
    {
      key: 'blockOps',
      label: '块操作',
      title: '全选、复制、上移或下移当前块',
      icon: '▣',
      iconComp: icon('more'),
      kind: 'blockOps',
    },
    {
      key: 'insertDate',
      label: '日期',
      title: '插入今天日期',
      icon: '📅',
      iconComp: icon('note'),
      kind: 'insertDate',
    },
    {
      key: 'code',
      label: '代码块',
      title: deps.isActive('codeBlock') ? '光标在代码块里，再点一次取消' : '代码块 (Ctrl/⌘+Shift+E)',
      icon: '</>',
      iconComp: icon('code'),
      kind: 'code',
      active: () => deps.isActive('codeBlock'),
      run: deps.toggleCodeBlock,
    },
  ]
}
