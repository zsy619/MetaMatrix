import { describe, expect, it } from 'vitest'
import {
  formatKbImportJobLine,
  kbImportJobCancellable,
  kbImportJobKindLabel,
  kbImportJobResumable,
  kbImportJobStatusLabel,
} from './kbImportJobLabels'

describe('kbImportJobLabels (条 37)', () => {
  it('maps kind/status to Chinese labels', () => {
    expect(kbImportJobKindLabel('feishu')).toBe('飞书')
    expect(kbImportJobKindLabel('csv_sheet')).toBe('CSV 表格')
    expect(kbImportJobKindLabel('notion')).toBe('Notion ZIP')
    expect(kbImportJobStatusLabel('pending')).toBe('待继续')
    expect(kbImportJobStatusLabel('failed')).toBe('失败')
    expect(kbImportJobStatusLabel('cancelled')).toBe('已取消')
  })

  it('marks resumable statuses for reopen-after-close', () => {
    expect(kbImportJobResumable('pending')).toBe(true)
    expect(kbImportJobResumable('failed')).toBe(true)
    expect(kbImportJobResumable('partial')).toBe(true)
    expect(kbImportJobResumable('succeeded')).toBe(false)
    expect(kbImportJobResumable('cancelled')).toBe(false)
    expect(kbImportJobResumable('partial', 'notion')).toBe(false)
    expect(kbImportJobResumable('failed', 'feishu')).toBe(true)
  })

  it('marks cancellable incomplete jobs', () => {
    expect(kbImportJobCancellable('pending')).toBe(true)
    expect(kbImportJobCancellable('failed')).toBe(true)
    expect(kbImportJobCancellable('succeeded')).toBe(false)
    expect(kbImportJobCancellable('cancelled')).toBe(false)
  })

  it('formats history line with continue hint only when resumable', () => {
    expect(
      formatKbImportJobLine({
        id: '1',
        kind: 'feishu',
        status: 'failed',
        done: 2,
        total: 5,
        failed: 3,
      }),
    ).toBe('飞书 · 失败 · 2/5 · 失败 3 · 继续')
    expect(
      formatKbImportJobLine({
        id: '2',
        kind: 'local',
        status: 'succeeded',
        done: 3,
        total: 3,
      }),
    ).toBe('本地文件 · 已完成 · 3/3')
    expect(
      formatKbImportJobLine({
        id: '3',
        kind: 'notion',
        status: 'partial',
        done: 1,
        total: 2,
        failed: 1,
      }),
    ).toBe('Notion ZIP · 部分完成 · 1/2 · 失败 1')
  })
})
