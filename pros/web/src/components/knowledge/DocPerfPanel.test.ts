// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import DocPerfPanel from './DocPerfPanel.vue'
import { markPerfStage, startPerfSession } from '../../utils/rtePerfSession'
import { resetSaveMetrics } from '../../utils/rtePerfMetrics'

describe('DocPerfPanel', () => {
  it('默认收起，点开后展示三段耗时与保存计数', async () => {
    startPerfSession()
    resetSaveMetrics()
    markPerfStage('firstPaint')
    markPerfStage('editable')
    const wrapper = mount(DocPerfPanel)
    expect(wrapper.find('.doc-perf__panel').exists()).toBe(false)
    await wrapper.find('.doc-perf__chip').trigger('click')
    const text = wrapper.find('.doc-perf__panel').text()
    expect(text).toContain('首屏可见')
    expect(text).toContain('可编辑')
    expect(text).toContain('协同就绪')
    expect(text).toContain('保存次数')
    // 未打点的阶段显示占位符
    expect(wrapper.text()).toContain('—')
    wrapper.unmount()
  })
})
