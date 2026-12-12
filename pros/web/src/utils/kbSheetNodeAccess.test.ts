import { describe, expect, it } from 'vitest'
import { canEditSheetBySpaceMember, sheetShareDialogProps } from './kbSheetNodeAccess'

describe('kbSheetNodeAccess', () => {
  it('allows owner/admin/editor and denies viewer', () => {
    expect(canEditSheetBySpaceMember({ isOwner: true, role: 'viewer' })).toBe(true)
    expect(canEditSheetBySpaceMember({ role: 'admin' })).toBe(true)
    expect(canEditSheetBySpaceMember({ role: 'editor' })).toBe(true)
    expect(canEditSheetBySpaceMember({ role: 'viewer' })).toBe(false)
    expect(canEditSheetBySpaceMember(null)).toBe(false)
  })

  it('builds sheet share dialog props', () => {
    expect(sheetShareDialogProps('p1', 'n1')).toEqual({
      projectId: 'p1',
      nodeId: 'n1',
      kind: 'sheet',
    })
  })
})
