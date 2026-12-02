import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { ICON_PICKER_HEIGHT, ICON_PICKER_WIDTH, iconPickerPanelSize } from './iconPickerSize'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')

describe('图标选择器尺寸', () => {
  it('统一成文档标题弹窗的宽高', () => {
    expect(ICON_PICKER_WIDTH).toBe(420)
    expect(ICON_PICKER_HEIGHT).toBe(560)
  })

  it('桌面视口上各弹窗都是 420×560', () => {
    expect(iconPickerPanelSize(1440, 900)).toEqual({ width: 420, height: 560 })
    expect(iconPickerPanelSize(1280, 800)).toEqual({ width: 420, height: 560 })
  })

  it('弹层组件不再读取外部传入的宽高', () => {
    const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'IconPickerPopover.vue'), 'utf8')
    expect(source).toContain('iconPickerPanelSize')
    expect(source).not.toContain('props.width')
    expect(source).not.toContain('props.height')
  })

  it('各入口不再各自指定另一套宽度', () => {
    const files = [
      'components/knowledge/KnowledgeTree.vue',
      'components/knowledge/DocView.vue',
      'components/knowledge/CanvasPanel.vue',
      'components/project/ProjectCreateDialog.vue',
      'views/ProjectDetailView.vue',
    ]
    for (const file of files) {
      const source = readFileSync(join(root, file), 'utf8')
      expect(source, file).not.toMatch(/IconPicker[^>]*(:width|:height)=/)
    }
  })
})
