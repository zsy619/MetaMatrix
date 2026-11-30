// @vitest-environment happy-dom
/**
 * 关联记录（link）单元格的展示与跳转。
 *
 * 回归点：关联记录原先直接显示裸 ID（记录 UUID），
 * 用户既看不懂也点不动；现在要显示目标记录标题，并可点击跳转。
 */
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import BaseFieldCell from './BaseFieldCell.vue'
import type { FieldMeta } from '../types'

const FIELD: FieldMeta = {
  id: 'f-link',
  name: '关联合同',
  type: 'link',
  config: { targetTableId: 'table-b' },
  required: false,
  isPrimary: false,
  sortOrder: 1,
  version: 1,
}

const stubs = {
  'el-icon': { template: '<i class="ic"><slot /></i>' },
  'el-button': { template: '<button><slot /></button>' },
  'el-select': { template: '<div class="sel"><slot /></div>' },
  'el-option': { template: '<span class="opt"><slot /></span>' },
  'el-input': { template: '<input />' },
  'el-input-number': { template: '<input />' },
  'el-date-picker': { template: '<input />' },
  'el-checkbox': { template: '<span />' },
}

describe('关联记录单元格', () => {
  it('显示目标记录标题而不是裸 ID', () => {
    const wrapper = mount(BaseFieldCell, {
      props: {
        field: FIELD,
        modelValue: ['rec-1'],
        linkTitles: { 'rec-1': '星海科技 · 年度服务合同' },
        linkTargetTableId: 'table-b',
      },
      global: { stubs },
    })
    const chips = wrapper.findAll('.base-cell__link-chip')
    expect(chips.length).toBe(1)
    expect(chips[0].text()).toBe('星海科技 · 年度服务合同')
  })

  it('点击标题抛出跨表跳转事件', async () => {
    const wrapper = mount(BaseFieldCell, {
      props: {
        field: FIELD,
        modelValue: ['rec-1'],
        linkTitles: { 'rec-1': '星海科技 · 年度服务合同' },
        linkTargetTableId: 'table-b',
      },
      global: { stubs },
    })
    await wrapper.find('.base-cell__link-chip').trigger('click')
    const events = wrapper.emitted('open-record-ref')
    expect(events).toBeTruthy()
    expect((events?.[0]?.[0] as { tableId: string; recordId: string }).recordId).toBe('rec-1')
    expect((events?.[0]?.[0] as { tableId: string }).tableId).toBe('table-b')
  })

  it('没有标题映射时回退为可读短 ID', () => {
    const wrapper = mount(BaseFieldCell, {
      props: {
        field: FIELD,
        modelValue: ['12345678-abcd'],
        linkTargetTableId: 'table-b',
      },
      global: { stubs },
    })
    expect(wrapper.find('.base-cell__link-chip').text()).toContain('12345678')
  })
})


const TEXT_FIELD: FieldMeta = {
  id: 'f-text',
  name: '字段 1',
  type: 'text',
  config: {},
  required: false,
  isPrimary: false,
  sortOrder: 0,
  version: 1,
}

const LONG_TEXT_FIELD: FieldMeta = { ...TEXT_FIELD, id: 'f-long', name: '备注', type: 'long_text' }

const FORMULA_FIELD: FieldMeta = { ...TEXT_FIELD, id: 'f-formula', name: '计算', type: 'formula' }

const textStubs = {
  'el-icon': { template: '<i class="ic"><slot /></i>' },
  'el-button': { template: '<button><slot /></button>' },
  'el-select': { template: '<div class="sel"><slot /></div>' },
  'el-option': { template: '<span class="opt"><slot /></span>' },
  'el-input': {
    props: ['modelValue'],
    emits: ['update:modelValue', 'blur', 'keydown', 'keyup', 'mouseup', 'compositionstart', 'compositionend'],
    template: `<textarea class="cell-input" :value="modelValue"
      @input="$emit('update:modelValue', ($event.target).value)"
      @blur="$emit('blur', $event)"
      @keydown="$emit('keydown', $event)"
      @keyup="$emit('keyup', $event)"
      @compositionstart="$emit('compositionstart', $event)"
      @compositionend="$emit('compositionend', $event)"
    />`,
  },
  'el-input-number': { template: '<input />' },
  'el-date-picker': { template: '<input />' },
  'el-checkbox': { template: '<span />' },
}

function mountTextCell(overrides: Record<string, unknown> = {}) {
  return mount(BaseFieldCell, {
    props: {
      field: TEXT_FIELD,
      modelValue: '对对对',
      editable: true,
      rowId: 'r1',
      ...overrides,
    },
    global: { stubs: textStubs },
  })
}

async function startViaSignal(wrapper: ReturnType<typeof mount>, fieldId = 'f-text') {
  await wrapper.setProps({
    editSignal: { key: `r1:${fieldId}`, seq: 1 },
  })
  await wrapper.vm.$nextTick()
}

