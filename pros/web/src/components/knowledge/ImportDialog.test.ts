// @vitest-environment happy-dom
/**
 * 文件导入面板：在线文档 / 文件附件 双模式。
 */
import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import ImportDialog from './ImportDialog.vue'

vi.mock('../../api/knowledge_v5', () => ({
  importKnowledgeFiles: vi.fn(),
  importKnowledgeAttachment: vi.fn(),
  previewImport: vi.fn(),
}))
vi.mock('../../api/mediaUpload', () => ({
  uploadMediaFile: vi.fn(),
}))

const stubs = {
  'el-dialog': { template: '<div><slot /><slot name="footer" /></div>' },
  'el-icon': { template: '<i><slot /></i>' },
  'el-button': { template: '<button @click="$emit(\'click\')"><slot /></button>' },
  'el-radio-group': { template: '<div><slot /></div>' },
  'el-radio-button': { template: '<span><slot /></span>' },
}

function makeFile(name: string, type = '') {
  const file = new File(['x'], name, { type })
  Object.defineProperty(file, 'size', { value: 1024 })
  return file
}

describe('文件导入面板', () => {
  it('按扩展名给出默认导入方式', () => {
    const wrapper = mount(ImportDialog, {
      props: {
        projectId: 'p1',
        initialFiles: [makeFile('a.md'), makeFile('b.zip')],
      },
      global: { stubs },
    })
    expect(wrapper.text()).toContain('a.md')
    expect(wrapper.text()).toContain('b.zip')
  })

  it('在线文档模式走批量导入接口', async () => {
    const { importKnowledgeFiles } = await import('../../api/knowledge_v5')
    vi.mocked(importKnowledgeFiles).mockResolvedValue([
      { filename: 'a.md', nodeId: 'n1', title: 'a', error: '' },
    ])
    const wrapper = mount(ImportDialog, {
      props: { projectId: 'p1', initialFiles: [makeFile('a.md')] },
      global: { stubs },
    })
    await wrapper.findAll('button').filter((b) => b.text() === '开始导入')[0].trigger('click')
    expect(importKnowledgeFiles).toHaveBeenCalled()
  })

  it('文件模式先上传素材库再建附件节点', async () => {
    const { importKnowledgeAttachment } = await import('../../api/knowledge_v5')
    const { uploadMediaFile } = await import('../../api/mediaUpload')
    vi.mocked(uploadMediaFile).mockResolvedValue({
      id: 'm1',
      insertedPath: '/media/m1',
      previewUrl: '/media/m1',
      sha256: 'x',
      created: true,
    })
    vi.mocked(importKnowledgeAttachment).mockResolvedValue({ id: 'n2' } as never)
    const wrapper = mount(ImportDialog, {
      props: { projectId: 'p1', initialFiles: [makeFile('b.zip')] },
      global: { stubs },
    })
    await wrapper.findAll('button').filter((b) => b.text() === '开始导入')[0].trigger('click')
    expect(uploadMediaFile).toHaveBeenCalled()
    expect(importKnowledgeAttachment).toHaveBeenCalledWith(
      'p1',
      expect.objectContaining({ path: '/media/m1', filename: 'b.zip' }),
    )
  })
})
