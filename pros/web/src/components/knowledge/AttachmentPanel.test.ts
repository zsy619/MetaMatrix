// @vitest-environment happy-dom
/**
 * 附件 / 图片节点面板：读节点数据 → 直接预览文件，不涉及文档正文。
 */
import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import AttachmentPanel from './AttachmentPanel.vue'

vi.mock('../../api/knowledge', () => ({
  getNodeData: vi.fn(),
}))
vi.mock('../../utils/mediaThumb', () => ({
  mediaThumbState: vi.fn(),
  ensureMediaThumb: vi.fn(),
  retryMediaThumb: vi.fn(),
}))
vi.mock('../../utils/rteAttachment', () => ({
  attachmentKindFor: vi.fn((name: string) => (name.endsWith('.png') ? 'image' : 'file')),
  loadAttachment: vi.fn(),
  downloadAttachment: vi.fn(),
}))

const stubs = {
  'el-icon': { template: '<i><slot /></i>' },
  'el-button': { template: '<button @click="$emit(\'click\')"><slot /></button>' },
}

const node = {
  id: 'n1',
  projectId: 'p1',
  parentId: null,
  nodeType: 'attachment',
  documentId: null,
  title: 'shot.png',
  sortOrder: 0,
  icon: '🖼️',
  alias: '',
  summary: '',
  pinyin: '',
  visibility: 'space',
  allowedUsers: '',
  favorite: false,
  locked: false,
  trashedAt: null,
  archivedAt: null,
  documentCanvasType: '',
  documentTemplateId: '',
  createdAt: '',
  updatedAt: '',
} as never

describe('附件面板', () => {
  it('图片节点渲染 img 预览，且不加载文档正文', async () => {
    const { getNodeData } = await import('../../api/knowledge')
    const { mediaThumbState } = await import('../../utils/mediaThumb')
    vi.mocked(getNodeData).mockResolvedValue({
      nodeId: 'n1',
      kind: 'attachment',
      data: { files: [{ path: '/media/m1', name: 'shot.png', size: 2048, mime: 'image/png' }] },
    })
    vi.mocked(mediaThumbState).mockReturnValue({ status: 'ready', url: 'blob:xx', error: '' })
    const wrapper = mount(AttachmentPanel, {
      props: { projectId: 'p1', node },
      global: { stubs },
    })
    await wrapper.vm.$nextTick()
    await new Promise((resolve) => setTimeout(resolve, 0))
    // 预览默认最大化：打开节点即有全屏预览层
    expect(wrapper.find('.kn-att__overlay').exists()).toBe(true)
    expect(wrapper.find('.kn-att__overlay img').attributes('src')).toBe('blob:xx')
    expect(wrapper.text()).toContain('shot.png')
    // 面板给出文件链接地址
    expect(wrapper.find('.kn-att__link-url').text()).toContain('/media/m1')
  })

  it('节点数据里没有文件时给出空态提示', async () => {
    const { getNodeData } = await import('../../api/knowledge')
    vi.mocked(getNodeData).mockResolvedValue({ nodeId: 'n1', kind: 'attachment', data: { files: [] } })
    const wrapper = mount(AttachmentPanel, {
      props: { projectId: 'p1', node },
      global: { stubs },
    })
    await wrapper.vm.$nextTick()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(wrapper.text()).toContain('这个文件节点里没有文件')
  })
})
