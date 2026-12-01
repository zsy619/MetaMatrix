import { describe, expect, it } from 'vitest'
import { createDraftKeeper, evaluateDraft, localStorageDraftAdapter, memoryDraftAdapter } from './rteDraftStore'

describe('evaluateDraft', () => {
  const server = { html: '<p>服务端</p>', saveVersion: 5 }
  it('没有草稿', () => expect(evaluateDraft(undefined, server)).toBe('none'))
  it('内容相同（忽略空白差异）', () => {
    expect(evaluateDraft({ html: '<p>服务端</p>\n', baseVersion: 5, at: 1 }, server)).toBe('none')
  })
  it('服务端未变且内容不同 → 恢复', () => {
    expect(evaluateDraft({ html: '<p>我写的</p>', baseVersion: 5, at: 1 }, server)).toBe('restore')
  })
  it('服务端后来又被保存过 → 作废', () => {
    expect(evaluateDraft({ html: '<p>旧</p>', baseVersion: 3, at: 1 }, server)).toBe('stale')
    expect(evaluateDraft({ html: '<p>旧</p>', baseVersion: 9, at: 1 }, server)).toBe('stale')
  })
})

function keeper() {
  const adapter = memoryDraftAdapter()
  const queue: (() => void)[] = []
  const k = createDraftKeeper(adapter, {
    now: () => 1000,
    schedule: (fn) => {
      queue.push(fn)
      return () => {
        const i = queue.indexOf(fn)
        if (i >= 0) queue.splice(i, 1)
      }
    },
  })
  return { adapter, queue, k }
}

describe('createDraftKeeper', () => {
  it('防抖：连续 queue 只落最后一份', async () => {
    const { adapter, queue, k } = keeper()
    k.queue('d', '<p>1</p>', 2)
    k.queue('d', '<p>2</p>', 2)
    expect(queue).toHaveLength(1)
    queue[0]!()
    await k.flush('d')
    expect(await adapter.get('d')).toEqual({ html: '<p>2</p>', baseVersion: 2, at: 1000 })
  })
  it('flush 立即写入并取消待执行的定时器', async () => {
    const { adapter, queue, k } = keeper()
    k.queue('d', '<p>x</p>', 1)
    await k.flush('d')
    expect(queue).toHaveLength(0)
    expect((await adapter.get('d'))?.html).toBe('<p>x</p>')
  })
  it('保存成功后 clear 同时丢掉待写入与已落盘的草稿', async () => {
    const { adapter, queue, k } = keeper()
    k.queue('d', '<p>x</p>', 1)
    await k.flush('d')
    k.queue('d', '<p>y</p>', 1)
    await k.clear('d')
    expect(queue).toHaveLength(0)
    expect(await adapter.get('d')).toBeUndefined()
    await k.flush('d')
    expect(await adapter.get('d')).toBeUndefined()
  })
  it('不同文档互不影响', async () => {
    const { adapter, k } = keeper()
    k.queue('a', '1', 1)
    k.queue('b', '2', 1)
    await k.flush('a')
    expect(await adapter.get('b')).toBeUndefined()
    await k.flush('b')
    expect((await adapter.get('b'))?.html).toBe('2')
  })
})

describe('localStorage 适配器', () => {
  it('读写删，坏数据与配额满不抛错', async () => {
    const data = new Map<string, string>()
    const storage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => {
        if (v.length > 50) throw new Error('quota')
        data.set(k, v)
      },
      removeItem: (k: string) => void data.delete(k),
    }
    const a = localStorageDraftAdapter(storage)
    await a.put('d', { html: 'a', baseVersion: 1, at: 1 })
    expect((await a.get('d'))?.html).toBe('a')
    await a.put('d', { html: 'x'.repeat(100), baseVersion: 1, at: 1 })
    expect((await a.get('d'))?.html).toBe('a')
    await a.del('d')
    expect(await a.get('d')).toBeUndefined()
    data.set('mm-rte-drafts:bad', '{oops')
    expect(await a.get('bad')).toBeUndefined()
  })
})
