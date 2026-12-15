// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Editor, Extension } from '@tiptap/core'
import { Fragment, Slice } from '@tiptap/pm/model'
import StarterKit from '@tiptap/starter-kit'
import { Plugin } from '@tiptap/pm/state'
import {
  COMPOSITION_FLUSH_DELAY_MS,
  RteCompositionGate,
  editorIsComposing,
  stepIsInline,
  structuralAppendBlocked,
  transactionsAreInlineOnly,
} from './rteTypingFastPath'

let editor: Editor | undefined

afterEach(() => {
  editor?.destroy()
  editor = undefined
  vi.useRealTimers()
})

function key229(): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { bubbles: true, key: 'Process' })
  Object.defineProperty(event, 'keyCode', { value: 229 })
  return event
}

function composingInput(inputType: string, isComposing: boolean): InputEvent {
  const event = new InputEvent('beforeinput', { bubbles: true, inputType, cancelable: true })
  Object.defineProperty(event, 'isComposing', { value: isComposing })
  return event
}

function mount(extra: Extension[] = []) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  editor = new Editor({
    element: host,
    extensions: [StarterKit.configure({ dropcursor: false }), RteCompositionGate, ...extra],
    content: '<p>你好</p>',
  })
  return editor
}

describe('打字热路径', () => {
  it('文字插入算行内编辑，拆块不算', () => {
    const ed = mount()
    const textTr = ed.state.tr.insertText('a', 1)
    expect(textTr.docChanged).toBe(true)
    expect(transactionsAreInlineOnly([textTr])).toBe(true)
    const splitTr = ed.state.tr.split(2)
    expect(splitTr.docChanged).toBe(true)
    expect(transactionsAreInlineOnly([splitTr])).toBe(false)
  })

  it('组字期间拦住结构维护，上屏后补跑一次', async () => {
    vi.useFakeTimers()
    let runs = 0
    const Counter = Extension.create({
      name: 'typingCounter',
      addProseMirrorPlugins() {
        return [
          new Plugin({
            appendTransaction(transactions, _old, state) {
              if (structuralAppendBlocked(state, transactions)) return null
              runs += 1
              return null
            },
          }),
        ]
      },
    })
    const ed = mount([Counter])
    ed.view.dom.dispatchEvent(new Event('compositionstart'))
    expect(editorIsComposing(ed.state)).toBe(true)
    ed.commands.insertContent('测')
    expect(runs).toBe(0)
    ed.view.dom.dispatchEvent(new Event('compositionend'))
    expect(editorIsComposing(ed.state)).toBe(false)
    expect(runs).toBe(0)
    await vi.advanceTimersByTimeAsync(COMPOSITION_FLUSH_DELAY_MS)
    expect(runs).toBe(1)
  })

  it('上屏补维护晚于同一轮里更早的正文提交', async () => {
    vi.useFakeTimers()
    let runs = 0
    const Counter = Extension.create({
      name: 'typingCounterLate',
      addProseMirrorPlugins() {
        return [
          new Plugin({
            appendTransaction(transactions, _old, state) {
              if (structuralAppendBlocked(state, transactions)) return null
              runs += 1
              return null
            },
          }),
        ]
      },
    })
    const ed = mount([Counter])
    const order: string[] = []
    ed.view.dom.addEventListener('compositionend', () => {
      setTimeout(() => order.push('commit'), 0)
    })
    ed.view.dom.dispatchEvent(new Event('compositionstart'))
    ed.view.dom.dispatchEvent(new Event('compositionend'))
    await vi.advanceTimersByTimeAsync(0)
    expect(order).toEqual(['commit'])
    expect(runs).toBe(0)
    await vi.advanceTimersByTimeAsync(COMPOSITION_FLUSH_DELAY_MS)
    expect(runs).toBe(1)
  })

  it('组字中途又开始下一轮时，不补跑半截维护', async () => {
    vi.useFakeTimers()
    let runs = 0
    const Counter = Extension.create({
      name: 'typingCounterHold',
      addProseMirrorPlugins() {
        return [
          new Plugin({
            appendTransaction(transactions, _old, state) {
              if (structuralAppendBlocked(state, transactions)) return null
              runs += 1
              return null
            },
          }),
        ]
      },
    })
    const ed = mount([Counter])
    ed.view.dom.dispatchEvent(new Event('compositionstart'))
    ed.view.dom.dispatchEvent(new Event('compositionend'))
    ed.view.dom.dispatchEvent(new Event('compositionstart'))
    await vi.advanceTimersByTimeAsync(COMPOSITION_FLUSH_DELAY_MS)
    expect(runs).toBe(0)
    expect(editorIsComposing(ed.state)).toBe(true)
  })

  it('没有 compositionstart 时，beforeinput 仍能关上闸门', () => {
    const ed = mount()
    ed.view.dom.dispatchEvent(composingInput('insertCompositionText', true))
    expect(editorIsComposing(ed.state)).toBe(true)
  })

  it('上屏那一下的 beforeinput 不会把闸门重新关上', async () => {
    vi.useFakeTimers()
    let runs = 0
    const Counter = Extension.create({
      name: 'typingCounterCommitInput',
      addProseMirrorPlugins() {
        return [
          new Plugin({
            appendTransaction(transactions, _old, state) {
              if (structuralAppendBlocked(state, transactions)) return null
              runs += 1
              return null
            },
          }),
        ]
      },
    })
    const ed = mount([Counter])
    ed.view.dom.dispatchEvent(new Event('compositionstart'))
    ed.view.dom.dispatchEvent(new Event('compositionend'))
    ed.view.dom.dispatchEvent(composingInput('insertCompositionText', false))
    await vi.advanceTimersByTimeAsync(COMPOSITION_FLUSH_DELAY_MS)
    expect(editorIsComposing(ed.state)).toBe(false)
    expect(runs).toBe(1)
  })

  it('失焦没有 compositionend 时也会补跑维护', async () => {
    vi.useFakeTimers()
    let runs = 0
    const Counter = Extension.create({
      name: 'typingCounterBlur',
      addProseMirrorPlugins() {
        return [
          new Plugin({
            appendTransaction(transactions, _old, state) {
              if (structuralAppendBlocked(state, transactions)) return null
              runs += 1
              return null
            },
          }),
        ]
      },
    })
    const ed = mount([Counter])
    ed.view.dom.dispatchEvent(new Event('compositionstart'))
    ed.view.dom.dispatchEvent(new Event('blur'))
    expect(editorIsComposing(ed.state)).toBe(false)
    await vi.advanceTimersByTimeAsync(COMPOSITION_FLUSH_DELAY_MS)
    expect(runs).toBe(1)
  })

  it('确认键的 keyCode 229 不会在上屏后再关上闸门', async () => {
    vi.useFakeTimers()
    const ed = mount()
    ed.view.dom.dispatchEvent(key229())
    expect(editorIsComposing(ed.state)).toBe(true)
    ed.view.dom.dispatchEvent(new Event('compositionend'))
    ed.view.dom.dispatchEvent(key229())
    expect(editorIsComposing(ed.state)).toBe(false)
    await vi.advanceTimersByTimeAsync(COMPOSITION_FLUSH_DELAY_MS)
    expect(editorIsComposing(ed.state)).toBe(false)
  })

  it('另一份 prosemirror 的替换步骤按 jsonID 识别', () => {
    const ed = mount()
    const doc = ed.state.doc
    const text = doc.type.schema.text('a')
    const inline = { jsonID: 'replace', from: 1, to: 1, slice: new Slice(Fragment.from(text), 0, 0) }
    expect(stepIsInline(inline as never, doc)).toBe(true)
    const block = doc.type.schema.nodes.paragraph.create(null, doc.type.schema.text('段'))
    const pasted = {
      jsonID: 'replace',
      from: 0,
      to: doc.content.size,
      slice: new Slice(Fragment.from(block), 0, 0),
    }
    expect(stepIsInline(pasted as never, doc)).toBe(false)
  })
})
