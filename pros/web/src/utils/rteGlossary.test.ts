import { describe, expect, it } from 'vitest'
import { glossaryTerms, linkGlossary } from './rteGlossary'

describe('术语链接', () => {
  it('定义本身不加链接，后文第一次出现才加', () => {
    const html = '<dl><dt>矩阵</dt><dd>一种表</dd></dl><p>矩阵是基础，矩阵再次出现。</p>'
    expect(glossaryTerms(html)).toEqual(['矩阵'])
    const linked = linkGlossary(html, glossaryTerms(html))
    expect(linked).toContain('<dt>矩阵</dt>')
    expect(linked).toContain('<a class="rte-glossary" href="#glossary-%E7%9F%A9%E9%98%B5">矩阵</a>是基础')
    expect(linked.match(/rte-glossary/g)).toHaveLength(1)
  })

  it('英文术语不切进更长的单词', () => {
    const html = '<dl><dt>API</dt></dl><p>API 与 APIs</p>'
    const linked = linkGlossary(html, ['API'])
    expect(linked).toContain('>API</a> 与 APIs')
    expect(linked).not.toContain('>API</a>s')
  })
})