import { describe, expect, it } from 'vitest'
import { normalizePublishScope, publishStorageKey, readPublishSettings } from './rtePublish'

describe('发布设置', () => {
  it('按面板分开保存，非法值读不出来', () => {
    expect(publishStorageKey('p1')).toBe('mm.publish.p1')
    expect(readPublishSettings(JSON.stringify({ scope: 'internal', watermark: true, at: 1 }))?.scope).toBe('internal')
    expect(readPublishSettings('{"scope":"nope"}')).toBeNull()
    expect(readPublishSettings('not-json')).toBeNull()
    expect(normalizePublishScope('public')).toBe('public')
    expect(normalizePublishScope('随便')).toBe('space')
  })
})
