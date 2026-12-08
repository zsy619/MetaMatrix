// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, nextTick } from 'vue'

vi.mock('../../api/documents', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/documents')>()
  return { ...actual, cloneDocument: vi.fn(), listDocuments: vi.fn() }
})

vi.mock('../RichTextEditor.vue', () => ({
  default: defineComponent({
    name: 'RichTextEditor',
    props: { modelValue: { type: String, default: '' } },
    template: '<div class="rte-stub ProseMirror">{{ modelValue }}</div>',
  }),
}))

vi.mock('./PanelAttachments.vue', () => ({
  default: defineComponent({
    name: 'PanelAttachments',
    template: '<div class="pa-stub" />',
  }),
}))

import { useDocumentStore } from '../../stores/document'
import ManjuTeardown5dCanvas from './ManjuTeardown5dCanvas.vue'
import type { ManjuTeardown5dDocumentJSON } from '../../types/canvas'

describe('漫剧五维：点顶点打开详情（最大化）', () => {
  beforeEach(() => {
    localStorage.clear()
    document.body.innerHTML = ''
    setActivePinia(createPinia())
  })

  it('旧文档五轴为空时，打开画布并点「角色」详情可见模板文案', async () => {
    const store = useDocumentStore()
    store.loadFromTemplate('manju-teardown-5d')
    const doc = store.current_data as ManjuTeardown5dDocumentJSON
    for (const b of doc.blocks) {
      b.items = [{ id: `item_mt5d_${b.id}_1`, text: '' }]
    }
    const wrapper = mount(ManjuTeardown5dCanvas, {
      props: { doc },
      attachTo: document.body,
    })
    const labels = wrapper.findAll('.mt5d-vertex-label')
    expect(labels).toHaveLength(5)
    await labels[0]!.trigger('click')
    await nextTick()
    await nextTick()
    const overlay = document.body.querySelector('.pm-overlay')
    expect(overlay).not.toBeNull()
    expect(overlay!.querySelector('.pm-title')?.textContent).toContain('角色')
    expect(overlay!.textContent).toContain('【人设标签】')
    wrapper.unmount()
  })
})
