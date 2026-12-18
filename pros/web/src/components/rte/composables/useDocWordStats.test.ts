// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { Table } from '@tiptap/extension-table'
import { TableRow } from '@tiptap/extension-table-row'
import { TableCell } from '@tiptap/extension-table-cell'
import { TableHeader } from '@tiptap/extension-table-header'
import { defineComponent, h, shallowRef } from 'vue'
import { mount } from '@vue/test-utils'
import { useDocWordStats } from './useDocWordStats'

const editors: Editor[] = []
afterEach(() => {
  while (editors.length) editors.pop()?.destroy()
})

function makeEditor(html: string) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const editor = new Editor({
    element: host,
    extensions: [
      StarterKit.configure({ dropcursor: false, undoRedo: false }),
      Table.configure({ resizable: false }),
      TableRow,
      TableHeader,
      TableCell,
    ],
    content: html,
  })
  editors.push(editor)
  return editor
}

async function mountStats(html: string) {
  const editorRef = shallowRef<Editor | undefined>(undefined)
  let api: ReturnType<typeof useDocWordStats> | null = null
  const Host = defineComponent({
    setup() {
      api = useDocWordStats(editorRef)
      return () => h('div')
    },
  })
  const wrapper = mount(Host)
  const editor = makeEditor(html)
  editorRef.value = editor
  await new Promise((resolve) => setTimeout(resolve, 0))
  await api!.refresh()
  return { api: api!, editor, wrapper }
}

describe('useDocWordStats', () => {
  it('统计全文字数、中英分计与表格数', async () => {
    const { api } = await mountStats(
      '<p>你好世界</p><p>hello world</p><table><tbody><tr><td><p>a</p></td></tr></tbody></table>',
    )
    expect(api.charCount.value).toBeGreaterThan(0)
    expect(api.wordParts.value.cn).toBeGreaterThanOrEqual(4)
    expect(api.wordParts.value.en).toBeGreaterThanOrEqual(2)
    expect(api.tableCount.value).toBe(1)
    expect(api.readingMinutes.value).toBeGreaterThanOrEqual(1)
  })

  it('选中文字时给出选区字数', async () => {
    const { api, editor } = await mountStats('<p>abcdef</p>')
    expect(api.selectionStats.value.hasSelection).toBe(false)
    editor.commands.setTextSelection({ from: 1, to: 4 })
    await api.refresh()
    expect(api.selectionStats.value.hasSelection).toBe(true)
    expect(api.selectionStats.value.chars).toBe(3)
  })
})
