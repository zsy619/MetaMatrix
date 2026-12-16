// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { detectOwnFooter, detectOwnTitle, readDocChrome } from './canvasDocChrome'

describe('readDocChrome', () => {
  it('读标题 / 副标题 / 页脚', () => {
    const chrome = readDocChrome({ title: '  漫剧五维拆解 ', subtitle: '面向短剧团队', footerNote: '内部资料' })
    expect(chrome).toEqual({ title: '漫剧五维拆解', subtitle: '面向短剧团队', footer: '内部资料' })
  })

  it('兼容多种字段名', () => {
    expect(readDocChrome({ titleText: 'A', desc: 'B', remark: 'C' })).toEqual({
      title: 'A',
      subtitle: 'B',
      footer: 'C',
    })
  })

  it('空文档返回空串', () => {
    expect(readDocChrome(null)).toEqual({ title: '', subtitle: '', footer: '' })
  })
})

describe('detectOwnTitle', () => {
  it('模板自带同名标题时判为自带', () => {
    const root = document.createElement('div')
    root.innerHTML = '<h1>漫剧五维拆解</h1>'
    expect(detectOwnTitle(root, '漫剧五维拆解')).toBe(true)
  })

  it('标题文字不同则不算自带', () => {
    const root = document.createElement('div')
    root.innerHTML = '<h1>角色</h1>'
    expect(detectOwnTitle(root, '漫剧五维拆解')).toBe(false)
  })

  it('模板在标题后加了后缀也算自带', () => {
    const root = document.createElement('div')
    root.innerHTML = '<h1>漫剧五维拆解 · MVP</h1>'
    expect(detectOwnTitle(root, '漫剧五维拆解')).toBe(true)
  })

  it('没有元素时不算自带', () => {
    expect(detectOwnTitle(document.createElement('div'), 'x')).toBe(false)
  })
})

describe('detectOwnFooter', () => {
  it('模板自带页脚时判为自带', () => {
    const root = document.createElement('div')
    root.innerHTML = '<div class="cv-foot">内部资料</div>'
    expect(detectOwnFooter(root, '内部资料')).toBe(true)
  })

  it('没有页脚时不算自带', () => {
    expect(detectOwnFooter(document.createElement('div'), '内部资料')).toBe(false)
  })
})
