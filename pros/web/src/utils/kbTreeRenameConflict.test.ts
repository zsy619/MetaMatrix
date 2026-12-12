import { describe, expect, it } from 'vitest'
import {
  classifyKbTreeRenameConflict,
  kbTreeRenameConflictMessage,
} from './kbTreeRenameConflict'

describe('kbTreeRenameConflictMessage', () => {
  it('maps version conflict codes to refresh tip', () => {
    expect(classifyKbTreeRenameConflict('node version conflict')).toBe('version')
    expect(classifyKbTreeRenameConflict('node_version_conflict')).toBe('version')
    expect(kbTreeRenameConflictMessage('node_version_conflict')).toContain('刷新后重试')
  })

  it('maps sibling title conflict', () => {
    expect(classifyKbTreeRenameConflict('sibling title conflict')).toBe('title')
    expect(kbTreeRenameConflictMessage('node_title_conflict')).toBe('同级已有同名节点')
  })

  it('falls back for unknown errors', () => {
    expect(classifyKbTreeRenameConflict('network down')).toBe('other')
    expect(kbTreeRenameConflictMessage('')).toBe('重命名失败')
  })
})
