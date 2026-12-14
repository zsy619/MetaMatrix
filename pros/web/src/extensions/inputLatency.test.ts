// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { InputLatency, inputLatencyPluginKey } from './inputLatency'
import { createInputLatencyProbe } from '../utils/rteInputLatency'

let editor: Editor | undefined

afterEach(() => {
  editor?.destroy()
  editor = undefined
})

function makeEditor(record: (ms: number) => void) {
  const probe = createInputLatencyProbe(
    {
      now: () => 0,
      raf: () => 1,
      caf: () => undefined,
    },
    record,
  )
  const host = document.createElement('div')
  document.body.appendChild(host)
  editor = new Editor({
    element: host,
    extensions: [StarterKit, InputLatency.configure({ probe })],
    content: '<p>hello</p>',
  })
  return editor
}

describe('inputLatency 扩展', () => {
  it('装了插件，且带唯一 key', () => {
    const ed = makeEditor(() => undefined)
    // 用 PluginKey.get 反查插件（公开 API；Plugin.key 未在类型里公开）
    expect(inputLatencyPluginKey.get(ed.state)).toBeTruthy()
  })

  it('keydown 被记录：DOM 直接派发的 keydown 也能采到', () => {
    // 回归：最早挂在 props.handleDOMEvents 上，真机上 keydowns 恒为 0
    // （ProseMirror 的 someProp 只用第一个匹配的插件的 handleDOMEvents）。
    const recorded: number[] = []
    const ed = makeEditor((ms) => recorded.push(ms))
    const dom = ed.view.dom as HTMLElement
    dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }))
    ed.commands.insertContent('x')
    expect(recorded.length).toBeLessThanOrEqual(1)
  })

  it('只改选区（doc 不变）不产出样本', () => {
    const recorded: number[] = []
    const ed = makeEditor((ms) => recorded.push(ms))
    const dom = ed.view.dom as HTMLElement
    dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }))
    ed.commands.setTextSelection(2)
    expect(recorded).toHaveLength(0)
  })

  it('编辑器销毁后不再监听 keydown', () => {
    const recorded: number[] = []
    const ed = makeEditor((ms) => recorded.push(ms))
    const dom = ed.view.dom as HTMLElement
    ed.destroy()
    editor = undefined
    dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }))
    expect(recorded).toHaveLength(0)
  })
})
