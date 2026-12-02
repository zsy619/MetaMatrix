import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  blockIdsFromEvent,
  buildChangeSet,
  changeActionLabel,
  changeSetFromVersions,
  extractBlockIds,
  fetchDocAudit,
  groupChangeSetByActor,
  shortBlockId,
  summarizeChangeSet,
  type DocAuditEvent,
} from './collabChangeSet'

let seq = 0

function event(partial: Partial<DocAuditEvent>): DocAuditEvent {
  seq += 1
  return {
    id: partial.id ?? `e-${seq}`,
    documentId: 'doc-1',
    userId: partial.userId ?? 'u1',
    action: partial.action ?? 'update',
    blockId: partial.blockId ?? '',
    detail: partial.detail ?? '',
    createdAt: partial.createdAt ?? '2026-12-01T10:00:00.000Z',
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('collabChangeSet · 批次聚合', () => {
  it('同一操作者短时间内的事件合并成一批', () => {
    const entries = buildChangeSet([
      event({ id: '1', userId: 'u1', blockId: 'b1', createdAt: '2026-12-01T10:00:00.000Z' }),
      event({ id: '2', userId: 'u1', blockId: 'b2', createdAt: '2026-12-01T10:02:00.000Z' }),
      event({ id: '3', userId: 'u2', blockId: 'b3', createdAt: '2026-12-01T10:03:00.000Z' }),
      event({ id: '4', userId: 'u1', blockId: 'b4', createdAt: '2026-12-01T11:00:00.000Z' }),
    ])
    expect(entries).toHaveLength(3)
    const first = entries.find((e) => e.id === '1')!
    expect(first.count).toBe(2)
    expect(first.blockIds).toEqual(['b1', 'b2'])
    expect(entries[0].actorId).toBe('u1')
  })

  it('带作者名映射', () => {
    const entries = buildChangeSet([event({ userId: 'u9' })], {
      actorNames: { u9: '张三' },
    })
    expect(entries[0].actorName).toBe('张三')
  })

  it('按操作者分组并统计', () => {
    const entries = buildChangeSet([
      event({ id: '1', userId: 'u1', blockId: 'b1', createdAt: '2026-12-01T10:00:00.000Z' }),
      event({ id: '2', userId: 'u2', blockId: 'b2', createdAt: '2026-12-01T10:01:00.000Z' }),
      event({ id: '3', userId: 'u2', blockId: 'b2', createdAt: '2026-12-01T10:02:00.000Z' }),
    ])
    const groups = groupChangeSetByActor(entries)
    expect(groups).toHaveLength(2)
    const u2 = groups.find((g) => g.actorId === 'u2')!
    expect(u2.count).toBe(2)
    expect(u2.blockCount).toBe(1)

    const summary = summarizeChangeSet(entries)
    expect(summary.batches).toBe(2)
    expect(summary.events).toBe(3)
    expect(summary.actors).toBe(2)
    expect(summary.blocks).toBe(2)
  })

  it('动作类型有中文名', () => {
    expect(changeActionLabel('update')).toBe('修改')
    expect(changeActionLabel('delete')).toBe('删除')
    expect(changeActionLabel('weird')).toBe('weird')
  })

  it('detail 里逗号分隔的块 id 也会被收进来', () => {
    const rows = buildChangeSet([
      event({
        userId: 'u1',
        blockId: '11111111-1111-4111-8111-111111111111',
        detail: '11111111-1111-4111-8111-111111111111,22222222-2222-4222-8222-222222222222',
      }),
    ])
    expect(rows[0].blockIds).toEqual([
      '11111111-1111-4111-8111-111111111111',
      '22222222-2222-4222-8222-222222222222',
    ])
    expect(
      blockIdsFromEvent(
        event({ blockId: 'a', detail: 'x 33333333-3333-4333-8333-333333333333 y' }),
      ),
    ).toEqual(['a', '33333333-3333-4333-8333-333333333333'])
  })
})

describe('collabChangeSet · 版本快照兜底', () => {
  it('从 HTML 里抽出块 id', () => {
    const html =
      '<p data-block-id="b1">一</p><p data-block-id="b2">二</p><p data-block-id="b1">重复</p>'
    expect(extractBlockIds(html)).toEqual(['b1', 'b2'])
    expect(extractBlockIds('')).toEqual([])
  })

  it('按相邻版本的块差异给出变更批次', () => {
    const entries = changeSetFromVersions([
      {
        id: 'v1',
        html: '<p data-block-id="b1">一</p>',
        authorUserId: 'u1',
        saveVersion: 1,
        createdAt: '2026-12-01T10:00:00.000Z',
      },
      {
        id: 'v2',
        html: '<p data-block-id="b1">一</p><p data-block-id="b2">二</p>',
        authorUserId: 'u1',
        saveVersion: 2,
        createdAt: '2026-12-01T11:00:00.000Z',
      },
    ])
    expect(entries).toHaveLength(1)
    expect(entries[0].blockIds).toEqual(['b2'])
    expect(entries[0].actorId).toBe('u1')
  })
})

describe('collabChangeSet · 审计接口', () => {
  it('请求正确的路径并解析返回', async () => {
    const fetchMock = vi.fn(async (_url: string) => ({
      ok: true,
      status: 200,
      headers: new Headers(),
      text: async () =>
        JSON.stringify([
          {
            id: 'a1',
            documentId: 'doc-1',
            userId: 'u1',
            action: 'update',
            blockId: 'b1',
            detail: '',
            createdAt: '2026-12-01T10:00:00.000Z',
          },
        ]),
    }))
    vi.stubGlobal('fetch', fetchMock)
    const rows = await fetchDocAudit('doc-1', 50)
    expect(rows).toHaveLength(1)
    expect(rows[0].blockId).toBe('b1')
    const url = String(fetchMock.mock.calls[0]![0])
    expect(url).toContain('/documents/doc-1/audit')
    expect(url).toContain('limit=50')
  })

  it('块 id 太长时截断显示', () => {
    expect(shortBlockId('1234567890abcdef')).toBe('123456…cdef')
    expect(shortBlockId('abc')).toBe('abc')
  })
})

