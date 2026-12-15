import type { Component } from 'vue'
import type { RteToolbarTool } from '../toolbarToolTypes'

type PresetOption = { id: string; label: string }

type AdvancedParagraphToolsDeps = {
  icon: (key: string) => Component | undefined
  quoteStyleOptions: Array<{ value: string; label: string }>
  writingPapers: ReadonlyArray<{ id: string; label: string }>
  applyTextDir: (direction: '' | 'ltr' | 'rtl') => void
  currentTextDir: () => string
  isActive: (name: string) => boolean
  currentQuoteStyle: () => string
  applyQuoteStyle: (style: 'default' | 'emphasis' | 'verse') => void
  writingPaper: () => string
  setWritingPaper: (id: string) => void
}

/** 高级段落预设工具；具体状态与动作由编辑器根组件注入。 */
export function createAdvancedParagraphTools(deps: AdvancedParagraphToolsDeps): RteToolbarTool[] {
  const icon = deps.icon
  const quoteStyleOptions: PresetOption[] = deps.quoteStyleOptions.map((option) => ({
    id: option.value,
    label: option.label,
  }))
  const writingPaperOptions: PresetOption[] = deps.writingPapers.map((paper) => ({
    id: paper.id,
    label: paper.label,
  }))

  return [
    {
      key: 'textDir',
      label: '方向',
      title: '段落从左到右或从右到左',
      icon: '向',
      iconComp: icon('align'),
      kind: 'presetMenu',
      presetOptions: [
        { id: 'ltr', label: '从左到右' },
        { id: 'rtl', label: '从右到左' },
        { id: '', label: '自动' },
      ],
      applyPreset: (id: string) => deps.applyTextDir(id === 'rtl' ? 'rtl' : id === 'ltr' ? 'ltr' : ''),
      currentPreset: deps.currentTextDir,
    },
    {
      key: 'quoteStyle',
      label: '引用样式',
      title: '标准、强调或诗文引用',
      icon: '引',
      iconComp: icon('quote'),
      kind: 'presetMenu',
      presetOptions: quoteStyleOptions,
      applyPreset: (id: string) => deps.applyQuoteStyle(id === 'emphasis' || id === 'verse' ? id : 'default'),
      currentPreset: () => (deps.isActive('blockquote') ? deps.currentQuoteStyle() : ''),
    },
    {
      key: 'writingPaper',
      label: '纸样',
      title: '小红书、公众号、信纸、稿纸、田字格',
      icon: '纸',
      iconComp: icon('paperSample'),
      kind: 'paperGroup',
      currentPreset: deps.writingPaper,
      presetOptions: writingPaperOptions,
      applyPreset: deps.setWritingPaper,
    },
  ]
}
