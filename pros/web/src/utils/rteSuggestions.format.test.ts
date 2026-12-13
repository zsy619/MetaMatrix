// @vitest-environment happy-dom
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { afterEach, describe, expect, it } from 'vitest'
import { SuggestionDelete, SuggestionInsert } from '../extensions/suggestionMarks'
import { SuggestionFormat } from '../extensions/suggestionFormatMark'
import { SuggestionMode } from '../extensions/suggestionMode'
import {
  collectSuggestionRanges,
  dispatchSuggestionDecision,
  htmlWithoutSuggestionMarks,
} from './rteSuggestions'

const author = { id: 'u1', name: '甲' }
let suggesting = true
let editor: Editor | null = null

function mount(content: string) {
  suggesting = true
  editor = new Editor({
    element: document.createElement('div'),
    content,
    extensions: [
      StarterKit,
      SuggestionInsert,
      SuggestionDelete,
      SuggestionFormat,
      SuggestionMode.configure({
        enabled: () => suggesting,
        author: () => author,
      }),
    ],
  })
  document.body.appendChild(editor.view.dom)
  return editor
}

afterEach(() => {
  editor?.destroy()
  editor = null
  document.body.innerHTML = ''
})

describe('条 013：格式变更记成修订', () => {
  it('加粗记成 format 建议，正文保持原样（未加粗）', () => {
    const ed = mount('<p>你好世界</p>')
    ed.commands.setTextSelection({ from: 1, to: 3 })
    ed.commands.toggleBold()
    const html = ed.getHTML()
    expect(html).toContain('data-suggestion="format"')
    expect(html).toContain('data-suggestion-tags="strong"')
    // 正文还没被加粗：格式还在建议里。
    expect(html).not.toContain('<strong>')
  })

  it('接受格式变更后正文才真的加粗', () => {
    const ed = mount('<p>你好世界</p>')
    ed.commands.setTextSelection({ from: 1, to: 3 })
    ed.commands.toggleBold()
    dispatchSuggestionDecision(ed, 'accept')
    expect(ed.getHTML()).toContain('<strong>')
    expect(ed.getHTML()).not.toContain('data-suggestion')
  })

  it('拒绝格式变更后正文保持原样', () => {
    const ed = mount('<p>你好世界</p>')
    ed.commands.setTextSelection({ from: 1, to: 3 })
    ed.commands.toggleBold()
    dispatchSuggestionDecision(ed, 'reject')
    expect(ed.getHTML()).not.toContain('data-suggestion')
    expect(ed.getHTML()).not.toContain('<strong>')
    expect(ed.getText()).toBe('你好世界')
  })

  it('格式建议能被 collectSuggestionRanges 收上来', () => {
    const ed = mount('<p>你好世界</p>')
    ed.commands.setTextSelection({ from: 1, to: 3 })
    ed.commands.toggleBold()
    const ranges = collectSuggestionRanges(ed.state.doc).filter((r) => r.kind === 'format')
    expect(ranges).toHaveLength(1)
    expect(ranges[0]!.tags).toBe('strong')
    expect(ranges[0]!.authorId).toBe('u1')
  })

  it('关闭建议模式时加粗直接生效，不记修订', () => {
    const ed = mount('<p>你好世界</p>')
    suggesting = false
    ed.commands.setTextSelection({ from: 1, to: 3 })
    ed.commands.toggleBold()
    expect(ed.getHTML()).toContain('<strong>')
    expect(ed.getHTML()).not.toContain('data-suggestion')
  })
})

describe('条 013：批处理分组', () => {
  it('同一条修订带 groupId', () => {
    const ed = mount('<p>你好世界</p>')
    ed.commands.insertContentAt(2, '新')
    const ranges = collectSuggestionRanges(ed.state.doc)
    expect(ranges.length).toBeGreaterThan(0)
    expect(ranges[0]!.groupId).toBeTruthy()
    expect(ranges[0]!.groupId).toContain('u1')
  })

  it('同作者连续输入落在同一分组', () => {
    const ed = mount('<p></p>')
    ed.commands.insertContent('甲')
    ed.commands.insertContent('乙')
    const ranges = collectSuggestionRanges(ed.state.doc)
    expect(ranges).toHaveLength(1)
    expect(ranges[0]!.groupId).toBeTruthy()
  })

  it('按 groupId 可以整组接受', () => {
    const ed = mount('<p></p>')
    // 两次都插在位置 1，所以后插的「乙」在前面：正文实际是「乙甲」。
    ed.commands.insertContentAt(1, '甲')
    ed.commands.insertContentAt(1, '乙')
    const ranges = collectSuggestionRanges(ed.state.doc)
    const groupId = ranges[0]!.groupId!
    dispatchSuggestionDecision(ed, 'accept', groupId)
    expect(ed.getHTML()).not.toContain('data-suggestion')
    expect(ed.getText()).toBe('乙甲')
  })

  it('按 groupId 可以整组拒绝', () => {
    const ed = mount('<p>原文</p>')
    ed.commands.insertContentAt(2, '新')
    const ranges = collectSuggestionRanges(ed.state.doc)
    const groupId = ranges[0]!.groupId!
    dispatchSuggestionDecision(ed, 'reject', groupId)
    expect(ed.getHTML()).not.toContain('data-suggestion')
    expect(ed.getText()).toBe('原文')
  })
})

describe('条 013：HTML 层清洗支持 format', () => {
  it('接受时补上标签', () => {
    const html = '<p>前<span data-suggestion="format" data-suggestion-tags="strong">加粗</span>后</p>'
    expect(htmlWithoutSuggestionMarks(html, 'accept')).toBe('<p>前<strong>加粗</strong>后</p>')
  })

  it('拒绝时只去掉标记', () => {
    const html = '<p>前<span data-suggestion="format" data-suggestion-tags="strong">加粗</span>后</p>'
    expect(htmlWithoutSuggestionMarks(html, 'reject')).toBe('<p>前加粗后</p>')
  })

  it('嵌套的插入建议与格式建议都能处理', () => {
    const html =
      '<p><span data-suggestion="insert">新</span><span data-suggestion="format" data-suggestion-tags="em">斜</span></p>'
    expect(htmlWithoutSuggestionMarks(html, 'accept')).toBe('<p>新<em>斜</em></p>')
    expect(htmlWithoutSuggestionMarks(html, 'reject')).toBe('<p>斜</p>')
  })
})
