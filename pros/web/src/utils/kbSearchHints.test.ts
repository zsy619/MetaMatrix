import { describe, expect, it } from 'vitest'
import { SEARCH_SYNTAX_HINTS, searchHintsVisible } from './kbSearchHints'

describe('searchHintsVisible', () => {
  it('只在聚焦且查询为空时出现', () => {
    expect(searchHintsVisible(true, '')).toBe(true)
    expect(searchHintsVisible(true, '  ')).toBe(true)
    expect(searchHintsVisible(true, 'tag:周报')).toBe(false)
    expect(searchHintsVisible(false, '')).toBe(false)
  })

  it('示例覆盖后端已有的字段限定', () => {
    const examples = SEARCH_SYNTAX_HINTS.map((hint) => hint.example).join('\n')
    expect(examples).toContain('tag:')
    expect(examples).toContain('type:')
    expect(examples).toContain('author:')
    expect(examples).toContain('from:')
  })
})