describe('文本单元格编辑', () => {
  it('回车信号进入编辑，输入后回车保存', async () => {
    const wrapper = mountTextCell()
    expect(wrapper.attributes('data-editing')).toBe('0')
    await startViaSignal(wrapper)
    expect(wrapper.attributes('data-editing')).toBe('1')
    const input = wrapper.find('.cell-input')
    expect(input.exists()).toBe(true)
    await input.setValue('改好了')
    await input.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual(['改好了'])
    expect(wrapper.attributes('data-editing')).toBe('0')
  })

  it('失焦保存已输入的内容', async () => {
    const wrapper = mountTextCell()
    await startViaSignal(wrapper)
    await wrapper.find('.cell-input').setValue('失焦后仍在')
    await wrapper.find('.cell-input').trigger('blur')
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual(['失焦后仍在'])
  })

  it('Esc 取消且不写入半成品', async () => {
    const wrapper = mountTextCell()
    await startViaSignal(wrapper)
    await wrapper.find('.cell-input').setValue('半成品')
    await wrapper.find('.cell-input').trigger('keydown', { key: 'Escape' })
    expect(wrapper.emitted('update:modelValue')).toBeFalsy()
    expect(wrapper.attributes('data-editing')).toBe('0')
    expect(wrapper.text()).toContain('对对对')
  })

  it('Esc 后再失焦不会把取消的内容提交出去', async () => {
    const wrapper = mountTextCell()
    await startViaSignal(wrapper)
    const input = wrapper.find('.cell-input')
    await input.setValue('半成品')
    await input.trigger('keydown', { key: 'Escape' })
    if (input.exists()) await input.trigger('blur')
    expect(wrapper.emitted('update:modelValue')).toBeFalsy()
    expect(wrapper.attributes('data-editing')).toBe('0')
  })

  it('中文输入法组合中的回车不会提交，组合结束后也不会重复提交', async () => {
    const wrapper = mountTextCell({ modelValue: '' })
    await startViaSignal(wrapper)
    const input = wrapper.find('.cell-input')
    await input.trigger('compositionstart')
    await input.setValue('dui')
    await input.trigger('keydown', { key: 'Enter', isComposing: true, keyCode: 229 })
    expect(wrapper.emitted('update:modelValue')).toBeFalsy()
    expect(wrapper.attributes('data-editing')).toBe('1')
    await input.setValue('对')
    await input.trigger('compositionend')
    // 上屏回车紧随 compositionend，不能再当成提交
    await input.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('update:modelValue')).toBeFalsy()
    expect(wrapper.attributes('data-editing')).toBe('1')
    await new Promise((resolve) => setTimeout(resolve, 90))
    await input.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual(['对'])
    expect(wrapper.emitted('update:modelValue')).toHaveLength(1)
  })

  it('中文输入法组合中失焦不会截断，compositionend 后再提交一次', async () => {
    const wrapper = mountTextCell({ modelValue: '' })
    await startViaSignal(wrapper)
    const input = wrapper.find('.cell-input')
    await input.trigger('compositionstart')
    await input.setValue('dui')
    await input.trigger('blur')
    expect(wrapper.emitted('update:modelValue')).toBeFalsy()
    expect(wrapper.attributes('data-editing')).toBe('1')
    await input.setValue('对对对')
    await input.trigger('compositionend')
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual(['对对对'])
    expect(wrapper.emitted('update:modelValue')).toHaveLength(1)
  })

  it('长文本回车不提交，失焦才保存', async () => {
    const wrapper = mountTextCell({ field: LONG_TEXT_FIELD, modelValue: '一行' })
    await startViaSignal(wrapper, 'f-long')
    const input = wrapper.find('.cell-input')
    await input.setValue('一行\n二行')
    await input.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('update:modelValue')).toBeFalsy()
    expect(wrapper.attributes('data-editing')).toBe('1')
    await input.trigger('blur')
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual(['一行\n二行'])
  })

  it('计算字段不能进入编辑，双击只请求打开详情', async () => {
    const wrapper = mountTextCell({
      field: FORMULA_FIELD,
      modelValue: '42',
      editable: true,
    })
    await wrapper.trigger('dblclick')
    expect(wrapper.attributes('data-editing')).toBe('0')
    expect(wrapper.find('.cell-input').exists()).toBe(false)
    expect(wrapper.emitted('request-detail')).toBeTruthy()
    await wrapper.setProps({ editSignal: { key: 'r1:f-formula', seq: 1 } })
    await wrapper.vm.$nextTick()
    expect(wrapper.attributes('data-editing')).toBe('0')
    expect(wrapper.find('.cell-input').exists()).toBe(false)
  })

  it('表单视图（alwaysEdit）打开即可填写，不用先双击', () => {
    const wrapper = mountTextCell({ alwaysEdit: true })
    expect(wrapper.attributes('data-editing')).toBe('1')
    expect(wrapper.find('.cell-input').exists()).toBe(true)
  })

  it('只读 / 计算字段在表单里也不会进入编辑', () => {
    const wrapper = mountTextCell({
      alwaysEdit: true,
      field: FORMULA_FIELD,
    })
    expect(wrapper.attributes('data-editing')).toBe('0')
  })
})
