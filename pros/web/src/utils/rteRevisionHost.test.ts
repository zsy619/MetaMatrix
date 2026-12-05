import { describe, expect, it } from 'vitest'
import {
  clearSessionRevisions,
  readSessionRevisions,
  resetSessionRevisions,
  resolveRevisionHostMode,
  revisionHostNote,
  writeSessionRevisions,
} from './rteRevisionHost'
import type { PanelRevision } from './rteRevisions'

const rev = (id: string): PanelRevision => ({ id, at: 1, html: 'x' })

describe('resolveRevisionHostMode', () => {
  it('宿主显式声明 session 时用会话存储', () => {
    expect(
      resolveRevisionHostMode({ scope: 'session', editorDocumentId: 'a', storeDocumentId: 'a' }),
    ).toBe('session')
  })

  it('store 托管的是别的文档时退回会话存储', () => {
    expect(resolveRevisionHostMode({ editorDocumentId: 'a', storeDocumentId: 'b' })).toBe('session')
  })

  it('store 与编辑器同一文档时写文档', () => {
    expect(resolveRevisionHostMode({ editorDocumentId: 'a', storeDocumentId: 'a' })).toBe('document')
  })

  it('拿不到 id 时保持原行为', () => {
    expect(resolveRevisionHostMode({})).toBe('document')
    expect(resolveRevisionHostMode({ editorDocumentId: 'a', storeDocumentId: '' })).toBe('document')
  })
})

describe('会话版本表', () => {
  it('写入后可读回，清空后消失', () => {
    resetSessionRevisions()
    writeSessionRevisions('p1', [rev('a')])
    expect(readSessionRevisions('p1')).toHaveLength(1)
    writeSessionRevisions('p1', [])
    expect(readSessionRevisions('p1')).toBeUndefined()
  })

  it('清空指定面板不影响其它面板', () => {
    resetSessionRevisions()
    writeSessionRevisions('p1', [rev('a')])
    writeSessionRevisions('p2', [rev('b')])
    clearSessionRevisions('p1')
    expect(readSessionRevisions('p1')).toBeUndefined()
    expect(readSessionRevisions('p2')).toHaveLength(1)
    resetSessionRevisions()
  })
})

describe('revisionHostNote', () => {
  it('会话态不做持久化承诺', () => {
    expect(revisionHostNote('session')).toContain('刷新即失效')
    expect(revisionHostNote('document')).toContain('刷新后还在')
  })
})
