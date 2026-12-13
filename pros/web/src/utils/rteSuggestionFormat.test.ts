// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import {
  applyFormatTags,
  formatTagList,
  isSuggestionMarkName,
  markNameToTag,
  netFormatTags,
  parseTagList,
  suggestionGroupId,
  tagNameToMark,
} from './rteSuggestionFormat'

describe('格式变更的基础映射', () => {
  it('常见 mark 名能映射到标签名', () => {
    expect(markNameToTag('bold')).toBe('strong')
    expect(markNameToTag('italic')).toBe('em')
    expect(markNameToTag('underline')).toBe('u')
    expect(markNameToTag('strike')).toBe('s')
    expect(markNameToTag('code')).toBe('code')
  })

  it('不认识的 mark 返回空字符串（表示不追踪）', () => {
    expect(markNameToTag('link')).toBe('')
    expect(markNameToTag('textStyle')).toBe('')
    expect(markNameToTag('')).toBe('')
  })

  it('标签名能反向映射回 mark 名', () => {
    expect(tagNameToMark('strong')).toBe('bold')
    expect(tagNameToMark('em')).toBe('italic')
    expect(tagNameToMark('del')).toBe('')
  })

  it('建议标记自身不算格式变更', () => {
    expect(isSuggestionMarkName('suggestionInsert')).toBe(true)
    expect(isSuggestionMarkName('suggestionDelete')).toBe(true)
    expect(isSuggestionMarkName('suggestionFormat')).toBe(true)
    expect(isSuggestionMarkName('bold')).toBe(false)
  })
})

describe('标签列表解析', () => {
  it('逗号分隔能解析成数组并去空格', () => {
    expect(parseTagList('strong, em ,u')).toEqual(['strong', 'em', 'u'])
  })

  it('空值返回空数组', () => {
    expect(parseTagList('')).toEqual([])
    expect(parseTagList(undefined)).toEqual([])
    expect(parseTagList(null)).toEqual([])
  })

  it('数组能拼回逗号分隔字符串', () => {
    expect(formatTagList(['strong', 'em'])).toBe('strong,em')
    expect(formatTagList([])).toBe('')
  })
})

describe('净格式变化', () => {
  it('先加后撤的格式净变化为零', () => {
    const net = netFormatTags(['strong'], ['strong'])
    expect(net.added).toEqual([])
    expect(net.removed).toEqual([])
  })

  it('只加不减时保留 added', () => {
    const net = netFormatTags(['strong', 'em'], [])
    expect(net.added).toEqual(['strong', 'em'])
    expect(net.removed).toEqual([])
  })

  it('只减不加时保留 removed', () => {
    const net = netFormatTags([], ['strong'])
    expect(net.added).toEqual([])
    expect(net.removed).toEqual(['strong'])
  })
})

describe('接受格式变更时补标签', () => {
  it('会把文字包进标签', () => {
    expect(applyFormatTags('文字', ['strong'])).toBe('<strong>文字</strong>')
  })

  it('多个标签依次包裹', () => {
    expect(applyFormatTags('文字', ['strong', 'em'])).toBe('<em><strong>文字</strong></em>')
  })

  it('已经有同名标签就不重复包', () => {
    expect(applyFormatTags('<strong>文字</strong>', ['strong'])).toBe('<strong>文字</strong>')
  })

  it('标签列表为空时原样返回', () => {
    expect(applyFormatTags('文字', [])).toBe('文字')
  })
})

describe('批处理分组', () => {
  it('同一作者同一时间窗得到同一分组 id', () => {
    const a = suggestionGroupId('u1', 1_000_000)
    const b = suggestionGroupId('u1', 1_000_001)
    expect(a).toBe(b)
  })

  it('不同作者分组不同', () => {
    expect(suggestionGroupId('u1', 1_000_000)).not.toBe(suggestionGroupId('u2', 1_000_000))
  })

  it('时间窗不同分组不同', () => {
    const a = suggestionGroupId('u1', 1_000_000)
    const b = suggestionGroupId('u1', 1_000_000 + 10 * 60 * 1000)
    expect(a).not.toBe(b)
  })

  it('作者为空时归到 local', () => {
    expect(suggestionGroupId('', 1_000_000)).toContain('local')
  })
})
