// @vitest-environment happy-dom
import JSZip from 'jszip'
import { describe, expect, it, vi } from 'vitest'
import {
  attachmentDownloadName,
  fetchOfficePreview,
  fetchOfficePreviewPdf,
  mediaIdFromPath,
  mediaPreviewUrl,
  attachmentInsertHref,
  attachmentKind,
  attachmentKindFor,
  attachmentTable,
  attachmentText,
  docxPlainText,
  isAttachmentAnchor,
  loadAttachment,
  rteAttachmentUploadReject,
} from './rteAttachment'

describe('附件链接', () => {
  it('只接受素材路径和 http 链接', () => {
    expect(attachmentInsertHref('/media/asset-1')).toBe('/media/asset-1')
    expect(attachmentInsertHref('https://files.example.com/a.docx')).toBe('https://files.example.com/a.docx')
    expect(attachmentInsertHref('data:application/pdf;base64,QQ==')).toBeNull()
    expect(attachmentInsertHref('blob:http://localhost/abc')).toBeNull()
    expect(attachmentInsertHref('javascript:alert(1)')).toBeNull()
  })

  it('回形针链接和附件样式都能打开预览', () => {
    expect(isAttachmentAnchor('https://files.example.com/a.pdf', '📎 说明.pdf', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('/media/asset-1', '说明.pdf', 'rte-attachment-link rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://example.com', '普通链接', 'rte-link')).toBe(false)
    expect(isAttachmentAnchor('https://files.example.com/说明.pdf', '说明', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/预算.xlsx', '预算', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/讲解.mp3', '讲解', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/预算.csv', '预算', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/汇报.pptx', '汇报', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/汇报.ppsx', '放映', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/说明.rtf', '说明', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/文稿.odt', '文稿', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/文稿.pages', '文稿', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/书.epub', '书', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/书.azw3', '书', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/书.djvu', '书', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/片.mkv', '片', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.7z', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/稿.wps', '稿', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.zip', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.gz', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.bz2', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.xz', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.tar', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.zst', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.cab', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.lz4', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.lzma', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/盘.dmg', '盘', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.apk', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.deb', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.rpm', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.msi', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.pkg', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.appx', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.ipa', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.aab', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.jar', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.war', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.ear', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.crx', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.xpi', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.vsix', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.nupkg', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.whl', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.gem', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.crate', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.egg', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.conda', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.snap', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.AppImage', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.flatpak', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.phar', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.xapk', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.apks', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.msix', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.appxbundle', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.msixbundle', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.asar', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.snupkg', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.vhdx', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.vhd', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.ova', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.vmdk', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.qcow2', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.vdi', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.vpc', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.msu', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.msp', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.run', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.bin', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.sqsh', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.sfs', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.tgz', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/盘.iso', '盘', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/表.et', '表', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/包.rar', '包', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/片.avi', '片', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/画.cbz', '画', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/书.fb2', '书', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/书.mobi', '书', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/预算.numbers', '预算', 'rte-link')).toBe(true)
    expect(attachmentKind('说明.rtf', '')).toBe('text')
    expect(attachmentKind('宏.docm', '')).toBe('doc')
    expect(isAttachmentAnchor('https://files.example.com/宏.docm', '宏', 'rte-link')).toBe(true)
    expect(isAttachmentAnchor('https://files.example.com/readme.md', '说明', 'rte-link')).toBe(false)
  })

  it('超大文件和网页脚本不能上传，Word 可以', () => {
    expect(rteAttachmentUploadReject('说明.docx', '', 1024)).toBeNull()
    expect(rteAttachmentUploadReject('页.html', 'text/html', 100)).toMatch(/SVG|脚本/)
    // 上传到素材库的附件走系统统一的 100MB 上限。
    expect(rteAttachmentUploadReject('大.zip', 'application/zip', 13 * 1024 * 1024)).toBeNull()
    expect(rteAttachmentUploadReject('大.zip', 'application/zip', 100 * 1024 * 1024 + 1)).toMatch(/100MB/)
  })

  it('CSV 预览成表格，引号里的逗号留在单元格里', () => {
    expect(attachmentTable('名称,金额\n"甲,乙",12\n', '预算.csv')).toEqual([
      ['名称', '金额'],
      ['甲,乙', '12'],
    ])
    expect(attachmentTable('只有一段话', '笔记.txt')).toEqual([])
    expect(attachmentTable('{"a":1,"b":2}', '数据.json')).toEqual([])
    expect(attachmentTable('你好,世界', '笔记.txt')).toEqual([])
    expect(attachmentTable('名称;金额\n甲;1,5\n', '预算.csv')).toEqual([
      ['名称', '金额'],
      ['甲', '1,5'],
    ])
    expect(attachmentTable('名称,说明\n甲,"第一行\n第二行",1\n', '预算.csv')).toEqual([
      ['名称', '说明', ''],
      ['甲', '第一行\n第二行', '1'],
    ])
  })

  it('按文件名和类型判断预览方式', () => {
    expect(attachmentKind('说明.docx', '')).toBe('docx')
    expect(attachmentKind('表.pdf', 'application/pdf')).toBe('pdf')
    expect(attachmentKind('图.png', 'image/png')).toBe('image')
    expect(attachmentKind('旧版.doc', 'application/msword')).toBe('doc')
    expect(attachmentKind('预算.xlsx', '')).toBe('sheet')
    expect(attachmentKind('旧表.xls', 'application/vnd.ms-excel')).toBe('sheet')
    expect(attachmentKind('讲解.mp3', '')).toBe('audio')
    expect(attachmentKind('演示.mp4', 'video/mp4')).toBe('video')
    expect(attachmentKindFor('说明', 'https://files.example.com/a.docx', 'application/octet-stream')).toBe('docx')
    expect(attachmentDownloadName('报告/说明?.pdf')).toBe('报告-说明-.pdf')
  })

  it('国标编码的文本按中文读出，UTF-8 保持原样', async () => {
    const gbk = new Blob([new Uint8Array([0xd6, 0xd0, 0xce, 0xc4])])
    expect(await attachmentText(gbk)).toBe('中文')
    const utf8 = new Blob([new TextEncoder().encode('中文')])
    expect(await attachmentText(utf8)).toBe('中文')
  })

  it('用素材元数据里的签名地址取回文件', async () => {
    const fetchImpl = vi.fn(async (input: string) => {
      if (input === '/api/media/asset-1') {
        return new Response(JSON.stringify({
          previewUrl: '/media/asset-1?exp=10&sig=ab',
          originalName: '说明.txt',
          mimeType: 'text/plain',
        }), { status: 200 })
      }
      if (input === '/api/media/asset-1?exp=10&sig=ab') {
        return new Response('预览正文', { status: 200, headers: { 'Content-Type': 'text/plain' } })
      }
      return new Response('', { status: 404 })
    })
    const loaded = await loadAttachment('/media/asset-1', '说明.txt', { fetch: fetchImpl, token: 'token' })
    expect(loaded.href).toBe('/media/asset-1')
    expect(loaded.kind).toBe('text')
    expect(await loaded.blob.text()).toBe('预览正文')
    expect(fetchImpl).toHaveBeenCalledWith('/api/media/asset-1', {
      headers: { Authorization: 'Bearer token' },
    })
  })

  it('抽出 docx 正文，不带段落属性和域代码', async () => {
    const zip = new JSZip()
    zip.file(
      'word/document.xml',
      '<w:document><w:body>' +
        '<w:p w14:paraId="36F5D964"><w:r><w:instrText>HYPERLINK \\l "section-1"</w:instrText></w:r>' +
        '<w:r><w:t>你好&amp;世界</w:t></w:r></w:p>' +
        '</w:body></w:document>',
    )
    const blob = await zip.generateAsync({ type: 'blob' })
    const text = await docxPlainText(blob)
    expect(text).toContain('你好&世界')
    expect(text).not.toContain('paraId')
    expect(text).not.toContain('HYPERLINK')
  })
})


describe('Office 1:1 预览', () => {
  it('从素材路径里取出 id，并拼出预览地址', () => {
    expect(mediaIdFromPath('/media/asset-1')).toBe('asset-1')
    expect(mediaIdFromPath('/media/asset-1?x=1')).toBe('asset-1')
    expect(mediaIdFromPath('https://example.com/a.docx')).toBeNull()
    expect(mediaPreviewUrl('asset-1')).toBe('/api/media/preview/asset-1')
    expect(mediaPreviewUrl('../etc')).toBeNull()
  })

  it('带令牌取回服务端转换出的 PDF', async () => {
    const fetchImpl = vi.fn(async () => new Response('pdf-bytes', {
      status: 200,
      headers: { 'Content-Type': 'application/pdf' },
    }))
    const blob = await fetchOfficePreviewPdf('/media/asset-1', { fetch: fetchImpl, token: 'token' })
    expect(blob).not.toBeNull()
    expect(await blob!.text()).toBe('pdf-bytes')
    expect(fetchImpl).toHaveBeenCalledWith('/api/media/preview/asset-1', {
      headers: { Authorization: 'Bearer token' },
    })
  })

  it('服务器没有转换器时返回 null，交给调用方回落到简化预览', async () => {
    const missing = vi.fn(async () => new Response('{"code":"office_preview_unavailable"}', {
      status: 501,
      headers: { 'Content-Type': 'application/json' },
    }))
    expect(await fetchOfficePreviewPdf('/media/asset-1', { fetch: missing, token: 'token' })).toBeNull()

    const notPdf = vi.fn(async () => new Response('{}', {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }))
    expect(await fetchOfficePreviewPdf('/media/asset-1', { fetch: notPdf, token: 'token' })).toBeNull()

    // 原样预览失败原因要区分开：服务器没转换器 / 文档转换失败 / 格式不支持
    const failed = vi.fn(async () => new Response('{"code":"office_preview_failed","message":"文档转换失败，已回落到浏览器解析"}', {
      status: 501,
      headers: { 'Content-Type': 'application/json' },
    }))
    const failedResult = await fetchOfficePreview('/media/asset-1', { fetch: failed, token: 'token' })
    expect(failedResult.blob).toBeNull()
    expect(failedResult.reason).toBe('convert-failed')

    const unsupported = vi.fn(async () => new Response('{"code":"office_preview_unsupported"}', {
      status: 415,
      headers: { 'Content-Type': 'application/json' },
    }))
    const unsupportedResult = await fetchOfficePreview('/media/asset-1', { fetch: unsupported, token: 'token' })
    expect(unsupportedResult.reason).toBe('unsupported')

    const ok = await fetchOfficePreview('/media/asset-1', {
      fetch: vi.fn(async () => new Response('pdf', { status: 200, headers: { 'Content-Type': 'application/pdf' } })),
      token: 'token',
    })
    expect(ok.reason).toBe('ok')
    expect(ok.blob).not.toBeNull()

    // 非素材路径：不去请求预览接口
    const unused = vi.fn()
    expect(await fetchOfficePreviewPdf('https://example.com/a.docx', { fetch: unused, token: 'token' })).toBeNull()
    expect(unused).not.toHaveBeenCalled()
  })
})
