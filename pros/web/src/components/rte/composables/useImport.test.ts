// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { nextTick, shallowRef } from 'vue'
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { Table } from '@tiptap/extension-table'
import { TableRow } from '@tiptap/extension-table-row'
import { TableCell } from '@tiptap/extension-table-cell'
import { TableHeader } from '@tiptap/extension-table-header'
import { TaskList, TaskItem } from '@tiptap/extension-list'
import TextAlign from '@tiptap/extension-text-align'
import { useImport } from './useImport'

const fixture = readFileSync(resolve(process.cwd(), 'src/utils/__fixtures__/markdown-sample.md'), 'utf8')

function createEditor() {
  const element = document.createElement('div')
  document.body.appendChild(element)
  return new Editor({
    element,
    extensions: [
      StarterKit.configure({ codeBlock: false }),
      Table,
      TableRow,
      TableHeader,
      TableCell,
      TaskList,
      TaskItem,
      TextAlign.configure({ types: ['paragraph', 'heading'] }),
    ],
    content: '<p>原有正文</p><p>第二段</p>',
  })
}

function setup() {
  const editor = shallowRef<Editor | undefined>(createEditor())
  const api = useImport({ editor, closeMore: () => {} })
  return { editor, api }
}

describe('导入 Markdown：所见即所得预览', () => {
  it('选文件后先出预览，不直接落库', () => {
    const { editor, api } = setup()
    api.openMarkdownImport(fixture, '参考指南.md')
    expect(api.markdownImportOpen.value).toBe(true)
    expect(api.markdownFileName.value).toBe('参考指南.md')
    expect(api.markdownHtml.value).toContain('<table>')
    expect(api.markdownStats.value).toMatch(/个标题/)
    // 预览阶段编辑器内容还没变
    expect(editor.value!.getText()).toContain('原有正文')
    expect(editor.value!.getText()).not.toContain('GitHub Telegram')
    api.closeMarkdownImport()
    expect(api.markdownImportOpen.value).toBe(false)
    editor.value!.destroy()
  })

  it('「替换全文」用预览结果覆盖正文', () => {
    const { editor, api } = setup()
    api.openMarkdownImport(fixture, '参考指南.md')
    api.confirmMarkdownImport('replace')
    const text = editor.value!.getText()
    expect(text).not.toContain('原有正文')
    expect(text).toContain('GitHub Telegram')
    expect(editor.value!.getJSON()).toMatchObject({
      content: expect.arrayContaining([expect.objectContaining({ type: 'table' })]),
    })
    expect(api.markdownImportOpen.value).toBe(false)
    editor.value!.destroy()
  })

  it('「插入到光标」把内容插到光标处并保留原正文', () => {
    const { editor, api } = setup()
    // 光标停在第一段末尾（段落起点 1 + 4 个字）
    editor.value!.commands.setTextSelection(5)
    api.openMarkdownImport('# 小标题\n\n正文一段', 'a.md')
    api.confirmMarkdownImport('cursor')
    const text = editor.value!.getText()
    expect(text).toContain('原有正文')
    expect(text).toContain('第二段')
    expect(text).toContain('小标题')
    expect(text.indexOf('原有正文')).toBeLessThan(text.indexOf('小标题'))
    expect(editor.value!.getJSON()).toMatchObject({
      content: expect.arrayContaining([expect.objectContaining({ type: 'heading' })]),
    })
    editor.value!.destroy()
  })

  it('「追加到文末」把内容接在正文之后', () => {
    const { editor, api } = setup()
    api.openMarkdownImport('## 附录标题', 'b.md')
    api.confirmMarkdownImport('append')
    const text = editor.value!.getText()
    expect(text.indexOf('原有正文')).toBeLessThan(text.indexOf('附录标题'))
    editor.value!.destroy()
  })

  it('Markdown 实时预览：源码可改，预览即时刷新', async () => {
    const { editor, api } = setup()
    api.openMarkdownPreview('<h1>旧标题</h1><p>正文一段</p>', '当前正文')
    expect(api.markdownMode.value).toBe('preview')
    expect(api.markdownImportOpen.value).toBe(true)
    expect(api.markdownSource.value).toContain('# 旧标题')
    expect(api.markdownHtml.value).toContain('旧标题')

    // 改源码 → 右侧预览实时刷新（无需再点任何按钮）
    api.markdownSource.value = '## 改过的标题\n\n- 一项\n- 两项'
    await nextTick()
    expect(api.markdownHtml.value).toContain('改过的标题')
    expect(api.markdownHtml.value).toContain('<li')
    expect(api.markdownStats.value).toMatch(/标题/)
    expect(api.markdownStats.value).toMatch(/列表/)
    editor.value!.destroy()
  })

  it('实时预览里的源码可以直接写回正文', () => {
    const { editor, api } = setup()
    api.openMarkdownPreview('<p>原正文</p>', '当前正文')
    api.markdownSource.value = '# 预览写回'
    api.confirmMarkdownImport('replace')
    expect(editor.value!.getText()).toContain('预览写回')
    expect(editor.value!.getText()).not.toContain('原正文')
    editor.value!.destroy()
  })

  it('当前正文预览不改源码时按正文原 HTML 渲染（1:1）', async () => {
    const { editor, api } = setup()
    const html =
      '<p style="text-align: center">居中段落</p>' +
      '<div data-type="mermaid-block" class="rte-mermaid-block" data-code="flowchart TD&#10;  A --&gt; B"></div>'
    api.openMarkdownPreview(html, '当前正文')
    expect(api.markdownMatchesSource()).toBe(true)
    // 预览直接用正文原 HTML：块级属性（对齐）和流程图都不丢
    expect(api.markdownHtml.value).toContain('text-align: center')
    expect(api.markdownHtml.value).toContain('data-type="mermaid-block"')

    // 改了源码才切到 Markdown 解析结果
    api.markdownSource.value = '## 改过'
    await nextTick()
    expect(api.markdownMatchesSource()).toBe(false)
    expect(api.markdownHtml.value).toContain('改过')
    expect(api.markdownHtml.value).not.toContain('text-align: center')
    editor.value!.destroy()
  })

  it('当前正文预览不改源码时「替换全文」不洗掉块级格式', () => {
    const { editor, api } = setup()
    api.openMarkdownPreview('<p style="text-align: center">居中段落</p>', '当前正文')
    api.confirmMarkdownImport('replace')
    // 落库用的是正文原 HTML（对齐属性还在），不是 Markdown 往返后的结果
    expect(editor.value!.getHTML()).toContain('text-align: center')
    expect(editor.value!.getText()).toContain('居中段落')
    editor.value!.destroy()
  })
})
