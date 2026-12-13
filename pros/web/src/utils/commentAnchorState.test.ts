import { describe, expect, it } from 'vitest'
import type { DocComment } from '../api/knowledge'
import { detachedReasonText, filterComments, isDetachedComment } from './commentAnchorState'

function comment(overrides: Partial<DocComment> = {}): DocComment {
  return {
    id: Math.random().toString(36).slice(2),
    docId: 'doc',
    authorUserId: 'user',
    parentId: null,
    quote: '世界',
    anchor: -1,
    anchorFrom: -1,
    anchorTo: -1,
    mentions: '',
    reactions: {},
    unread: false,
    content: '评论',
    resolved: false,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    anchorState: 'live',
    ...overrides,
  }
}

describe('批注失效归档', () => {
  const live = comment({ anchorState: 'live' })
  const openUnread = comment({ anchorState: 'live', unread: true })
  const resolved = comment({ anchorState: 'live', resolved: true })
  const detached = comment({ anchorState: 'detached', removedBy: 'edit' })
  const all = [live, openUnread, resolved, detached]

  it('失效批注不混进全部/未解决/未读', () => {
    expect(filterComments(all, 'all').map((c) => c.id)).toEqual([live.id, openUnread.id, resolved.id])
    expect(filterComments(all, 'open').map((c) => c.id)).toEqual([live.id, openUnread.id])
    expect(filterComments(all, 'unread').map((c) => c.id)).toEqual([openUnread.id])
  })

  it('失效分组只列失效批注', () => {
    expect(filterComments(all, 'detached').map((c) => c.id)).toEqual([detached.id])
  })

  it('缺省 anchorState 视为有效', () => {
    const legacy = comment({ anchorState: undefined })
    expect(isDetachedComment(legacy)).toBe(false)
    expect(filterComments([legacy], 'all')).toHaveLength(1)
  })

  it('失效原因按 removedBy 给出可读文案', () => {
    expect(detachedReasonText('edit')).toContain('引用原文')
    expect(detachedReasonText('command')).toContain('段落')
    expect(detachedReasonText('')).toContain('不在正文')
  })
})
