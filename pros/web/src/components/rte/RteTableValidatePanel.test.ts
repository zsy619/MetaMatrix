// @vitest-environment happy-dom
/**
 * 表格校验规则面板：加规则 / 改类型 / 删规则，
 * 以及「填错的规则不写进内核」这一条。
 */
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import RteTableValidatePanel from './RteTableValidatePanel.vue'

const headers = ['名称', '数量']

describe('RteTableValidatePanel', () => {
  it('没有规则时给出空态说明', () => {
    const wrapper = mount(RteTableValidatePanel, {
      props: { headers, rules: [], issues: 0 },
    })
    expect(wrapper.text()).toContain('还没有校验规则')
    expect(wrapper.findAll('.rte-vp__row')).toHaveLength(0)
  })

  it('已有规则时按列 + 类型渲染一行', () => {
    const wrapper = mount(RteTableValidatePanel, {
      props: { headers, rules: [{ col: 1, kind: 'range', min: 1, max: 9 }], issues: 2 },
    })
    expect(wrapper.findAll('.rte-vp__row')).toHaveLength(1)
    expect(wrapper.find('.rte-vp__count').text()).toContain('当前 2 处不合规')
    const rangeInputs = wrapper.findAll('.rte-vp__params input')
    expect(rangeInputs).toHaveLength(2)
    expect((rangeInputs[0]!.element as HTMLInputElement).value).toBe('1')
    expect((rangeInputs[1]!.element as HTMLInputElement).value).toBe('9')
  })

  it('点「添加规则」发出 update:rules', async () => {
    const wrapper = mount(RteTableValidatePanel, {
      props: { headers, rules: [], issues: 0 },
    })
    await wrapper.findAll('.rte-vp__btn')[0]!.trigger('click')
    const emitted = wrapper.emitted('update:rules')
    expect(emitted).toBeTruthy()
    expect(emitted![0]![0]).toEqual([{ col: 0, kind: 'required' }])
  })

  it('规则填错时只提示，不写进内核规则', async () => {
    const wrapper = mount(RteTableValidatePanel, {
      props: { headers, rules: [{ col: 0, kind: 'pattern', pattern: '(' }], issues: 0 },
    })
    expect(wrapper.find('.rte-vp__error').text()).toBe('正则表达式不合法')
    const input = wrapper.find('.rte-vp__params input')
    await input.setValue('^A')
    const emitted = wrapper.emitted('update:rules')
    expect(emitted![emitted!.length - 1]![0]).toEqual([{ col: 0, kind: 'pattern', pattern: '^A' }])
  })

  it('删除一条规则时按 key 精确删', async () => {
    const wrapper = mount(RteTableValidatePanel, {
      props: {
        headers,
        rules: [
          { col: 0, kind: 'required' },
          { col: 1, kind: 'required' },
        ],
        issues: 0,
      },
    })
    await wrapper.findAll('.rte-vp__del')[0]!.trigger('click')
    const emitted = wrapper.emitted('update:rules')
    expect(emitted![0]![0]).toEqual([{ col: 1, kind: 'required' }])
  })

  it('把类型切到「取值范围」时草稿不能被父级回声抹掉', async () => {
    const wrapper = mount(RteTableValidatePanel, {
      props: { headers, rules: [{ col: 0, kind: 'required' }], issues: 0 },
    })
    await wrapper.find('.rte-vp__row select:nth-of-type(2)').setValue('range')
    await wrapper.setProps({ rules: [] })
    await wrapper.vm.$nextTick()
    expect(wrapper.findAll('.rte-vp__row')).toHaveLength(1)
    expect(wrapper.find('.rte-vp__error').text()).toBe('范围规则要填下限或上限')
  })

  it('「清除全部」发出空规则', async () => {
    const wrapper = mount(RteTableValidatePanel, {
      props: { headers, rules: [{ col: 0, kind: 'required' }], issues: 3 },
    })
    await wrapper.findAll('.rte-vp__btn')[1]!.trigger('click')
    const emitted = wrapper.emitted('update:rules')
    expect(emitted![0]![0]).toEqual([])
  })
})
