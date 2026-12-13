// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import {
  collectTextNodes,
  locateRangeByOffset,
  parseCitationRange,
} from './kbCitationHighlight'

function makeRoot(html: string): HTMLElement {
  const root = document.createElement('div')
  root.innerHTML = html
  document.body.appendChild(root)
  return root
}

describe('引用字符区间高亮（条 062）', () => {
  it('parseCitationRange 解析合法区间', () => {
    expect(parseCitationRange('3', '8')).toEqual({ start: 3, end: 8 })
    expect(parseCitationRange(3, 8)).toEqual({ start: 3, end: 8 })
    expect(parseCitationRange(['3'], ['8'])).toEqual({ start: 3, end: 8 })
  })

  it('parseCitationRange 拒绝非法区间', () => {
    expect(parseCitationRange(undefined, undefined)).toBeNull()
    expect(parseCitationRange('x', '8')).toBeNull()
    expect(parseCitationRange('8', '3')).toBeNull() // end <= start
    expect(parseCitationRange('3', '3')).toBeNull() // 空区间
    expect(parseCitationRange('-5', '-1')).toBeNull() // 归一后仍为空
  })

  it('collectTextNodes 跳过 script / style 与空文本', () => {
    const root = makeRoot('<p>甲</p><script>var x=1</script><style>.a{}</style><p>乙</p>')
    const texts = collectTextNodes(root).map((t) => t.data)
    expect(texts).toEqual(['甲', '乙'])
    root.remove()
  })

  it('字符偏移能跨多个元素定位', () => {
    // 纯文本是 "甲乙丙丁"，甲在 p1、乙丙在 p2、丁在 p3
    const root = makeRoot('<p>甲</p><p>乙丙</p><p>丁</p>')
    // 取 "乙丙"（偏移 1..3）
    const range = locateRangeByOffset(root, 1, 3)
    expect(range).not.toBeNull()
    expect(range!.toString()).toBe('乙丙')
    root.remove()
  })

  it('偏移落在元素边界上也能定位', () => {
    const root = makeRoot('<p>甲</p><p>乙</p>')
    // 偏移 1..2 正好是第二段的「乙」
    const range = locateRangeByOffset(root, 1, 2)
    expect(range?.toString()).toBe('乙')
    root.remove()
  })

  it('结束偏移越界时退回到末尾', () => {
    const root = makeRoot('<p>甲乙</p>')
    const range = locateRangeByOffset(root, 0, 999)
    expect(range?.toString()).toBe('甲乙')
    root.remove()
  })

  it('起点越界返回 null', () => {
    const root = makeRoot('<p>甲乙</p>')
    expect(locateRangeByOffset(root, 50, 60)).toBeNull()
    root.remove()
  })

  it('非法参数返回 null', () => {
    const root = makeRoot('<p>甲乙</p>')
    expect(locateRangeByOffset(root, NaN, 3)).toBeNull()
    expect(locateRangeByOffset(root, 2, 2)).toBeNull()
    expect(locateRangeByOffset(null, 0, 1)).toBeNull()
    root.remove()
  })

  it('空容器返回 null', () => {
    const root = makeRoot('')
    expect(locateRangeByOffset(root, 0, 1)).toBeNull()
    root.remove()
  })

  it('中文多字节按字符（不是字节）计数', () => {
    // 若按字节计数，"甲" 占 3 字节会导致偏移错乱
    const root = makeRoot('<p>甲乙丙</p>')
    const range = locateRangeByOffset(root, 1, 2)
    expect(range?.toString()).toBe('乙')
    root.remove()
  })
})