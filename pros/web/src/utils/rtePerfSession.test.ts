import { describe, expect, it } from 'vitest'
import {
  markPerfStage,
  perfSessionSnapshot,
  startPerfSession,
  subscribePerfSession,
} from './rtePerfSession'
import { resetSaveMetrics, recordSave } from './rtePerfMetrics'

describe('rtePerfSession', () => {
  it('打点后快照里能看到对应阶段的耗时', () => {
    startPerfSession()
    markPerfStage('firstPaint')
    const snap = perfSessionSnapshot()
    expect(snap.open.firstPaintMs).not.toBeNull()
    expect(snap.open.firstPaintMs).toBeGreaterThanOrEqual(0)
    // 未打点的阶段保持 null
    expect(snap.open.editableMs).toBeNull()
    expect(snap.open.collabReadyMs).toBeNull()
  })

  it('重复打点以首次为准', () => {
    startPerfSession()
    markPerfStage('editable')
    const first = perfSessionSnapshot().open.editableMs
    markPerfStage('editable')
    const second = perfSessionSnapshot().open.editableMs
    expect(second).toBe(first)
  })

  it('订阅者在打点后收到通知，取消订阅后不再收到', () => {
    startPerfSession()
    let hits = 0
    const off = subscribePerfSession(() => {
      hits += 1
    })
    markPerfStage('collabReady')
    expect(hits).toBeGreaterThan(0)
    const before = hits
    off()
    markPerfStage('firstPaint')
    expect(hits).toBe(before)
  })

  it('保存计数走模块级记录器', () => {
    resetSaveMetrics()
    recordSave('success', 10)
    recordSave('conflict', 20)
    const snap = perfSessionSnapshot()
    expect(snap.save.count).toBe(2)
    expect(snap.save.conflictCount).toBe(1)
    expect(snap.save.failureCount).toBe(0)
    resetSaveMetrics()
  })
})
