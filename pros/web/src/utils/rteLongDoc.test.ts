import { describe, expect, it } from 'vitest'
import {
  chunkTopLevelHtml,
  countTopLevelBlocks,
  needsChunkedHydration,
  splitTopLevelHtml,
} from './rteLongDoc'

describe('rteLongDoc', () => {
  it('按顶层块切分，列表不被拆散', () => {
    const html = '<p>一</p><ul><li>甲</li><li>乙</li></ul><h2>标题</h2>'
    const blocks = splitTopLevelHtml(html)
    expect(blocks).toHaveLength(3)
    expect(blocks[1]).toBe('<ul><li>甲</li><li>乙</li></ul>')
    expect(countTopLevelBlocks(html)).toBe(3)
  })

  it('自闭合与空元素不改变层级', () => {
    const html = '<p>图<br><img src="x.png"></p><p>二</p>'
    expect(splitTopLevelHtml(html)).toHaveLength(2)
  })

  it('表格整体成片', () => {
    const html = '<table><tbody><tr><td><p>单元</p></td></tr></tbody></table><p>后</p>'
    const blocks = splitTopLevelHtml(html)
    expect(blocks).toHaveLength(2)
    expect(blocks[0].startsWith('<table>')).toBe(true)
  })

  it('注释被忽略', () => {
    const html = '<!-- c --><p>一</p>'
    expect(splitTopLevelHtml(html)).toHaveLength(1)
  })

  it('空文档没有块', () => {
    expect(splitTopLevelHtml('')).toEqual([])
    expect(splitTopLevelHtml('   ')).toEqual([])
    expect(countTopLevelBlocks('')).toBe(0)
  })

  it('按片数分组', () => {
    const html = Array.from({ length: 5 }, (_, i) => `<p>${i}</p>`).join('')
    const chunks = chunkTopLevelHtml(html, 2)
    expect(chunks).toHaveLength(3)
    expect(chunks[0]).toBe('<p>0</p><p>1</p>')
    expect(chunks[2]).toBe('<p>4</p>')
  })

  it('按阈值判断是否需要分片挂载', () => {
    const many = Array.from({ length: 10 }, (_, i) => `<p>${i}</p>`).join('')
    expect(needsChunkedHydration(many, 20)).toBe(false)
    expect(needsChunkedHydration(many, 5)).toBe(true)
  })
})
