// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { RteImeGuard, isComposingEvent } from './rteImeGuard'

let editor: Editor | undefined

afterEach(() => {
  editor?.destroy()
  editor = undefined
})

function mount() {
  const host = document.createElement('div')
  document.body.appendChild(host)
  editor = new Editor({
    element: host,
    extensions: [StarterKit.configure({ dropcursor: false }), RteImeGuard.configure({ swallowDelete: true })],
    content: '<p>你好</p>',
  })
  return editor
}

/** 构造一个 keydown 事件并交给插件的 handleKeyDown。 */
function pressKey(key: string, opts: { composing?: boolean; keyCode?: number } = {}) {
  const ed = mount()
  const plugin = (ed.extensionManager.plugins as unknown as Array<{ key: string; spec: { props?: { handleKeyDown?: unknown } } }>).find((item) => item.key.startsWith('rteImeGuard'))
  const handler = plugin?.spec.props?.handleKeyDown as
    | ((view: unknown, event: KeyboardEvent) => boolean)
    | undefined
  expect(handler).toBeTypeOf('function')
  const event = new KeyboardEvent('keydown', { key, keyCode: opts.keyCode ?? 0 })
  Object.defineProperty(event, 'isComposing', { value: !!opts.composing })
  const view = { composing: !!opts.composing }
  return handler!(view, event)
}

describe('rteImeGuard', () => {
  it('非组合态不拦截 Enter', () => {
    expect(pressKey('Enter')).toBe(false)
  })

  it('组合态吞掉 Enter', () => {
    expect(pressKey('Enter', { composing: true })).toBe(true)
  })

  it('组合态吞掉 Backspace', () => {
    expect(pressKey('Backspace', { composing: true })).toBe(true)
  })

  it('keyCode 229 也视为组合态', () => {
    expect(pressKey('Backspace', { keyCode: 229 })).toBe(true)
  })

  it('组合态下普通字符不拦截（要能继续输入）', () => {
    expect(pressKey('a', { composing: true })).toBe(false)
  })

  it('isComposingEvent 兼容两种信号', () => {
    expect(isComposingEvent({ isComposing: true })).toBe(true)
    expect(isComposingEvent({ keyCode: 229 })).toBe(true)
    expect(isComposingEvent({})).toBe(false)
  })
})
