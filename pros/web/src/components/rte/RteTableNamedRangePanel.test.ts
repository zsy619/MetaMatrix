// @vitest-environment happy-dom
/**
 * 命名区域面板：列出已有区域、添加、删除、名字像地址时拦下。
 */
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import RteTableNamedRangePanel from './RteTableNamedRangePanel.vue'

const cellDraft = { name: '', from: 'B2', to: 'B2' }

describe('RteTableNamedRangePanel', () => {
  it('没有区域时给出空态说明', () => {
    const wrapper = mount(RteTableNamedRangePanel, {
      props: { ranges: [], cellDraft },
    })
    expect(wrapper.text()).toContain('还没有命名区域')
    expect(wrapper.findAll('.rte-np__row')).toHaveLength(0)
  })

  it('已有区域时列出名字与范围', () => {
    const wrapper = mount(RteTableNamedRangePanel, {
      props: { ranges: [{ name: '销售额', from: 'B2', to: 'B9' }], cellDraft },
    })
    const row = wrapper.find('.rte-np__row')
    expect(row.find('.rte-np__name').text()).toBe('销售额')
    expect(row.find('.rte-np__range').text()).toBe('B2:B9')
  })

  it('填名字后能添加，发出新的区域列表', async () => {
    const wrapper = mount(RteTableNamedRangePanel, {
      props: { ranges: [], cellDraft },
    })
    await wrapper.find('.rte-np__input--name').setValue('数量列')
    const cells = wrapper.findAll('.rte-np__input--cell')
    await cells[0]!.setValue('B2')
    await cells[1]!.setValue('B3')
    await wrapper.findAll('.rte-np__btn').find((btn) => btn.text() === '添加')!.trigger('click')
    const emitted = wrapper.emitted('update:ranges')
    expect(emitted![0]![0]).toEqual([{ name: '数量列', from: 'B2', to: 'B3' }])
  })

  it('名字像单元格地址时拦下并提示', async () => {
    const wrapper = mount(RteTableNamedRangePanel, {
      props: { ranges: [], cellDraft },
    })
    await wrapper.find('.rte-np__input--name').setValue('B2')
    await wrapper.findAll('.rte-np__btn').find((btn) => btn.text() === '添加')!.trigger('click')
    expect(wrapper.emitted('update:ranges')).toBeUndefined()
    expect(wrapper.find('.rte-np__error').text()).toContain('不能长得像单元格地址')
  })

  it('删除一个区域', async () => {
    const wrapper = mount(RteTableNamedRangePanel, {
      props: {
        ranges: [
          { name: '销售额', from: 'B2', to: 'B9' },
          { name: '数量列', from: 'C2', to: 'C9' },
        ],
        cellDraft,
      },
    })
    await wrapper.findAll('.rte-np__del')[0]!.trigger('click')
    const emitted = wrapper.emitted('update:ranges')
    expect(emitted![0]![0]).toEqual([{ name: '数量列', from: 'C2', to: 'C9' }])
  })

  it('「用当前格」把起止格换成当前格', async () => {
    const wrapper = mount(RteTableNamedRangePanel, {
      props: { ranges: [], cellDraft: { name: '', from: 'D7', to: 'D7' } },
    })
    const cells = wrapper.findAll('.rte-np__input--cell')
    await cells[0]!.setValue('A1')
    await cells[1]!.setValue('A9')
    await wrapper.findAll('.rte-np__btn').find((btn) => btn.text() === '用当前格')!.trigger('click')
    const inputs = wrapper.findAll('.rte-np__input--cell')
    const from = inputs[0]!
    const to = inputs[1]!
    expect((from.element as HTMLInputElement).value).toBe('D7')
    expect((to.element as HTMLInputElement).value).toBe('D7')
  })
})
