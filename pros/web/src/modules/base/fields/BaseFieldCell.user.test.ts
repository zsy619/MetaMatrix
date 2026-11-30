// @vitest-environment happy-dom
/**
 * 人员 / 通讯录分组字段的编辑态。
 *
 * 回归点（MET-16 P0-4 / P0-3）：
 *  1. 编辑态的 el-select 必须显示姓名，不能把裸 UUID 当标签甩给用户；
 *  2. 表单视图（alwaysEdit）打开即可填写，不用先双击；
 *  3. user_group 前端类型已补齐，编辑态可填写。
 */
import { describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import BaseFieldCell from './BaseFieldCell.vue'
import { __setUserOptionsForTest } from './userDirectory'
import type { FieldMeta } from '../types'

const DIRECTORY = [
  { id: 'u-1', name: '张三', department: '销售部' },
  { id: 'u-2', name: '李四' },
]

vi.mock('../../../api/directory', () => ({
  listDirectoryUsers: vi.fn(async () => DIRECTORY),
  DIRECTORY_LOAD_ERROR: '通讯录加载失败',
}))

const USER_FIELD: FieldMeta = {
  id: 'f-user',
  name: '负责人',
  type: 'user',
  config: {},
  required: false,
  isPrimary: false,
  sortOrder: 1,
  version: 1,
}

const GROUP_FIELD: FieldMeta = {
  id: 'f-group',
  name: '所属分组',
  type: 'user_group',
  config: {},
  required: false,
  isPrimary: false,
  sortOrder: 2,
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

function mountCell(props: Record<string, unknown>) {
  return mount(BaseFieldCell, {
    props: { field: USER_FIELD, editable: true, ...props } as never,
    global: { stubs },
  })
}

describe('人员字段单元格', () => {
  it('编辑态显示姓名而不是裸 UUID', async () => {
    // 远程搜索结果里没有这个人：以前 el-select 找不到 option，
    // 会直接把 UUID 当标签显示出来。
    __setUserOptionsForTest([])
    const wrapper = mountCell({ modelValue: ['u-1'], alwaysEdit: true })
    await flushPromises()

    expect(wrapper.attributes('data-editing')).toBe('1')
    const text = wrapper.text()
    expect(text).toContain('张三')
    expect(text).not.toContain('u-1')
  })

  it('展示态同样显示姓名', async () => {
    __setUserOptionsForTest([])
    const wrapper = mountCell({ modelValue: ['u-1'] })
    await flushPromises()
    expect(wrapper.text()).toContain('张三')
    expect(wrapper.text()).not.toContain('u-1')
  })

  it('搜索结果里已存在的人不会重复注入', async () => {
    __setUserOptionsForTest([{ id: 'u-1', name: '张三' }])
    const wrapper = mountCell({ modelValue: ['u-1'], alwaysEdit: true })
    await flushPromises()
    const opts = wrapper.findAll('.opt')
    expect(opts.length).toBe(1)
    expect(opts[0].text()).toContain('张三')
  })

  it('表单视图打开即可填写', async () => {
    __setUserOptionsForTest([{ id: 'u-1', name: '张三' }])
    const wrapper = mountCell({ modelValue: [], alwaysEdit: true })
    await flushPromises()
    expect(wrapper.attributes('data-editing')).toBe('1')
    expect(wrapper.find('.sel').exists()).toBe(true)
  })

  it('通讯录分组字段可编辑', async () => {
    __setUserOptionsForTest([])
    const wrapper = mount(BaseFieldCell, {
      props: {
        field: GROUP_FIELD,
        modelValue: ['g-1'],
        editable: true,
        alwaysEdit: true,
      } as never,
      global: { stubs },
    })
    await flushPromises()
    expect(wrapper.attributes('data-editing')).toBe('1')
    expect(wrapper.find('.sel').exists()).toBe(true)
  })
})
