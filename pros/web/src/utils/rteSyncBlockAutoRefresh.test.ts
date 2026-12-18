// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { SyncBlock } from '../extensions/syncBlock'
import {
  SYNC_AUTO_REFRESH_INTERVAL_MS,
  isStaleSyncBlock,
  parseSyncTime,
  staleSyncBlockPositions,
} from './rteSyncBlockAutoRefresh'

function makeEditor(html: string) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  return new Editor({
    element: host,
    extensions: [StarterKit.configure({ dropcursor: false }), SyncBlock],
    content: html,
  })
}

describe('同步块自动刷新', () => {
  it('检查间隔是 60 秒（近实时对齐飞书，不是分钟级）', () => {
    expect(SYNC_AUTO_REFRESH_INTERVAL_MS).toBe(60 * 1000)
  })

  it('时间戳能解析成毫秒', () => {
    const at = parseSyncTime('2026-12-16 10:30')
    expect(Number.isFinite(at)).toBe(true)
    expect(parseSyncTime('')).toBeNaN()
    expect(parseSyncTime('乱七八糟')).toBeNaN()
  })

  it('已同步且超过间隔才算过期', () => {
    const now = Date.now()
    expect(
      isStaleSyncBlock(
        { syncedAt: '2020-01-01 00:00', status: 'synced' },
        now,
        SYNC_AUTO_REFRESH_INTERVAL_MS,
      ),
    ).toBe(true)
    expect(
      isStaleSyncBlock({ syncedAt: '', status: 'synced' }, now),
    ).toBe(true)
  })

  it('失效态不自动刷新', () => {
    const now = Date.now()
    expect(isStaleSyncBlock({ syncedAt: '2020-01-01 00:00', status: 'missing' }, now)).toBe(false)
    expect(isStaleSyncBlock({ syncedAt: '2020-01-01 00:00', status: 'forbidden' }, now)).toBe(false)
    expect(isStaleSyncBlock({ syncedAt: '2020-01-01 00:00', status: 'error' }, now)).toBe(false)
  })

  it('找出文档里该刷新的同步块位置', () => {
    const ed = makeEditor(`
      <p>前文</p>
      <div data-sync-document="doc-1" data-sync-text="快照" data-sync-status="synced" data-sync-at="2020-01-01 00:00"></div>
      <p>后文</p>
      <div data-sync-document="doc-2" data-sync-text="快照" data-sync-status="missing"></div>`)
    const positions = staleSyncBlockPositions(ed.state.doc, Date.now())
    expect(positions.length).toBe(1)
    ed.destroy()
  })
})
