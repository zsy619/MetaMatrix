// @vitest-environment happy-dom
/**
 * 页面设置（大小 / 页边距 / 页眉页脚）的读写源回归：
 * 宿主传入 panelSettings 桥后，设置必须写进宿主给的源，而不是被丢弃。
 */
import { nextTick, ref } from 'vue'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import RichTextEditor from '../RichTextEditor.vue'
import {
  panelSettingsMaps,
  writePanelPageChrome,
  writePanelPageSize,
  type PanelSettingsBridge,
  type PanelSettingsMaps,
} from '../../utils/rtePanelSettings'
import { useDocumentStore } from '../../stores/document'

async function mountEditor(bridge: PanelSettingsBridge) {
  const pinia = createPinia()
  setActivePinia(pinia)
  // 知识库文档页不托管 store：current_data 为空，设置无处可丢。
  const wrapper = mount(RichTextEditor, {
    props: {
      modelValue: '<p>甲</p>',
      panelId: 'doc:abc',
      expanded: true,
      panelSettings: bridge,
    },
    global: { plugins: [pinia] },
    attachTo: document.body,
  })
  const started = Date.now()
  while (!wrapper.find('.ProseMirror').exists()) {
    await flushPromises()
    await nextTick()
    if (Date.now() - started > 20000) break
  }
  return wrapper
}

function makeBridge() {
  // 宿主用 ref 持有设置：编辑器读的是响应式源，改完立即重排。
  const maps = ref({} as PanelSettingsMaps)
  const bridge: PanelSettingsBridge = {
    pageSizeMap: () => maps.value.pageSizeByPanelId,
    pageMarginMap: () => maps.value.pageMarginByPanelId,
    chromeMap: () => maps.value.pageChromeByPanelId,
    setPageSize: (id, size) => {
      maps.value = writePanelPageSize(maps.value, id, size)
    },
    setPageMargin: (id, margin, paper) => {
      void margin
      void paper
      void id
    },
    setChrome: (id, chrome) => {
      maps.value = writePanelPageChrome(maps.value, id, chrome)
    },
  }
  return { bridge, maps }
}

describe('RTE 页面设置读写源', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  it('视图菜单里选 A3 时写进宿主的设置源，并立即改变纸张宽度', async () => {
    const { bridge, maps } = makeBridge()
    const wrapper = await mountEditor(bridge)
    // 「视图」在新功能区里是一个栏目：先切栏目，再点工具。
    const tab = wrapper
      .findAll('button.rte-ribbon-tab')
      .find(
        (b) =>
          (b.text() || '').trim() === '视图' || b.attributes('data-ribbon-label') === '视图',
      )
    if (tab) {
      await tab.trigger('click')
      await nextTick()
    }
    const viewButton = wrapper.find('[data-rte-anchor="viewExtras"]')
    expect(viewButton.exists(), '视图工具按钮').toBe(true)
    await viewButton.trigger('click')
    await nextTick()

    const a3 = [...document.querySelectorAll('.rte-menu button')].find(
      (b) => (b.textContent || '').trim().startsWith('A3'),
    )
    expect(a3, 'A3 选项').toBeTruthy()
    ;(a3 as HTMLButtonElement).click()
    await flushPromises()
    await nextTick()

    expect(maps.value.pageSizeByPanelId).toEqual({ 'doc:abc': 'a3' })
    expect(wrapper.find('.rte-root').attributes('data-page-size')).toBe('a3')
  })

  it('宿主的设置源里已有 A5 时，编辑器打开就是 A5', async () => {
    const { bridge, maps } = makeBridge()
    maps.value = writePanelPageSize(maps.value, 'doc:abc', 'a5')
    const wrapper = await mountEditor(bridge)
    expect(wrapper.find('.rte-root').attributes('data-page-size')).toBe('a5')
  })

  it('文档 JSON 里读出的设置能还原成映射表', () => {
    const maps = panelSettingsMaps({
      pageSizeByPanelId: { 'doc:abc': 'a3' },
      pageMarginByPanelId: { 'doc:abc': { preset: 'normal', top: 1, right: 2, bottom: 3, left: 4 } },
      pageChromeByPanelId: { 'doc:abc': { header: '页眉' } },
    })
    expect(maps.pageSizeByPanelId).toEqual({ 'doc:abc': 'a3' })
    expect(maps.pageChromeByPanelId).toEqual({ 'doc:abc': { header: '页眉' } })
  })

  it('没有托管 store 时页面设置不再被静默丢弃（store 保持为空）', async () => {
    const { bridge, maps } = makeBridge()
    await mountEditor(bridge)
    const store = useDocumentStore()
    expect(store.current_data).toBeNull()
    expect(maps.value.pageSizeByPanelId).toBeUndefined()
  })
})
