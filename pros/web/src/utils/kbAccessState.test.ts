import { describe, expect, it } from 'vitest'
import { computeAccessInfo, computeAccessMap, MAX_ACCESS_DEPTH, type AccessNode } from './kbAccessState'

function node(id: string, extra: Partial<AccessNode> = {}): AccessNode {
  return { id, title: id, parentId: null, visibility: 'space', allowedUsers: '', ...extra }
}

describe('权限继承状态（条 011）', () => {
  it('空间内可见的节点不算受限', () => {
    const n = node('a')
    const info = computeAccessInfo(n, new Map([['a', n]]))
    expect(info.state).toBe('public')
    expect(info.restricted).toBe(false)
  })

  it('自身设为私有是「独立设置」', () => {
    const n = node('a', { visibility: 'private', allowedUsers: 'u1,u2' })
    const info = computeAccessInfo(n, new Map([['a', n]]))
    expect(info.state).toBe('own')
    expect(info.restricted).toBe(true)
    expect(info.allowCount).toBe(2)
    expect(info.hint).toContain('2')
  })

  it('白名单为空时提示仅创建者可见', () => {
    const n = node('a', { visibility: 'private' })
    const info = computeAccessInfo(n, new Map([['a', n]]))
    expect(info.allowCount).toBe(0)
    expect(info.hint).toContain('创建者')
  })

  it('父级私有、子级自己是 space → 继承收紧', () => {
    const parent = node('p', { title: '机密目录', visibility: 'private' })
    const child = node('c', { parentId: 'p', visibility: 'space' })
    const byId = new Map([
      ['p', parent],
      ['c', child],
    ])
    const info = computeAccessInfo(child, byId)
    expect(info.state).toBe('inherit')
    expect(info.restricted).toBe(true)
    expect(info.inheritedFrom).toBe('机密目录')
    expect(info.hint).toContain('机密目录')
  })

  it('祖父级私有也会继承收紧', () => {
    const g = node('g', { title: '顶层私��', visibility: 'private' })
    const p = node('p', { parentId: 'g' })
    const c = node('c', { parentId: 'p' })
    const byId = new Map([
      ['g', g],
      ['p', p],
      ['c', c],
    ])
    expect(computeAccessInfo(c, byId).state).toBe('inherit')
  })

  it('自身私有时优先于继承（自己的设置更具体）', () => {
    const parent = node('p', { visibility: 'private' })
    const child = node('c', { parentId: 'p', visibility: 'private', allowedUsers: 'u1' })
    const byId = new Map([
      ['p', parent],
      ['c', child],
    ])
    const info = computeAccessInfo(child, byId)
    expect(info.state).toBe('own')
    expect(info.allowCount).toBe(1)
  })

  it('上溯深度与后端 maxTreeDepth=8 一致', () => {
    // 后端 nodeVisible 只上溯 8 层，前端不能算得更深，
    // 否则会出现「前端说继承、后端按空间内可见处理」的不一致。
    expect(MAX_ACCESS_DEPTH).toBe(8)
    // 构造 9 层深的私有祖先链：第 9 层在前端视角外。
    const chain: AccessNode[] = [node('n0')]
    for (let i = 1; i <= 9; i++) {
      chain.push(node(`n${i}`, { parentId: `n${i - 1}`, visibility: i === 9 ? 'private' : 'space' }))
    }
    const byId = new Map(chain.map((n) => [n.id, n]))
    // n0 → n8 共 8 跳，n9 在第 9 跳之外。
    expect(computeAccessInfo(chain[0]!, byId).state).toBe('public')
  })

  it('祖先链成环时不死循环', () => {
    const a = node('a', { parentId: 'b' })
    const b = node('b', { parentId: 'a' })
    const byId = new Map([
      ['a', a],
      ['b', b],
    ])
    expect(() => computeAccessInfo(a, byId)).not.toThrow()
    expect(computeAccessInfo(a, byId).state).toBe('public')
  })

  it('批量计算只保留受限节点', () => {
    const list = [
      node('pub'),
      node('own', { visibility: 'private', allowedUsers: 'u1' }),
      node('kid', { parentId: 'own' }),
    ]
    const map = computeAccessMap(list)
    expect(map.has('pub')).toBe(false)
    expect(map.get('own')?.state).toBe('own')
    expect(map.get('kid')?.state).toBe('inherit')
  })
})
