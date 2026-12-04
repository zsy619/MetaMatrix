// @vitest-environment happy-dom
/**
 * 附件 / 图片节点面板：读节点数据 → 直接预览文件，不涉及文档正文。
 */
import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import JSZip from 'jszip'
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
  attachmentKindFor: vi.fn((name: string) => {
    if (name.endsWith('.png')) return 'image'
    if (name.endsWith('.pdf')) return 'pdf'
    if (name.endsWith('.docx')) return 'docx'
    if (name.endsWith('.xlsx')) return 'sheet'
    if (name.endsWith('.pptx')) return 'slides'
    if (name.endsWith('.md') || name.endsWith('.txt')) return 'text'
    return 'file'
  }),
  attachmentPreviewTooLarge: vi.fn(() => false),
  // 服务端没有 Office 转换器时返回 null，组件会回落到浏览器端解析。
  fetchOfficePreview: vi.fn(async () => ({ blob: null, reason: 'converter-missing', message: '服务器未开启 Office 1:1 转换' })),
  attachmentText: vi.fn(async (blob: Blob) => blob.text()),
  isMarkdownAttachment: vi.fn((name: string) => /\.(md|markdown)$/i.test(name)),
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
    // 默认不最大化：预览在右侧面板区域内，全屏层不出现
    expect(wrapper.find('.kn-att__overlay').exists()).toBe(false)
    expect(wrapper.find('.kn-att__thumb img').attributes('src')).toBe('blob:xx')
    expect(wrapper.text()).toContain('shot.png')
    // 面板给出文件链接地址
    expect(wrapper.find('.kn-att__link-url').text()).toContain('/media/m1')
  })

  it('点「最大化预览」按钮才弹出全屏预览层', async () => {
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
    expect(wrapper.find('.kn-att__overlay').exists()).toBe(false)

    const maximize = wrapper.findAll('button').find((btn) => btn.text().includes('最大化预览'))
    expect(maximize).toBeTruthy()
    await maximize!.trigger('click')
    await wrapper.vm.$nextTick()
    expect(wrapper.find('.kn-att__overlay').exists()).toBe(true)
    expect(wrapper.find('.kn-att__overlay img').attributes('src')).toBe('blob:xx')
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

  it('docx / xlsx / pptx 文件节点能在线预览', async () => {
    const { getNodeData } = await import('../../api/knowledge')
    const { loadAttachment } = await import('../../utils/rteAttachment')
    const docx = await new JSZip()
      .file(
        'word/document.xml',
        `<?xml version="1.0" encoding="UTF-8"?>
        <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
          <w:body><w:p><w:r><w:t>在线预览正文</w:t></w:r></w:p></w:body>
        </w:document>`,
      )
      .generateAsync({ type: 'blob' })
    const xlsx = await new JSZip()
      .file(
        'xl/workbook.xml',
        `<?xml version="1.0" encoding="UTF-8"?>
        <workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
          xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
          <sheets>
            <sheet name="明细" sheetId="1" r:id="rId1"/>
            <sheet name="汇总" sheetId="2" r:id="rId2"/>
          </sheets>
        </workbook>`,
      )
      .file(
        'xl/_rels/workbook.xml.rels',
        `<?xml version="1.0" encoding="UTF-8"?>
        <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
          <Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/>
          <Relationship Id="rId2" Type="worksheet" Target="worksheets/sheet2.xml"/>
        </Relationships>`,
      )
      .file(
        'xl/worksheets/sheet1.xml',
        `<?xml version="1.0" encoding="UTF-8"?>
        <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
          <sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>单元格</t></is></c></row></sheetData>
        </worksheet>`,
      )
      .file(
        'xl/worksheets/sheet2.xml',
        `<?xml version="1.0" encoding="UTF-8"?>
        <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
          <sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>合计</t></is></c></row></sheetData>
        </worksheet>`,
      )
      .generateAsync({ type: 'blob' })
    const pptx = await new JSZip()
      .file(
        'ppt/presentation.xml',
        `<?xml version="1.0" encoding="UTF-8"?>
        <p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
          xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
          <p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst>
        </p:presentation>`,
      )
      .file(
        'ppt/_rels/presentation.xml.rels',
        `<?xml version="1.0" encoding="UTF-8"?>
        <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
          <Relationship Id="rId1" Type="slide" Target="slides/slide1.xml"/>
        </Relationships>`,
      )
      .file(
        'ppt/slides/slide1.xml',
        `<?xml version="1.0" encoding="UTF-8"?>
        <p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
          xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
          <p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>幻灯片标题</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld>
        </p:sld>`,
      )
      .generateAsync({ type: 'blob' })

    vi.mocked(getNodeData).mockResolvedValue({
      nodeId: 'n1',
      kind: 'attachment',
      data: {
        files: [
          { path: '/media/a.docx', name: 'a.docx', size: 1024, mime: '' },
          { path: '/media/b.xlsx', name: 'b.xlsx', size: 1024, mime: '' },
          { path: '/media/c.pptx', name: 'c.pptx', size: 1024, mime: '' },
        ],
      },
    })
    vi.mocked(loadAttachment).mockImplementation(async (_href: string, nameHint = '') => {
      const blob = nameHint.endsWith('.xlsx') ? xlsx : nameHint.endsWith('.pptx') ? pptx : docx
      return { name: nameHint, mime: '', href: '', blob, kind: 'docx' } as never
    })

    const wrapper = mount(AttachmentPanel, {
      props: { projectId: 'p1', node },
      global: { stubs },
    })
    await new Promise((resolve) => setTimeout(resolve, 80))
    await wrapper.vm.$nextTick()

    // 默认选中第一个文件：docx
    expect(wrapper.find('.kn-office__html').html()).toContain('在线预览正文')

    // 切到 xlsx：出现工作表页签
    await wrapper.findAll('.kn-att__list-item')[1]!.trigger('click')
    await new Promise((resolve) => setTimeout(resolve, 80))
    await wrapper.vm.$nextTick()
    expect(wrapper.find('.kn-office__tab').text()).toBe('明细')
    expect(wrapper.find('.kn-office__html').html()).toContain('单元格')

    // 切到 pptx：出现幻灯片
    await wrapper.findAll('.kn-att__list-item')[2]!.trigger('click')
    await new Promise((resolve) => setTimeout(resolve, 80))
    await wrapper.vm.$nextTick()
    expect(wrapper.find('.kn-office__slide').exists()).toBe(true)
    expect(wrapper.find('.kn-office__slide-canvas').html()).toContain('幻灯片标题')
  })

  it('Markdown 文件节点渲染成排版后的 HTML，并可切回源码', async () => {
    const { getNodeData } = await import('../../api/knowledge')
    const { loadAttachment } = await import('../../utils/rteAttachment')
    const source = '# 标题一\n\n正文一段 **加粗**。\n'
    vi.mocked(getNodeData).mockResolvedValue({
      nodeId: 'n1',
      kind: 'attachment',
      data: { files: [{ path: '/media/a.md', name: 'a.md', size: 64, mime: 'text/markdown' }] },
    })
    vi.mocked(loadAttachment).mockImplementation(async () => ({
      name: 'a.md',
      mime: 'text/markdown',
      href: '/media/a.md',
      blob: new Blob([source], { type: 'text/markdown' }),
      kind: 'text',
    }) as never)

    const wrapper = mount(AttachmentPanel, {
      props: { projectId: 'p1', node },
      global: { stubs },
    })
    await new Promise((resolve) => setTimeout(resolve, 80))
    await wrapper.vm.$nextTick()

    // 右侧内嵌区里是渲染后的 HTML，不是纯文本源码
    expect(wrapper.find('.kn-att__overlay').exists()).toBe(false)
    expect(wrapper.find('.kn-att__thumb-md-body').exists()).toBe(true)
    const preview = wrapper.find('.mmd-preview__body').html()
    expect(preview).toContain('<h1>标题一</h1>')
    expect(preview).toContain('<strong>加粗</strong>')
  })

  it('Markdown 全屏预览层里可切回源码视图', async () => {
    const { getNodeData } = await import('../../api/knowledge')
    const { loadAttachment } = await import('../../utils/rteAttachment')
    const source = '# 标题一\n\n正文一段 **加粗**。\n'
    vi.mocked(getNodeData).mockResolvedValue({
      nodeId: 'n1',
      kind: 'attachment',
      data: { files: [{ path: '/media/a.md', name: 'a.md', size: 64, mime: 'text/markdown' }] },
    })
    vi.mocked(loadAttachment).mockImplementation(async () => ({
      name: 'a.md',
      mime: 'text/markdown',
      href: '/media/a.md',
      blob: new Blob([source], { type: 'text/markdown' }),
      kind: 'text',
    }) as never)

    const wrapper = mount(AttachmentPanel, {
      props: { projectId: 'p1', node },
      global: { stubs },
    })
    await new Promise((resolve) => setTimeout(resolve, 80))
    await wrapper.vm.$nextTick()

    const maximize = wrapper.findAll('button').find((btn) => btn.text().includes('最大化预览'))
    await maximize!.trigger('click')
    await wrapper.vm.$nextTick()
    expect(wrapper.find('.kn-att__markdown').exists()).toBe(true)
    // 切到源码视图能看到原始 Markdown
    const sourceTab = wrapper.findAll('.mmd-preview__seg button')[1]
    expect(sourceTab?.exists()).toBe(true)
    await sourceTab!.trigger('click')
    await wrapper.vm.$nextTick()
    expect(wrapper.find('.mmd-preview__source').text()).toContain('# 标题一')
  })

  it('Office 文件的缩略预览区撑满面板高度（不留上下空白）', async () => {
    const { getNodeData } = await import('../../api/knowledge')
    const { loadAttachment } = await import('../../utils/rteAttachment')
    const docx = await new JSZip()
      .file(
        'word/document.xml',
        `<?xml version="1.0" encoding="UTF-8"?>
        <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
          <w:body><w:p><w:r><w:t>正文</w:t></w:r></w:p></w:body>
        </w:document>`,
      )
      .generateAsync({ type: 'blob' })
    vi.mocked(getNodeData).mockResolvedValue({
      nodeId: 'n1',
      kind: 'attachment',
      data: { files: [{ path: '/media/a.docx', name: 'a.docx', size: 1024, mime: '' }] },
    })
    vi.mocked(loadAttachment).mockImplementation(async () => ({
      name: 'a.docx',
      mime: '',
      href: '',
      blob: docx,
      kind: 'docx',
    }) as never)
    const wrapper = mount(AttachmentPanel, {
      props: { projectId: 'p1', node },
      global: { stubs },
    })
    await new Promise((resolve) => setTimeout(resolve, 80))
    await wrapper.vm.$nextTick()
    // Office 类型走「撑满」修饰类：内嵌预览高度 = 面板高度
    expect(wrapper.find('.kn-att__thumb').classes()).toContain('kn-att__thumb--fill')
  })

  it('PDF 在右侧区域内用 iframe 内嵌预览，不弹全屏层', async () => {
    const { getNodeData } = await import('../../api/knowledge')
    const { loadAttachment } = await import('../../utils/rteAttachment')
    vi.mocked(getNodeData).mockResolvedValue({
      nodeId: 'n1',
      kind: 'attachment',
      data: { files: [{ path: '/media/a.pdf', name: 'a.pdf', size: 2048, mime: 'application/pdf' }] },
    })
    vi.mocked(loadAttachment).mockImplementation(async () => ({
      name: 'a.pdf',
      mime: 'application/pdf',
      href: '/media/a.pdf',
      blob: new Blob(['%PDF-1.4'], { type: 'application/pdf' }),
      kind: 'pdf',
    }) as never)
    const wrapper = mount(AttachmentPanel, {
      props: { projectId: 'p1', node },
      global: { stubs },
    })
    await new Promise((resolve) => setTimeout(resolve, 80))
    await wrapper.vm.$nextTick()
    expect(wrapper.find('.kn-att__overlay').exists()).toBe(false)
    expect(wrapper.find('.kn-att__thumb iframe').exists()).toBe(true)
    expect(wrapper.find('.kn-att__thumb').classes()).toContain('kn-att__thumb--fill')
  })

  it('纯文本文件在右侧区域内内嵌显示，不弹全屏层', async () => {
    const { getNodeData } = await import('../../api/knowledge')
    const { loadAttachment } = await import('../../utils/rteAttachment')
    vi.mocked(getNodeData).mockResolvedValue({
      nodeId: 'n1',
      kind: 'attachment',
      data: { files: [{ path: '/media/a.txt', name: 'a.txt', size: 32, mime: 'text/plain' }] },
    })
    vi.mocked(loadAttachment).mockImplementation(async () => ({
      name: 'a.txt',
      mime: 'text/plain',
      href: '/media/a.txt',
      blob: new Blob(['纯文本正文一行'], { type: 'text/plain' }),
      kind: 'text',
    }) as never)
    const wrapper = mount(AttachmentPanel, {
      props: { projectId: 'p1', node },
      global: { stubs },
    })
    await new Promise((resolve) => setTimeout(resolve, 80))
    await wrapper.vm.$nextTick()
    expect(wrapper.find('.kn-att__overlay').exists()).toBe(false)
    expect(wrapper.find('.kn-att__thumb-text pre').text()).toContain('纯文本正文一行')
  })

  it('加载态用登录页的九宫格动画，而不是一行灰字', async () => {
    const { getNodeData } = await import('../../api/knowledge')
    const { loadAttachment } = await import('../../utils/rteAttachment')
    // 让字节读取一直挂着，停在「文档加载中」状态。
    vi.mocked(getNodeData).mockResolvedValue({
      nodeId: 'n1',
      kind: 'attachment',
      data: { files: [{ path: '/media/a.pdf', name: 'a.pdf', size: 2048, mime: 'application/pdf' }] },
    })
    vi.mocked(loadAttachment).mockImplementation(
      () => new Promise(() => {}) as never,
    )
    const wrapper = mount(AttachmentPanel, {
      props: { projectId: 'p1', node },
      global: { stubs },
    })
    await new Promise((resolve) => setTimeout(resolve, 80))
    await wrapper.vm.$nextTick()
    // 九宫格动画 + 文案，而不是原来的「PDF 加载中…」灰字
    expect(wrapper.find('.brand-matrix').exists()).toBe(true)
    expect(wrapper.findAll('.brand-matrix__cell')).toHaveLength(9)
    expect(wrapper.find('.brand-matrix__label').text()).toContain('PDF 加载中')
  })
})
