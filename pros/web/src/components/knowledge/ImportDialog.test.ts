// @vitest-environment happy-dom
/**
 * 文件导入面板：在线文档 / 文件附件 双模式。
 */
import { describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import ImportDialog from './ImportDialog.vue'

vi.mock('../../api/knowledge_v5', () => ({
  importKnowledgeFiles: vi.fn(),
  importKnowledgeMediaNode: vi.fn(),
  previewImport: vi.fn(),
  preflightKnowledgeImportFiles: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('../../api/mediaUpload', () => ({
  uploadMediaFile: vi.fn(),
}))
vi.mock('../../api/knowledge', () => ({
  importFeishuDocs: vi.fn(),
  importFeishuSpace: vi.fn(),
  importNotionZip: vi.fn(),
  createKbImportJob: vi.fn().mockResolvedValue({ id: 'job-1', status: 'running' }),
  updateKbImportJob: vi.fn().mockResolvedValue({ id: 'job-1', status: 'succeeded' }),
  listKbImportJobs: vi.fn().mockResolvedValue([]),
  resumeKbImportJob: vi.fn(),
  cancelKbImportJob: vi.fn(),
  createKnowledgeNode: vi.fn(),
  saveNodeData: vi.fn(),
}))

const stubs = {
  'el-dialog': { template: '<div><slot /><slot name="footer" /></div>' },
  'el-icon': { template: '<i><slot /></i>' },
  'el-button': { template: '<button @click="$emit(\'click\')"><slot /></button>' },
  'el-radio-group': { template: '<div><slot /></div>' },
  'el-radio-button': { template: '<span><slot /></span>' },
  'el-input': {
    props: ['modelValue'],
    template: '<input :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
  },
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
    await flushPromises()
    expect(importKnowledgeFiles).toHaveBeenCalled()
  })

  it('文件模式：先上传附件库，再挂成文件链接节点', async () => {
    const { uploadMediaFile } = await import('../../api/mediaUpload')
    const { importKnowledgeMediaNode } = await import('../../api/knowledge_v5')
    vi.mocked(uploadMediaFile).mockResolvedValue({
      id: 'm1',
      insertedPath: '/media/m1',
      previewUrl: '/media/m1',
      sha256: 'x',
      created: true,
    })
    vi.mocked(importKnowledgeMediaNode).mockResolvedValue({ id: 'n2' } as never)
    const wrapper = mount(ImportDialog, {
      props: { projectId: 'p1', initialFiles: [makeFile('b.zip')] },
      global: { stubs },
    })
    await wrapper.findAll('button').filter((b) => b.text() === '开始导入')[0].trigger('click')
    await flushPromises()
    expect(uploadMediaFile).toHaveBeenCalled()
    expect(importKnowledgeMediaNode).toHaveBeenCalledWith(
      'p1',
      expect.objectContaining({ title: 'b.zip', path: '/media/m1', filename: 'b.zip', spaceId: null }),
    )
  })

  it('图片按图片文件导入：不建文档，只挂文件链接节点', async () => {
    const { uploadMediaFile } = await import('../../api/mediaUpload')
    const { importKnowledgeMediaNode } = await import('../../api/knowledge_v5')
    vi.mocked(uploadMediaFile).mockResolvedValue({
      id: 'm2',
      insertedPath: '/media/m2',
      previewUrl: '/media/m2',
      sha256: 'y',
      created: true,
    })
    vi.mocked(importKnowledgeMediaNode).mockResolvedValue({ id: 'n3' } as never)
    const wrapper = mount(ImportDialog, {
      props: { projectId: 'p1', initialFiles: [makeFile('shot.png', 'image/png')] },
      global: { stubs },
    })
    // 图片默认就是「图片」模式，界面提示不插入文档
    expect(wrapper.text()).toContain('图片会作为图片文件上传，直接预览，不插入任何文档')
    await wrapper.findAll('button').filter((b) => b.text() === '开始导入')[0].trigger('click')
    await flushPromises()
    expect(importKnowledgeMediaNode).toHaveBeenCalledWith(
      'p1',
      expect.objectContaining({ title: 'shot.png', path: '/media/m2', mimeType: 'image/png', spaceId: null }),
    )
  })

  it('导入时带上当前知识库：文件与在线文档都落到选中的知识库', async () => {
    const { importKnowledgeFiles } = await import('../../api/knowledge_v5')
    const { importKnowledgeMediaNode } = await import('../../api/knowledge_v5')
    vi.mocked(importKnowledgeFiles).mockResolvedValue([
      { filename: 'a.md', nodeId: 'n1', title: 'a', error: '' },
    ])
    vi.mocked(importKnowledgeMediaNode).mockResolvedValue({ id: 'n9' } as never)
    const wrapper = mount(ImportDialog, {
      props: { projectId: 'p1', spaceId: 'space-9', initialFiles: [makeFile('a.md')] },
      global: { stubs },
    })
    await wrapper.findAll('button').filter((b) => b.text() === '开始导入')[0].trigger('click')
    await flushPromises()
    expect(importKnowledgeFiles).toHaveBeenCalledWith('p1', expect.any(Array), null, 'space-9')
  })

  it('飞书文档来源：一次提交多个链接', async () => {
    const { importFeishuDocs } = await import('../../api/knowledge')
    vi.mocked(importFeishuDocs).mockResolvedValue({
      results: [{ title: '飞书文档 A', token: 't1', nodeId: 'n1', error: '', note: '' }],
    })
    const wrapper = mount(ImportDialog, {
      props: {
        projectId: 'p1',
        initialSource: 'feishuDoc',
        initialFeishuLinks: 'https://a.feishu.cn/docx/aaa\nhttps://a.feishu.cn/docx/bbb',
      },
      global: { stubs },
    })
    const button = wrapper.findAll('button').filter((b) => b.text() === '导入飞书文档')[0]
    await button.trigger('click')
    await flushPromises()
    expect(importFeishuDocs).toHaveBeenCalledWith(
      'p1',
      ['https://a.feishu.cn/docx/aaa', 'https://a.feishu.cn/docx/bbb'],
      null,
      null,
    )
  })

  it('飞书知识空间来源：提交空间链接', async () => {
    const { importFeishuSpace } = await import('../../api/knowledge')
    vi.mocked(importFeishuSpace).mockResolvedValue({ imported: 1, results: [] })
    const wrapper = mount(ImportDialog, {
      props: {
        projectId: 'p1',
        initialSource: 'feishuSpace',
        initialFeishuSpace: 'https://a.feishu.cn/wiki/spc123',
      },
      global: { stubs },
    })
    const button = wrapper.findAll('button').filter((b) => b.text() === '导入知识空间')[0]
    await button.trigger('click')
    await flushPromises()
    expect(importFeishuSpace).toHaveBeenCalledWith('p1', 'https://a.feishu.cn/wiki/spc123', null, null)
  })

  it('在线文档模式与飞书导入一样传入父节点，并回传新建节点', async () => {
    const { importKnowledgeFiles } = await import('../../api/knowledge_v5')
    vi.mocked(importKnowledgeFiles).mockResolvedValue([
      { filename: 'a.md', nodeId: 'n1', title: 'a', error: '' },
    ])
    const wrapper = mount(ImportDialog, {
      props: { projectId: 'p1', parentId: 'folder-1', initialFiles: [makeFile('a.md')] },
      global: { stubs },
    })
    await wrapper.findAll('button').filter((b) => b.text() === '开始导入')[0].trigger('click')
    await flushPromises()
    expect(importKnowledgeFiles).toHaveBeenCalledWith('p1', expect.any(Array), 'folder-1', null)
    expect(wrapper.emitted('imported')?.[0]?.[0]).toEqual([
      expect.objectContaining({ id: 'n1', nodeType: 'doc' }),
    ])
    expect(wrapper.emitted('close')).toBeTruthy()
  })

  it('飞书文档导入把节点挂到传入的父节点下，并回传新建节点', async () => {
    const { importFeishuDocs } = await import('../../api/knowledge')
    vi.mocked(importFeishuDocs).mockResolvedValue({
      results: [{ title: '飞书文档 A', token: 't1', nodeId: 'n1', error: '', note: '' }],
    })
    const wrapper = mount(ImportDialog, {
      props: {
        projectId: 'p1',
        parentId: 'folder-1',
        initialSource: 'feishuDoc',
        initialFeishuLinks: 'https://a.feishu.cn/docx/aaa',
      },
      global: { stubs },
    })
    await wrapper.findAll('button').filter((b) => b.text() === '导入飞书文档')[0].trigger('click')
    await flushPromises()
    expect(importFeishuDocs).toHaveBeenCalledWith(
      'p1',
      ['https://a.feishu.cn/docx/aaa'],
      'folder-1',
      null,
    )
    expect(wrapper.emitted('imported')?.[0]?.[0]).toEqual([
      expect.objectContaining({ id: 'n1', nodeType: 'doc', title: '飞书文档 A' }),
    ])
    expect(wrapper.emitted('close')).toBeTruthy()
  })

  it('飞书部分失败时仍刷新已成功的节点，不关闭面板', async () => {
    const { importFeishuDocs } = await import('../../api/knowledge')
    vi.mocked(importFeishuDocs).mockResolvedValue({
      results: [
        { title: '成功篇', token: 't1', nodeId: 'n1', error: '', note: '' },
        { title: '失败篇', token: 't2', nodeId: '', error: '无权限', note: '' },
      ],
    })
    const wrapper = mount(ImportDialog, {
      props: {
        projectId: 'p1',
        parentId: 'folder-1',
        initialSource: 'feishuDoc',
        initialFeishuLinks: 'https://a.feishu.cn/docx/aaa\nhttps://a.feishu.cn/docx/bbb',
      },
      global: { stubs },
    })
    await wrapper.findAll('button').filter((b) => b.text() === '导入飞书文档')[0].trigger('click')
    await flushPromises()
    expect(wrapper.emitted('imported')?.[0]?.[0]).toEqual([
      expect.objectContaining({ id: 'n1', title: '成功篇' }),
    ])
    expect(wrapper.emitted('close')).toBeFalsy()
  })

  it('飞书知识空间文件节点按附件回传，并挂到传入的父节点', async () => {
    const { importFeishuSpace } = await import('../../api/knowledge')
    vi.mocked(importFeishuSpace).mockResolvedValue({
      imported: 1,
      results: [
        { title: '合同.pdf', token: 'file1', nodeId: 'att-1', error: '', note: '已保存到个人附件库' },
      ],
    })
    const wrapper = mount(ImportDialog, {
      props: {
        projectId: 'p1',
        parentId: 'folder-1',
        initialSource: 'feishuSpace',
        initialFeishuSpace: 'https://a.feishu.cn/wiki/spc123',
      },
      global: { stubs },
    })
    await wrapper.findAll('button').filter((b) => b.text() === '导入知识空间')[0].trigger('click')
    await flushPromises()
    expect(importFeishuSpace).toHaveBeenCalledWith('p1', 'https://a.feishu.cn/wiki/spc123', 'folder-1', null)
    expect(wrapper.emitted('imported')?.[0]?.[0]).toEqual([
      expect.objectContaining({ id: 'att-1', title: '合同.pdf', nodeType: 'attachment' }),
    ])
    expect(wrapper.emitted('close')).toBeTruthy()
  })

  it('飞书知识空间部分失败时刷新已成功的附件节点，不关面板', async () => {
    const { importFeishuSpace } = await import('../../api/knowledge')
    vi.mocked(importFeishuSpace).mockResolvedValue({
      imported: 1,
      results: [
        { title: '合同.pdf', token: 'file1', nodeId: 'att-1', error: '', note: '已保存到个人附件库' },
        { title: '思维导图', token: 'mind1', nodeId: '', error: '暂不支持的节点类型：mindnote，无法导入个人附件库', note: '' },
      ],
    })
    const wrapper = mount(ImportDialog, {
      props: {
        projectId: 'p1',
        parentId: 'folder-1',
        initialSource: 'feishuSpace',
        initialFeishuSpace: 'spc123',
      },
      global: { stubs },
    })
    await wrapper.findAll('button').filter((b) => b.text() === '导入知识空间')[0].trigger('click')
    await flushPromises()
    expect(wrapper.emitted('imported')?.[0]?.[0]).toEqual([
      expect.objectContaining({ id: 'att-1', nodeType: 'attachment', title: '合同.pdf' }),
    ])
    expect(wrapper.emitted('close')).toBeFalsy()
  })
})
