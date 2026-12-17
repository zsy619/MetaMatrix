// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import CanvasPresenceCursors from './CanvasPresenceCursors.vue'
import { assignCanvasBlockIds, type CanvasPeer } from './canvasPresence'

const peer = (over: Partial<CanvasPeer> = {}): CanvasPeer => ({
  clientId: 2,
  id: 'u2',
  name: '同事',
  color: '#2563eb',
  cursor: { x: 120, y: 80, blockId: 'b-1', at: Date.now() },
  ...over,
})

describe('画布 presence 组件', () => {
  it('渲染他人光标与昵称', () => {
    const wrapper = mount(CanvasPresenceCursors, {
      props: { peers: [peer()], root: null, zoom: 1 },
    })
    expect(wrapper.findAll('.cpc__cursor')).toHaveLength(1)
    expect(wrapper.find('.cpc__name').text()).toBe('同事')
    expect(wrapper.find('.cpc__cursor').attributes('style')).toContain('left: 120px')
  })

  it('没有他人时不渲染任何光标', () => {
    const wrapper = mount(CanvasPresenceCursors, {
      props: { peers: [], root: null, zoom: 1 },
    })
    expect(wrapper.findAll('.cpc__cursor')).toHaveLength(0)
  })
})

describe('画布块 id 自动分配', () => {
  it('给模板根元素打 id，跳过标题与页脚', () => {
    const root = document.createElement('div')
    const head = document.createElement('header')
    head.setAttribute('data-cv-title-block', '')
    const body = document.createElement('section')
    const foot = document.createElement('footer')
    foot.setAttribute('data-cv-footer', '')
    root.append(head, body, foot)
    const count = assignCanvasBlockIds(root)
    expect(count).toBe(1)
    expect(body.getAttribute('data-cv-block-id')).toBe('cv-auto-1')
    expect(head.hasAttribute('data-cv-block-id')).toBe(false)
    expect(foot.hasAttribute('data-cv-block-id')).toBe(false)
  })

  it('不覆盖模板自己写的块 id', () => {
    const root = document.createElement('div')
    const body = document.createElement('section')
    body.setAttribute('data-cv-block-id', 'mine')
    root.append(body)
    assignCanvasBlockIds(root)
    expect(body.getAttribute('data-cv-block-id')).toBe('mine')
  })
})
