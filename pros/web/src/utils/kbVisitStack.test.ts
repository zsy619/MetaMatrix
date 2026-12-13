import { describe, expect, it } from 'vitest'
import {
  MAX_VISIT_ENTRIES,
  canGoBack,
  canGoForward,
  createVisitStack,
  currentVisit,
  goBack,
  goForward,
  parseVisitStack,
  pushVisit,
  serializeVisitStack,
  visitStackKey,
} from './kbVisitStack'

function stackOf(...paths: string[]) {
  let s = createVisitStack()
  for (const p of paths) s = pushVisit(s, p)
  return s
}

describe('知识库导航栈（条 003）', () => {
  it('空栈不能前后退', () => {
    const s = createVisitStack()
    expect(canGoBack(s)).toBe(false)
    expect(canGoForward(s)).toBe(false)
    expect(goBack(s)).toBeNull()
    expect(goForward(s)).toBeNull()
    expect(currentVisit(s)).toBe('')
  })

  it('压入后可以后退', () => {
    const s = stackOf('/a', '/b')
    expect(canGoBack(s)).toBe(true)
    expect(canGoForward(s)).toBe(false)
    expect(currentVisit(s)).toBe('/b')
  })

  it('后退再前进回到原位', () => {
    let s = stackOf('/a', '/b', '/c')
    const back = goBack(s)!
    expect(back.path).toBe('/b')
    s = back.stack
    expect(currentVisit(s)).toBe('/b')
    const fwd = goForward(s)!
    expect(fwd.path).toBe('/c')
    expect(currentVisit(fwd.stack)).toBe('/c')
  })

  it('后退后再压入新路径会截断前进部分', () => {
    let s = stackOf('/a', '/b', '/c')
    s = goBack(s)!.stack // 现在在 /b，前面有 /c
    expect(canGoForward(s)).toBe(true)
    s = pushVisit(s, '/d')
    expect(s.entries).toEqual(['/a', '/b', '/d'])
    expect(canGoForward(s)).toBe(false)
    expect(currentVisit(s)).toBe('/d')
  })

  it('重复压入同一路径不产生重复项', () => {
    const s = stackOf('/a', '/b', '/b', '/b')
    expect(s.entries).toEqual(['/a', '/b'])
    expect(s.cursor).toBe(1)
  })

  it('空路径被忽略', () => {
    const s = pushVisit(stackOf('/a'), '')
    expect(s.entries).toEqual(['/a'])
  })

  it('超过上限时丢弃最旧的', () => {
    let s = createVisitStack()
    for (let i = 0; i < MAX_VISIT_ENTRIES + 10; i++) s = pushVisit(s, `/p${i}`)
    expect(s.entries.length).toBe(MAX_VISIT_ENTRIES)
    expect(s.entries[0]).toBe('/p10')
    expect(currentVisit(s)).toBe(`/p${MAX_VISIT_ENTRIES + 9}`)
  })

  it('序列化与反序列化往返一致', () => {
    const s = stackOf('/a', '/b', '/c')
    expect(parseVisitStack(serializeVisitStack(s))).toEqual(s)
  })

  it('反序列化遇到脏数据退回空栈', () => {
    expect(parseVisitStack(null)).toEqual(createVisitStack())
    expect(parseVisitStack('')).toEqual(createVisitStack())
    expect(parseVisitStack('not json')).toEqual(createVisitStack())
    expect(parseVisitStack('{"entries":"x","cursor":0}')).toEqual(createVisitStack())
    expect(parseVisitStack('{"entries":[],"cursor":5}')).toEqual(createVisitStack())
  })

  it('反序列化会修正越界的 cursor', () => {
    const s = parseVisitStack('{"entries":["/a","/b"],"cursor":99}')
    expect(s.cursor).toBe(1)
    const bad = parseVisitStack('{"entries":["/a","/b"],"cursor":-5}')
    expect(bad.cursor).toBe(0)
  })

  it('反序列化过滤非字符串项', () => {
    const s = parseVisitStack('{"entries":["/a",1,null,"/b"],"cursor":1}')
    expect(s.entries).toEqual(['/a', '/b'])
    expect(s.cursor).toBe(1)
  })

  it('sessionStorage 键按项目区分', () => {
    expect(visitStackKey('p1')).not.toBe(visitStackKey('p2'))
    expect(visitStackKey('')).toBe('kb-visit-stack:default')
  })
})