// @vitest-environment happy-dom
/**
 * Vue 节点视图（baseEmbed / 未知块）必须真的挂上。
 *
 * 背景：曾经把 `baseEmbed` 的视图写成 `defineAsyncComponent(() => import(...))`，
 * 结果浏览器里报 `Please use the NodeViewWrapper component for your node view.`，
 * 内嵌表格整块退化成静态占位卡片（没有表格、没有刷新按钮）。
 *
 * 根因：`VueNodeViewRenderer` 在 tiptap 侧**同步**读 DOM ——
 * 首次 `render()` 之后立刻取 `renderer.element` 并断言它带 `data-node-view-wrapper`。
 * 异步组件首次渲染只产出空注释节点（`<!---->`），`element` 为 null → tiptap 抛错。
 *
 * 所以这里用真实的 `EditorContent` 挂载（它负责设置 `editor.contentComponent`，
 * 没有它 `VueNodeViewRenderer` 直接返回 `{}`），断言节点视图真的渲染出来了。
 */
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent, h } from 'vue'
import { Editor, EditorContent } from '@tiptap/vue-3'
import StarterKit from '@tiptap/starter-kit'
import { BaseEmbed } from './baseEmbed'
import { RteUnknownBlock } from './rteUnknownBlock'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

async function mountEditor(extensions: unknown[], content: string) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const editor = new Editor({
    element: host,
    extensions: [StarterKit, ...(extensions as never[])],
    content,
  })
  const Wrap = defineComponent({
    setup() {
      return () => h(EditorContent, { editor })
    },
  })
  const wrapper = mount(Wrap)
  await wrapper.vm.$nextTick()
  // 异步组件加载 + 节点视图重建需要几拍
  await new Promise((resolve) => setTimeout(resolve, 300))
  return { editor, wrapper }
}

describe('Vue 节点视图', () => {
  it('baseEmbed 挂上节点视图（DOM 里有 data-node-view-wrapper）', async () => {
    const { editor, wrapper } = await mountEditor(
      [BaseEmbed],
      '<div data-type="baseEmbed" data-project-id="p" data-base-id="b" data-table-id="t"></div>',
    )
    const wrapperEl = editor.view.dom.querySelector('[data-node-view-wrapper]')
    expect(wrapperEl).not.toBeNull()
    expect(wrapperEl?.className).toContain('rte-base-embed')
    // 视图自己的内容（图标 + 标题）也渲染出来了，而不是空壳
    expect(wrapperEl?.querySelector('.rte-base-embed__icon')?.textContent).toBe('📊')
    expect(wrapperEl?.querySelector('.rte-base-embed__title')?.textContent).toBe('多维表格')
    editor.destroy()
    wrapper.unmount()
  })

  it('未知块挂上节点视图', async () => {
    const { editor, wrapper } = await mountEditor(
      [RteUnknownBlock],
      '<div data-type="rteUnknownBlock" data-origin-type="xxx" data-rte-raw="&lt;b&gt;hi&lt;/b&gt;"></div>',
    )
    const wrapperEl = editor.view.dom.querySelector('[data-node-view-wrapper]')
    expect(wrapperEl).not.toBeNull()
    expect(wrapperEl?.querySelector('.rte-unknown-block__badge')?.textContent).toBe('未知组件')
    expect(wrapperEl?.querySelector('.rte-unknown-block__type')?.textContent).toBe('xxx')
    editor.destroy()
    wrapper.unmount()
  })

  it('节点视图的原始 HTML 仍在（保存不丢内容）', async () => {
    const { editor, wrapper } = await mountEditor(
      [RteUnknownBlock],
      '<div data-type="rteUnknownBlock" data-origin-type="xxx" data-rte-raw="&lt;b&gt;hi&lt;/b&gt;"></div>',
    )
    expect(editor.getHTML()).toContain('data-rte-raw')
    editor.destroy()
    wrapper.unmount()
  })
})

/**
 * 防回归：任何 `addNodeView` 里用的视图组件都**不能**是异步组件。
 *
 * `VueNodeViewRenderer` 在 tiptap 侧同步读 DOM（首次 render 后立刻取
 * `renderer.element` 并断言它带 `data-node-view-wrapper`），
 * 异步组件首次渲染只产出空注释节点 → `element` 为 null → tiptap 抛
 * `Please use the NodeViewWrapper component for your node view.`，
 * 节点视图整块失效（退化成 spec 的静态占位）。
 */
describe('节点视图组件不能是异步组件', () => {
  it('src/extensions 下带 addNodeView 的文件都不用 defineAsyncComponent', () => {
    const dir = join(process.cwd(), 'src/extensions')
    const offenders: string[] = []
    for (const name of readdirSync(dir)) {
      if (!name.endsWith('.ts') || name.endsWith('.test.ts')) continue
      const source = readFileSync(join(dir, name), 'utf8')
      if (!source.includes('addNodeView')) continue
      // 只看**代码**，不看注释（注释里提到这个名字是允许的）。
      const code = source
        .split('\n')
        .filter((line) => !line.trim().startsWith('*') && !line.trim().startsWith('//') && !line.trim().startsWith('/*'))
        .join('\n')
      if (/defineAsyncComponent\s*\(/.test(code)) offenders.push(name)
    }
    expect(offenders).toEqual([])
  })
})
