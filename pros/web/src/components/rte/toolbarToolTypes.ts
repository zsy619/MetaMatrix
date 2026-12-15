import type { Component } from 'vue'

export type RteToolbarTool = {
  disabled?: () => boolean
  key: string
  label: string
  /** 悬停完整说明；缺省用 label */
  title?: string
  icon: string
  iconComp?: Component
  kind?: 'heading' | 'list' | 'more' | 'btn' | 'color' | 'highlight' | 'align' | 'fontSize' | 'fontFamily' | 'lineHeight' | 'import' | 'export' | 'table' | 'attach' | 'form' | 'template' | 'code' | 'divider' | 'emoji' | 'specialChars' | 'columns' | 'spacing' | 'wordStats' | 'callout' | 'shortcuts' | 'hr' | 'blockOps' | 'insertDate' | 'pasteFormat' | 'caseTransform' | 'zoom' | 'viewExtras' | 'paraStyle' | 'listStyle' | 'linkButton' | 'echarts' | 'echartsGroup' | 'imageLayout' | 'textTidy' | 'presetMenu' | 'paperGroup' | 'editorBorder'
  currentPreset?: () => string
  presetOptions?: { id: string; label: string }[]
  applyPreset?: (id: string) => void
  active?: () => boolean
  run?: () => void
}
