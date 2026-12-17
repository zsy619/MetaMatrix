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

  it('画布右键菜单的升级、降级与大纲菜单一致，并带上移下移', async () => {
    const wrapper = mount(MindmapEditor, {
      props: { projectId: 'p1', nodeId: 'n1' },
    })
    await flushPromises()
    const nodes = wrapper.findAll('.mm__node')
    const yi = nodes.find((node) => node.text().includes('乙'))
    expect(yi).toBeTruthy()
    await yi!.trigger('contextmenu')
    await wrapper.vm.$nextTick()
    const labels = wrapper.findAll('.mm__menu button').map((btn) => btn.text())
    expect(labels).toContain('升级')
    expect(labels).toContain('降级')
    expect(labels.indexOf('升级')).toBeLessThan(labels.indexOf('降级'))
    expect(labels).toContain('上移')
    expect(labels).toContain('下移')
    wrapper.unmount()
  })

  it('右键「升级」把子节点提到上一层，「降级」把它放回前一个兄弟下面', async () => {
    const wrapper = mount(MindmapEditor, {
      props: { projectId: 'p1', nodeId: 'n1' },
    })
    await flushPromises()
    const depthOf = (title: string) => {
      const row = wrapper.findAll('.mm__row').find((item) => item.text().includes(title))
      expect(row).toBeTruthy()
      const pad = Number.parseInt((row!.attributes('style') || '').replace(/[^0-9]/g, ''), 10)
      return (pad - 8) / 16
    }
    expect(depthOf('乙一')).toBe(2)
    const child = wrapper.findAll('.mm__node').find((node) => node.text().includes('乙一'))
    await child!.trigger('contextmenu')
    await wrapper.vm.$nextTick()
    const promote = wrapper.findAll('.mm__menu button').find((btn) => btn.text() === '升级')
    await promote!.trigger('click')
    await wrapper.vm.$nextTick()
    expect(depthOf('乙一')).toBe(1)

    const promoted = wrapper.findAll('.mm__node').find((node) => node.text().includes('乙一'))
    await promoted!.trigger('contextmenu')
    await wrapper.vm.$nextTick()
    const demote = wrapper.findAll('.mm__menu button').find((btn) => btn.text() === '降级')
    await demote!.trigger('click')
    await wrapper.vm.$nextTick()
    expect(depthOf('乙一')).toBe(2)
    wrapper.unmount()
  })

  it('Alt+方向键调整层级，普通方向键仍只移动选中', async () => {
    const wrapper = mount(MindmapEditor, {
      props: { projectId: 'p1', nodeId: 'n1' },
    })
    await flushPromises()
    key(window, { key: 'ArrowRight' })
    await wrapper.vm.$nextTick()
    key(window, { key: 'ArrowDown' })
    await wrapper.vm.$nextTick()
    expect(wrapper.find('.mm__node.is-selected').text()).toContain('乙')
    const before = wrapper.findAll('.mm__node').length
    const depthOf = (title: string) => {
      const row = wrapper.findAll('.mm__row').find((item) => item.text().includes(title))
      expect(row).toBeTruthy()
      const pad = Number.parseInt((row!.attributes('style') || '').replace(/[^0-9]/g, ''), 10)
      return (pad - 8) / 16
    }
    expect(depthOf('乙')).toBe(1)
    key(window, { key: 'ArrowRight', altKey: true })
    await wrapper.vm.$nextTick()
    expect(wrapper.findAll('.mm__node').length).toBe(before)
    expect(depthOf('乙')).toBe(2)
    key(window, { key: 'ArrowLeft', altKey: true })
    await wrapper.vm.$nextTick()
    expect(depthOf('乙')).toBe(1)
    wrapper.unmount()
  })

  it('拖动节点但没有落到别的节点上时，松手后回到原来的布局位置', async () => {
    const wrapper = mount(MindmapEditor, {
      props: { projectId: 'p1', nodeId: 'n1' },
      attachTo: document.body,
    })
    await flushPromises()
    const nodeOf = (title: string) => wrapper.findAll('.mm__node').find((node) => node.text().includes(title))
    const bgX = (title: string) => nodeOf(title)!.find('.mm__node-bg').attributes('x')
    const before = bgX('甲')
    expect(before).toBeTruthy()
    const canvas = wrapper.find('.mm__canvas').element
    const node = nodeOf('甲')!.element
    const fire = (target: Element, type: string, x: number, y: number) => {
      target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 1 }))
    }
    fire(node, 'pointerdown', 40, 40)
    fire(canvas, 'pointermove', 180, 140)
    await wrapper.vm.$nextTick()
    const dragged = bgX('甲')
    fire(canvas, 'pointerup', 180, 140)
    await wrapper.vm.$nextTick()
    expect(dragged).not.toBe(before)
    expect(bgX('甲')).toBe(before)
    wrapper.unmount()
  })

  it('Shift+Tab 升级当前节点，单独按 Tab 仍新建子节点', async () => {
    const wrapper = mount(MindmapEditor, {
      props: { projectId: 'p1', nodeId: 'n1' },
    })
    await flushPromises()
    const depthOf = (title: string) => {
      const row = wrapper.findAll('.mm__row').find((item) => item.text().includes(title))
      expect(row).toBeTruthy()
      const pad = Number.parseInt((row!.attributes('style') || '').replace(/[^0-9]/g, ''), 10)
      return (pad - 8) / 16
    }
    key(window, { key: 'ArrowRight' })
    await wrapper.vm.$nextTick()
    key(window, { key: 'ArrowDown' })
    await wrapper.vm.$nextTick()
    key(window, { key: 'ArrowRight' })
    await wrapper.vm.$nextTick()
    expect(wrapper.find('.mm__node.is-selected').text()).toContain('乙一')
    expect(depthOf('乙一')).toBe(2)
    key(window, { key: 'Tab', shiftKey: true })
    await wrapper.vm.$nextTick()
    expect(depthOf('乙一')).toBe(1)
    const before = wrapper.findAll('.mm__node').length
    key(window, { key: 'Tab' })
    await wrapper.vm.$nextTick()
    expect(wrapper.findAll('.mm__node').length).toBe(before + 1)
    wrapper.unmount()
  })

  it('普通滚轮平移画布，按住 Ctrl 的滚轮才缩放', async () => {
    const wrapper = mount(MindmapEditor, {
      props: { projectId: 'p1', nodeId: 'n1' },
    })
    await flushPromises()
    const canvas = wrapper.find('.mm__canvas').element
    const svg = () => wrapper.find('.mm__svg g').attributes('transform') || ''
    const before = svg()
    canvas.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 80, deltaX: 20 }))
    await wrapper.vm.$nextTick()
    const panned = svg()
    expect(panned).not.toBe(before)
    expect(panned).toContain('scale(1)')
    const pinch = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -80 })
    Object.defineProperty(pinch, 'ctrlKey', { value: true })
    canvas.dispatchEvent(pinch)
    await wrapper.vm.$nextTick()
    expect(svg()).not.toContain('scale(1)')
    wrapper.unmount()
  })

  it('折叠节点按右方向键先展开，再按一次才进入子节点', async () => {
    const wrapper = mount(MindmapEditor, {
      props: { projectId: 'p1', nodeId: 'n1' },
    })
    await flushPromises()
    key(window, { key: 'ArrowRight' })
    await wrapper.vm.$nextTick()
    key(window, { key: 'ArrowDown' })
    await wrapper.vm.$nextTick()
    expect(wrapper.find('.mm__node.is-selected').text()).toContain('乙')
    const row = wrapper.findAll('.mm__row').find((item) => item.text().includes('乙'))
    expect(row).toBeTruthy()
    await row!.find('.mm__toggle').trigger('click')
    await wrapper.vm.$nextTick()
    expect(wrapper.findAll('.mm__node').some((node) => node.text().includes('乙一'))).toBe(false)
    key(window, { key: 'ArrowRight' })
    await wrapper.vm.$nextTick()
    expect(wrapper.find('.mm__node.is-selected').text()).toContain('乙')
    expect(wrapper.findAll('.mm__node').some((node) => node.text().includes('乙一'))).toBe(true)
    key(window, { key: 'ArrowRight' })
    await wrapper.vm.$nextTick()
    expect(wrapper.find('.mm__node.is-selected').text()).toContain('乙一')
    wrapper.unmount()
  })

  it('在折叠节点上按 Tab 新建子节点时先展开，编辑框出现在大纲里', async () => {
    const wrapper = mount(MindmapEditor, {
      props: { projectId: 'p1', nodeId: 'n1' },
    })
    await flushPromises()
    key(window, { key: 'ArrowRight' })
    await wrapper.vm.$nextTick()
    key(window, { key: 'ArrowDown' })
    await wrapper.vm.$nextTick()
    const row = wrapper.findAll('.mm__row').find((item) => item.text().includes('乙'))
    await row!.find('.mm__toggle').trigger('click')
    await wrapper.vm.$nextTick()
    expect(wrapper.findAll('.mm__node').some((node) => node.text().includes('乙一'))).toBe(false)
    key(window, { key: 'Tab' })
    await wrapper.vm.$nextTick()
    await flushPromises()
    expect(wrapper.findAll('.mm__node').some((node) => node.text().includes('乙一'))).toBe(true)
    expect(wrapper.find('.mm__input').exists()).toBe(true)
    wrapper.unmount()
  })

  it('Home 回到中心主题，End 选到大纲里最后一个可见节点', async () => {
    const wrapper = mount(MindmapEditor, {
      props: { projectId: 'p1', nodeId: 'n1' },
    })
    await flushPromises()
    key(window, { key: 'End' })
    await wrapper.vm.$nextTick()
    const rows = wrapper.findAll('.mm__row')
    const lastTitle = rows[rows.length - 1].text()
    expect(wrapper.find('.mm__node.is-selected').text()).toContain(lastTitle.includes('乙一') ? '乙一' : lastTitle.trim())
    key(window, { key: 'Home' })
    await wrapper.vm.$nextTick()
    expect(wrapper.find('.mm__node.is-selected').text()).toContain('项目')
    wrapper.unmount()
  })
})
