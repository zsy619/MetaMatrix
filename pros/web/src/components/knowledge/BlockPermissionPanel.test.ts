// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import BlockPermissionPanel from './BlockPermissionPanel.vue'

describe('BlockPermissionPanel', () => {
  it('所有者可以改权限并发出选择', async () => {
    const wrapper = mount(BlockPermissionPanel, {
      props: {
        blockId: '11111111-1111-4111-8111-111111111111',
        permission: '',
        role: 'owner',
        canWrite: true,
      },
    })
    expect(wrapper.text()).toContain('块级权限')
    expect(wrapper.text()).toContain('角色 × 档位')
    const radios = wrapper.findAll('input[type="radio"]')
    expect(radios).toHaveLength(5)
    expect((radios[3]!.element as HTMLInputElement).disabled).toBe(false)
    await radios[3]!.setValue()
    expect(wrapper.emitted('change')?.[0]).toEqual(['readonly'])
    wrapper.unmount()
  })

  it('浏览者不能改权限', () => {
    const wrapper = mount(BlockPermissionPanel, {
      props: {
        blockId: '11111111-1111-4111-8111-111111111111',
        permission: 'owner',
        role: 'viewer',
        canWrite: false,
      },
    })
    expect(wrapper.text()).toContain('你没有权限修改这块的内容')
    expect(wrapper.text()).toContain('只有所有者或管理员可以更改块级权限')
    for (const radio of wrapper.findAll('input[type="radio"]')) {
      expect((radio.element as HTMLInputElement).disabled).toBe(true)
    }
    wrapper.unmount()
  })

  it('侧栏里展示完整块 id', () => {
    const blockId = '6587e614-254f-4a1d-87d8-730b1472a226'
    const wrapper = mount(BlockPermissionPanel, {
      props: {
        blockId,
        permission: '',
        role: 'owner',
        canWrite: true,
      },
    })
    const idLine = wrapper.find('.block-permission-panel__id')
    expect(idLine.text()).toContain(blockId)
    expect(idLine.attributes('title')).toBe(blockId)
    wrapper.unmount()
  })

  it('块尚未落库时仍可选择（选择后由上层先保存文档）', () => {
    const wrapper = mount(BlockPermissionPanel, {
      props: {
        blockId: '11111111-1111-4111-8111-111111111111',
        permission: '',
        role: 'owner',
        canWrite: true,
        needsSave: true,
      },
    })
    expect(wrapper.text()).toContain('自动保存文档')
    for (const radio of wrapper.findAll('input[type="radio"]')) {
      expect((radio.element as HTMLInputElement).disabled).toBe(false)
    }
    wrapper.unmount()
  })

  it('权限读不到且无法补救时才禁用', () => {
    const wrapper = mount(BlockPermissionPanel, {
      props: {
        blockId: '11111111-1111-4111-8111-111111111111',
        permission: '',
        role: 'owner',
        canWrite: true,
        unavailable: '无法读取块级权限',
      },
    })
    for (const radio of wrapper.findAll('input[type="radio"]')) {
      expect((radio.element as HTMLInputElement).disabled).toBe(true)
    }
    wrapper.unmount()
  })

  it('展示继承来源与隐藏档位', () => {
    const wrapper = mount(BlockPermissionPanel, {
      props: {
        blockId: '11111111-1111-4111-8111-111111111111',
        permission: 'hidden',
        role: 'editor',
        canWrite: true,
        docRoleLabel: '编辑者',
      },
    })
    expect(wrapper.text()).toContain('继承来源')
    expect(wrapper.text()).toContain('对低权限隐藏')
    expect(wrapper.text()).toContain('不可见')
    wrapper.unmount()
  })

})
