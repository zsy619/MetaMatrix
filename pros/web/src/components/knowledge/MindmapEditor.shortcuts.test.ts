// @vitest-environment happy-dom
/** 思维导图的键盘流：方向键导航、复制粘贴、搜索聚焦。 */
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

const nodeData = vi.hoisted(() => ({ value: null as unknown }))

vi.mock('../../api/knowledge', () => ({
  getNodeData: vi.fn(async () => ({ data: nodeData.value, updatedAt: '' })),
  saveNodeData: vi.fn(async () => ({ updatedAt: '' })),
  touchNodePresence: vi.fn(async () => undefined),
}))

vi.mock('./ShareDialog.vue', () => ({
  default: { template: '<div />' },
}))

import MindmapEditor from './MindmapEditor.vue'
import { migrateMindmap } from './mindmapModel'

function key(target: EventTarget, init: KeyboardEventInit) {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
  target.dispatchEvent(event)
}

describe('思维导图键盘流', () => {
  beforeEach(() => {
    nodeData.value = migrateMindmap({
      title: '项目',
      children: [{ title: '甲' }, { title: '乙', children: [{ title: '乙一' }] }],
    })
  })

  it('方向键在父子与兄弟之间移动选中', async () => {
    const wrapper = mount(MindmapEditor, {
      props: { projectId: 'p1', nodeId: 'n1' },
    })
    await flushPromises()
    const rows = () => wrapper.findAll('.mm__row')
    expect(rows().length).toBeGreaterThan(1)
    // 选中第一行（根），按 → 进入第一个子节点
    key(window, { key: 'ArrowRight' })
    await wrapper.vm.$nextTick()
    const selected = () => wrapper.find('.mm__node.is-selected')
    expect(selected().exists()).toBe(true)
    const titleOfSelected = selected().text()
    expect(titleOfSelected).toContain('甲')
    // 按 ↓ 到下一个兄弟
    key(window, { key: 'ArrowDown' })
    await wrapper.vm.$nextTick()
    expect(wrapper.find('.mm__node.is-selected').text()).toContain('乙')
    wrapper.unmount()
  })

  it('Cmd+C 复制、Cmd+V 粘贴出一棵子树', async () => {
    const wrapper = mount(MindmapEditor, {
      props: { projectId: 'p1', nodeId: 'n1' },
    })
    await flushPromises()
    key(window, { key: 'ArrowRight' })
    await wrapper.vm.$nextTick()
    const before = wrapper.findAll('.mm__node').length
    key(window, { key: 'c', metaKey: true })
    await wrapper.vm.$nextTick()
    key(window, { key: 'v', metaKey: true })
    await wrapper.vm.$nextTick()
    await flushPromises()
    expect(wrapper.findAll('.mm__node').length).toBe(before + 1)
    wrapper.unmount()
  })

  it('Cmd+D 复制一份当前节点', async () => {
    const wrapper = mount(MindmapEditor, {
      props: { projectId: 'p1', nodeId: 'n1' },
    })
    await flushPromises()
    key(window, { key: 'ArrowRight' })
    await wrapper.vm.$nextTick()
    const before = wrapper.findAll('.mm__node').length
    key(window, { key: 'd', metaKey: true })
    await wrapper.vm.$nextTick()
    await flushPromises()
    expect(wrapper.findAll('.mm__node').length).toBe(before + 1)
    wrapper.unmount()
  })
})
