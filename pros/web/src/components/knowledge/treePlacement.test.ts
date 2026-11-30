import { describe, expect, it } from 'vitest'
import { resolveCreateParent } from './treePlacement'

describe('知识库新建/导入挂载位置', () => {
  it('没有选中节点时挂到根', () => {
    expect(resolveCreateParent(undefined, null)).toBeNull()
    expect(resolveCreateParent(undefined, undefined)).toBeNull()
    expect(resolveCreateParent(undefined, '  ')).toBeNull()
  })

  it('有选中的左侧节点时挂到它下面', () => {
    expect(resolveCreateParent(undefined, 'folder-1')).toBe('folder-1')
  })

  it('显式传入父节点时优选取显式值，包括显式根', () => {
    expect(resolveCreateParent('folder-2', 'folder-1')).toBe('folder-2')
    expect(resolveCreateParent(null, 'folder-1')).toBeNull()
  })

  it('选中节点已失效时回退到根，不再报错', () => {
    expect(resolveCreateParent(undefined, 'gone-1', ['folder-1'])).toBeNull()
    expect(resolveCreateParent('gone-1', 'folder-1', ['folder-1'])).toBeNull()
  })

  it('选中节点仍在树上时照常挂到它下面', () => {
    expect(resolveCreateParent(undefined, 'folder-1', ['folder-1', 'folder-2'])).toBe('folder-1')
  })
})
