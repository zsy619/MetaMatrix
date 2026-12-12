import { describe, expect, it } from 'vitest'
import {
  ARCHIVE_MENU_LABEL,
  ARCHIVE_VIEW_BANNER,
  ARCHIVE_VS_PUBLISH_NOTE,
  RETRACT_PUBLISH_HINT,
  RETRACT_PUBLISH_LABEL,
  UNARCHIVE_MENU_LABEL,
  affectsPublishStatus,
  archivePublishActionLabel,
  isArchiveDirectoryOnly,
  reviewActionLabel,
} from './kbArchiveVsPublish'

describe('kbArchiveVsPublish (条 84)', () => {
  it('archive and retract use distinct action labels', () => {
    expect(archivePublishActionLabel('archive')).toBe(ARCHIVE_MENU_LABEL)
    expect(archivePublishActionLabel('unarchive')).toBe(UNARCHIVE_MENU_LABEL)
    expect(archivePublishActionLabel('retract_publish')).toBe(RETRACT_PUBLISH_LABEL)
    expect(ARCHIVE_MENU_LABEL).not.toBe(RETRACT_PUBLISH_LABEL)
    expect(ARCHIVE_MENU_LABEL).toContain('归档')
    expect(RETRACT_PUBLISH_LABEL).toContain('撤回发布')
  })

  it('archive is directory-only; retract affects publish only', () => {
    expect(isArchiveDirectoryOnly('archive')).toBe(true)
    expect(isArchiveDirectoryOnly('unarchive')).toBe(true)
    expect(isArchiveDirectoryOnly('retract_publish')).toBe(false)
    expect(affectsPublishStatus('retract_publish')).toBe(true)
    expect(affectsPublishStatus('archive')).toBe(false)
  })

  it('reviewActionLabel maps retract to 撤回发布', () => {
    expect(reviewActionLabel('retract', '撤回')).toBe(RETRACT_PUBLISH_LABEL)
    expect(reviewActionLabel('publish', '发布')).toBe('发布')
  })

  it('banners state the two tracks do not substitute each other', () => {
    expect(ARCHIVE_VIEW_BANNER).toContain('目录收起')
    expect(ARCHIVE_VIEW_BANNER).toContain('撤回发布')
    expect(ARCHIVE_VIEW_BANNER).toContain('不影响发布')
    expect(RETRACT_PUBLISH_HINT).toContain('不会把节点移入归档')
    expect(ARCHIVE_VS_PUBLISH_NOTE).toContain('独立')
  })
})
