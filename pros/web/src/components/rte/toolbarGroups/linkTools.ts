import type { Component } from 'vue'
import type { RteToolbarTool } from '../toolbarToolTypes'

type LinkToolsDeps = {
  icon: (key: string) => Component | undefined
  isActive: (name: string) => boolean
  insertLink: () => void
  linkButtonOpen: () => boolean
  insertLinkButton: (tone?: 'red' | 'green' | 'blue' | 'orange' | 'gray') => Promise<void>
}

/** 链接与链接按钮工具；激活态与插入命令由编辑器根组件注入。 */
export function createLinkTools(deps: LinkToolsDeps): RteToolbarTool[] {
  const icon = deps.icon

  return [
    {
      key: 'link',
      label: '链接',
      title: '插入或编辑链接 (Ctrl/⌘+K)',
      icon: '🔗',
      iconComp: icon('link'),
      active: () => deps.isActive('link'),
      run: deps.insertLink,
    },
    {
      key: 'linkButton',
      label: '按钮',
      title: '插入打开链接的按钮',
      icon: '钮',
      iconComp: icon('linkButton'),
      kind: 'linkButton',
      active: () => deps.linkButtonOpen() || deps.isActive('linkButton'),
      run: () => {
        void deps.insertLinkButton('blue')
      },
    },
  ]
}
