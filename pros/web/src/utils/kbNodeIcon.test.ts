import { describe, expect, it } from 'vitest'
import { defaultNodeIcon, iconForNode } from './kbNodeIcon'

describe('kbNodeIcon', () => {
  it('canvas 默认与后端一致为 🖼️', () => {
    expect(defaultNodeIcon('canvas')).toBe('🖼️')
    expect(iconForNode({ icon: '', nodeType: 'canvas' })).toBe('🖼️')
    expect(iconForNode({ icon: '🎨', nodeType: 'canvas' })).toBe('🎨')
  })

  it('结构化节点默认图标齐全（条 98）', () => {
    expect(defaultNodeIcon('folder')).toBe('📁')
    expect(defaultNodeIcon('doc')).toBe('📄')
    expect(defaultNodeIcon('sheet')).toBe('📊')
    expect(defaultNodeIcon('mindmap')).toBe('🧠')
    expect(defaultNodeIcon('attachment')).toBe('📎')
    expect(defaultNodeIcon('note')).toBe('📌')
    expect(iconForNode({ icon: null, nodeType: 'sheet' })).toBe('📊')
  })
})
