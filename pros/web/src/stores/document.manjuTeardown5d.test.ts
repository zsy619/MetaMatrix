// @vitest-environment happy-dom
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'

import { useDocumentStore } from './document'
import type {
  ManjuTeardown5dDocumentJSON,
  ProductFeatures5dDocumentJSON,
} from '../types/canvas'

function blankItems(doc: ManjuTeardown5dDocumentJSON) {
  // 模拟「模板填充前」创建的旧文档：每轴只有一个空条目
  for (const b of doc.blocks) {
    b.items = [
      {
        id: `item_mt5d_${b.id}_1`,
        text: '',
        style: { color: '#3c4043', fontSize: 14, fontWeight: '500' },
      },
    ]
  }
}

describe('document store · 漫剧五维空轴回填', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('从模板新建的漫剧五维五轴条目非空', () => {
    const store = useDocumentStore()
    store.loadFromTemplate('manju-teardown-5d')
    store.ensureManjuTeardown5dBlocks()
    const doc = store.current_data as ManjuTeardown5dDocumentJSON
    expect(doc.blocks).toHaveLength(5)
    for (const b of doc.blocks) {
      expect(b.items.length).toBeGreaterThan(0)
      expect(b.items.some((it) => it.text.trim().length > 0)).toBe(true)
    }
  })

  it('旧文档五轴全空时 ensure 从模板回填', () => {
    const store = useDocumentStore()
    store.loadFromTemplate('manju-teardown-5d')
    const doc = store.current_data as ManjuTeardown5dDocumentJSON
    blankItems(doc)
    expect(store.ensureManjuTeardown5dBlocks()).toBe(true)
    for (const b of doc.blocks) {
      expect(b.items.some((it) => it.text.includes('模板'))).toBe(true)
    }
    // 幂等：再跑一次不再改动
    expect(store.ensureManjuTeardown5dBlocks()).toBe(false)
  })

  it('旧文档缺轴时补出的轴也带模板文案', () => {
    const store = useDocumentStore()
    store.loadFromTemplate('manju-teardown-5d')
    const doc = store.current_data as ManjuTeardown5dDocumentJSON
    doc.blocks = doc.blocks.filter((b) => b.id !== 'audio')
    store.ensureManjuTeardown5dBlocks()
    const audio = doc.blocks.find((b) => b.id === 'audio')
    expect(audio?.items.some((it) => it.text.trim().length > 0)).toBe(true)
  })

  it('某轴已有用户文字时不覆盖；仅空轴回填', () => {
    const store = useDocumentStore()
    store.loadFromTemplate('manju-teardown-5d')
    const doc = store.current_data as ManjuTeardown5dDocumentJSON
    blankItems(doc)
    const role = doc.blocks.find((b) => b.id === 'role')!
    role.items[0]!.text = '<p>我自己写的角色拆解</p>'
    store.ensureManjuTeardown5dBlocks()
    expect(role.items).toHaveLength(1)
    expect(role.items[0]!.text).toBe('<p>我自己写的角色拆解</p>')
    const sb = doc.blocks.find((b) => b.id === 'storyboard')!
    expect(sb.items.some((it) => it.text.includes('模板'))).toBe(true)
  })

  it('仅含图片的轴视为有内容，不回填', () => {
    const store = useDocumentStore()
    store.loadFromTemplate('manju-teardown-5d')
    const doc = store.current_data as ManjuTeardown5dDocumentJSON
    blankItems(doc)
    const role = doc.blocks.find((b) => b.id === 'role')!
    role.items[0]!.text = '<img src="a.png">'
    store.ensureManjuTeardown5dBlocks()
    expect(role.items[0]!.text).toBe('<img src="a.png">')
  })

  it('产品内容5维的 ensure 不受影响（仍保持空条目）', () => {
    const store = useDocumentStore()
    store.loadFromTemplate('product-features-5d')
    const doc = store.current_data as ProductFeatures5dDocumentJSON
    for (const b of doc.blocks) {
      b.items = [{ id: `${b.id}_1`, text: '' }]
    }
    store.ensureProductFeatures5dBlocks()
    for (const b of doc.blocks) {
      expect(b.items.every((it) => it.text === '')).toBe(true)
    }
  })
})
