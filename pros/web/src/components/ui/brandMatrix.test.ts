// @vitest-environment happy-dom
/**
 * BrandMatrix：登录页九宫格加载动画的复用契约。
 */
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import BrandMatrix from './BrandMatrix.vue'

describe('BrandMatrix 九宫格加载动画', () => {
  it('渲染 8 个外围格 + 1 个中心格', () => {
    const wrapper = mount(BrandMatrix)
    expect(wrapper.findAll('.brand-matrix__cell')).toHaveLength(9)
    expect(wrapper.find('.brand-matrix__cell--core').exists()).toBe(true)
  })

  it('不给文案时不出文字，也不建 aria-live 播报区', () => {
    const wrapper = mount(BrandMatrix)
    expect(wrapper.find('.brand-matrix__label').exists()).toBe(false)
    expect(wrapper.attributes('role')).toBeUndefined()
  })

  it('给文案时输出文字并声明 status 角色', () => {
    const wrapper = mount(BrandMatrix, { props: { label: '文档加载中' } })
    expect(wrapper.find('.brand-matrix__label').text()).toContain('文档加载中')
    expect(wrapper.attributes('role')).toBe('status')
    expect(wrapper.attributes('aria-live')).toBe('polite')
  })

  it('sm / md 两种尺寸各自有修饰类', () => {
    const sm = mount(BrandMatrix, { props: { size: 'sm' } })
    expect(sm.find('.brand-matrix').classes()).toContain('brand-matrix--sm')
    const md = mount(BrandMatrix, { props: { size: 'md' } })
    expect(md.find('.brand-matrix').classes()).toContain('brand-matrix--md')
  })

  it('动画格子带对角线延迟变量 --i，同一条反对角线共用步号', () => {
    const wrapper = mount(BrandMatrix)
    const cells = wrapper.findAll('.brand-matrix__cell:not(.brand-matrix__cell--core)')
    expect(cells).toHaveLength(8)
    const styleOf = (i: number) => cells[i].attributes('style') ?? ''
    expect(styleOf(0)).toContain('--i: 0')
    // 步号按反对角线递增：左上角 0，同斜线的两个格子共用 1，依次到右下角 4。
    const steps = cells.map((c) => Number(/--i:\s*(\d+)/.exec(c.attributes('style') ?? '')?.[1]))
    expect(steps).toEqual([0, 1, 1, 2, 2, 3, 3, 4])
  })

  it('中心格落在九宫格正中（第 2 行第 2 列），外围格占其余 8 位', () => {
    const wrapper = mount(BrandMatrix)
    expect(wrapper.find('.brand-matrix__cell--core').attributes('style')).toContain('grid-area: 2 / 2')
    const areas = wrapper
      .findAll('.brand-matrix__cell:not(.brand-matrix__cell--core)')
      .map((c) => /grid-area:\s*(\d+) \/ (\d+)/.exec(c.attributes('style') ?? '')?.slice(1).join('/'))
    expect(new Set(areas).size).toBe(8)
    expect(areas).not.toContain('2/2')
  })
})
