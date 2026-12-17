// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { TextSelection } from '@tiptap/pm/state'
import { SlashCommands, slashPluginKey } from './slashCommands'

describe('程序写入斜杠', () => {
  it('在新段落里插入 / 后，斜杠建议进入激活状态', () => {
    let started = 0
    const editor = new Editor({
      extensions: [
        StarterKit,
        SlashCommands.configure({
          ui: {
            onStart: () => { started += 1 },
            onUpdate: () => {},
            onExit: () => {},
            onKeyDown: () => false,
            onCommand: () => {},
          },
        }),
      ],
      content: '<p>上文</p><p>下文</p>',
    })
    const paragraph = editor.schema.nodes.paragraph
    const block = paragraph.create(null, editor.schema.text('/'))
    let tr = editor.state.tr.insert(0, block)
    const cursor = block.nodeSize - 1
    tr = tr.setSelection(TextSelection.near(tr.doc.resolve(cursor)))
    editor.view.dispatch(tr)
    const state = slashPluginKey.getState(editor.state) as { active?: boolean } | undefined
    expect(state?.active).toBe(true)
    expect(started).toBeGreaterThan(0)
    editor.destroy()
  })
})
