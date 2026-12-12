// @vitest-environment happy-dom
/**
 * TgDialog —— 全站统一弹窗入口的单测（清单 003 / 004 / 024）。
 *
 * 覆盖三件最容易回归、也最影响体验的行为：
 *   1. 焦点陷阱：Tab / Shift+Tab 不会跳出弹窗（004）
 *   2. 焦点还原：关闭后焦点回到打开它的元素（004）
 *   3. 提交中防重复：loading 时点确定不重复触发、且不关闭（024）
 */
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import TgDialog from './TgDialog.vue'

/**
 * EP 的 el-dialog 是 teleport 到 body 的，测试里 stub 掉，
 * 用普通 div 渲染插槽内容，避免依赖 EP 的动画与 teleport 时序。
 */
const stubs = {
  'el-dialog': {
    props: ['modelValue', 'title', 'width', 'showClose', 'closeOnClickModal', 'closeOnPressEscape', 'destroyOnClose'],
    emits: ['update:modelValue', 'close'],
    template: `
      <div v-if="modelValue" class="fake-dialog" role="dialog" aria-modal="true">
        <div class="fake-dialog__header">
          <span>{{ title }}</span>
          <button v-if="showClose" class="fake-close" @click="$emit('close')">x</button>
        </div>
        <div class="fake-dialog__body"><slot /></div>
        <div class="fake-dialog__footer"><slot name="footer" /></div>
      </div>
    `,
  },
  'el-button': {
    props: ['type', 'loading', 'disabled'],
    emits: ['click'],
    template: `<button :disabled="disabled" class="el-btn" @click="$emit('click')"><slot /></button>`,
  },
}

function mountDialog(props: Record<string, unknown> = {}) {
  return mount(TgDialog, {
    props: { open: true, title: '测试弹窗', ...props },
    slots: { default: '<input class="first-input" /><button class="second-btn">次要</button>' },
    global: { stubs },
    attachTo: document.body,
  })
}

describe('TgDialog', () => {
  it('挂载后渲染标题与正文', () => {
    const w = mountDialog()
    expect(w.text()).toContain('测试弹窗')
    expect(w.find('.first-input').exists()).toBe(true)
    w.unmount()
  })

  it('宽度档位映射到语义 class', () => {
    const w = mountDialog({ size: 'lg' })
    // 语义 class 挂在 el-dialog 根上；stub 无 name 属性，这里直接查 DOM。
    const root = w.find('.fake-dialog')
    expect(root.exists()).toBe(true)
    expect(root.classes().join(' ')).toContain('tg-dialog--lg')
    w.unmount()
  })

  it('Tab 在最后一个可聚焦元素上时回到第一个（焦点陷阱）', async () => {
    const w = mountDialog()
    await w.vm.$nextTick()
    const root = w.find('.fake-dialog').element as HTMLElement
    const inputs = root.querySelectorAll<HTMLElement>('input, button')
    const first = inputs[0]
    const last = inputs[inputs.length - 1]
    last.focus()
    expect(document.activeElement).toBe(last)

    const event = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true })
    last.dispatchEvent(event)
    await w.vm.$nextTick()

    // 焦点应被拉回第一个可聚焦元素，而不是掉到 body。
    expect(document.activeElement).toBe(first)
    w.unmount()
  })

  it('Shift+Tab 在第一个可聚焦元素上时跳到最后一个（反向焦点陷阱）', async () => {
    const w = mountDialog()
    await w.vm.$nextTick()
    const root = w.find('.fake-dialog').element as HTMLElement
    const inputs = root.querySelectorAll<HTMLElement>('input, button')
    const first = inputs[0]
    const last = inputs[inputs.length - 1]
    first.focus()

    const event = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true })
    first.dispatchEvent(event)
    await w.vm.$nextTick()

    expect(document.activeElement).toBe(last)
    w.unmount()
  })

  it('loading 时点确定不重复触发 confirm', async () => {
    const w = mountDialog({ loading: true })
    await w.vm.$nextTick()
    const primary = w.findAll('.el-btn').find((b) => b.text() === '确定')
    expect(primary).toBeTruthy()
    await primary!.trigger('click')
    await w.vm.$nextTick()
    expect(w.emitted('confirm')).toBeUndefined()
    w.unmount()
  })

  it('非 loading 时点确定触发 confirm 并请求关闭', async () => {
    const w = mountDialog()
    await w.vm.$nextTick()
    const primary = w.findAll('.el-btn').find((b) => b.text() === '确定')
    await primary!.trigger('click')
    await w.vm.$nextTick()
    expect(w.emitted('confirm')).toHaveLength(1)
    expect(w.emitted('update:open')?.[0]).toEqual([false])
    w.unmount()
  })

  it('关闭后把焦点还给打开它的元素', async () => {
    const trigger = document.createElement('button')
    trigger.textContent = '打开'
    document.body.appendChild(trigger)
    trigger.focus()
    expect(document.activeElement).toBe(trigger)

    const w = mountDialog()
    await w.vm.$nextTick()
    // 打开时焦点进入弹窗
    expect(document.activeElement).not.toBe(trigger)

    await w.setProps({ open: false })
    await w.vm.$nextTick()
    await new Promise((r) => setTimeout(r, 0))
    await w.vm.$nextTick()

    expect(document.activeElement).toBe(trigger)
    trigger.remove()
    w.unmount()
  })
})
