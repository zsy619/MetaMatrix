import type { Component } from 'vue'
import type { RteToolbarTool } from '../toolbarToolTypes'

export function createAlignmentListTools(icon: (key: string) => Component | undefined): RteToolbarTool[] {
  return [
    { key: 'align', label: '对齐', title: '左对齐、居中、右对齐或两端对齐', icon: '≡', iconComp: icon('align'), kind: 'align' },
    { key: 'list', label: '列表', title: '无序、有序或任务列表', icon: '☰▾', iconComp: icon('list'), kind: 'list' },
  ]
}
