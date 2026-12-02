import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { ICON_PICKER_HEIGHT, ICON_PICKER_WIDTH } from './iconPickerSize'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')

describe('图标选择器尺寸', () => {
  it('统一成文档标题弹窗的宽高', () => {
    expect(ICON_PICKER_WIDTH).toBe(420)
    expect(ICON_PICKER_HEIGHT).toBe(560)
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
