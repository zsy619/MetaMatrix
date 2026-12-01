import { describe, expect, it } from 'vitest'
import { createWorkspaceSync, mergeWorkspaceState, type WorkspaceTransport } from './kbWorkspaceSync'

function fakeServer(initial?: { state: Record<string, unknown>; version: number }) {
  const box = { state: initial?.state ?? {}, version: initial?.version ?? 0, saves: 0, offline: false }
  const transport: WorkspaceTransport = {
    load: async () => {
      if (box.offline) throw new Error('offline')
      return { state: box.state, version: box.version }
    },
    save: async (state, version) => {
      if (box.offline) throw new Error('offline')
      box.saves += 1
      if (version !== box.version) return { ok: false, latest: { state: box.state, version: box.version } }
      box.state = state
      box.version += 1
      return { ok: true, version: box.version }
    },
  }
  return { box, transport }
}

const manual = () => {
  const queue: (() => void)[] = []
  return {
    schedule: (fn: () => void) => {
      queue.push(fn)
      return () => {
        const i = queue.indexOf(fn)
        if (i >= 0) queue.splice(i, 1)
      }
    },
    queue,
  }
}

describe('mergeWorkspaceState', () => {
  it('字符串数组取并集', () => {
    expect(mergeWorkspaceState({ pinned: ['a', 'b'] }, { pinned: ['b', 'c'] }, 'local')).toEqual({ pinned: ['a', 'b', 'c'] })
  })
  it('带 id 的数组按 id 合并，同 id 以优先方为准', () => {
    const local = { folders: [{ id: '1', name: '本机' }, { id: '2', name: '新' }] }
    const remote = { folders: [{ id: '1', name: '云端' }, { id: '3', name: '云端新' }] }
    expect((mergeWorkspaceState(local, remote, 'local') as typeof local).folders.map((f) => f.name).sort()).toEqual(['云端新', '新', '本机'])
    expect((mergeWorkspaceState(local, remote, 'remote') as typeof local).folders.find((f) => f.id === '1')?.name).toBe('云端')
  })
  it('对象按键递归合并，标量以优先方为准', () => {
    const merged = mergeWorkspaceState({ quota: 1, tags: { a: ['x'] } }, { quota: 2, tags: { a: ['y'], b: ['z'] } }, 'remote') as {
      quota: number
      tags: Record<string, string[]>
    }
    expect(merged.quota).toBe(2)
    expect(merged.tags.a.sort()).toEqual(['x', 'y'])
    expect(merged.tags.b).toEqual(['z'])
  })
  it('无 id 的对象数组按内容去重', () => {
    expect(mergeWorkspaceState({ links: [{ from: 'a', to: 'b' }] }, { links: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }] }, 'local')).toEqual({
      links: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }],
    })
  })
})

describe('createWorkspaceSync', () => {
  it('服务端为空时把本机状态推上去', async () => {
    const { box, transport } = fakeServer()
    const sync = createWorkspaceSync(transport)
    const merged = await sync.init({ pinned: ['a'] })
    expect(merged).toEqual({ pinned: ['a'] })
    expect(box.version).toBe(1)
    expect(box.state).toEqual({ pinned: ['a'] })
  })

  it('服务端有数据时合并本机并回写', async () => {
    const { box, transport } = fakeServer({ state: { pinned: ['b'] }, version: 3 })
    const sync = createWorkspaceSync(transport)
    const merged = await sync.init({ pinned: ['a'] })
    expect((merged.pinned as string[]).sort()).toEqual(['a', 'b'])
    expect(box.version).toBe(4)
  })

  it('服务端已包含本机内容时不重复写', async () => {
    const { box, transport } = fakeServer({ state: { pinned: ['a'] }, version: 2 })
    const sync = createWorkspaceSync(transport)
    await sync.init({ pinned: ['a'] })
    expect(box.saves).toBe(0)
  })

  it('防抖：连续 push 只写最后一份', async () => {
    const { box, transport } = fakeServer({ state: {}, version: 1 })
    const timer = manual()
    const sync = createWorkspaceSync(transport, { schedule: timer.schedule })
    await sync.init({})
    sync.push({ n: 1 })
    sync.push({ n: 2 })
    expect(timer.queue).toHaveLength(1)
    timer.queue[0]!()
    await sync.flush()
    expect(box.state).toEqual({ n: 2 })
    expect(box.saves).toBe(1)
    expect(sync.status).toBe('idle')
  })

  it('版本冲突时以本机优先合并后重试并通知', async () => {
    const { box, transport } = fakeServer({ state: { pinned: ['a'] }, version: 1 })
    const merges: unknown[] = []
    const sync = createWorkspaceSync(transport, { onMerged: (s) => merges.push(s), schedule: manual().schedule })
    await sync.init({ pinned: ['a'] })
    box.state = { pinned: ['a', 'other-device'] }
    box.version = 5
    sync.push({ pinned: ['a', 'mine'] })
    await sync.flush()
    expect((box.state.pinned as string[]).sort()).toEqual(['a', 'mine', 'other-device'])
    expect(box.version).toBe(6)
    expect(merges).toHaveLength(1)
  })

  it('断网时保持脏标记，恢复后再次 flush 能写入', async () => {
    const { box, transport } = fakeServer({ state: {}, version: 1 })
    const sync = createWorkspaceSync(transport, { schedule: manual().schedule })
    await sync.init({})
    box.offline = true
    sync.push({ n: 1 })
    await sync.flush()
    expect(sync.status).toBe('offline')
    box.offline = false
    await sync.flush()
    expect(box.state).toEqual({ n: 1 })
    expect(sync.status).toBe('idle')
  })

  it('载入失败时返回本机状态', async () => {
    const { box, transport } = fakeServer()
    box.offline = true
    const sync = createWorkspaceSync(transport)
    expect(await sync.init({ x: 1 })).toEqual({ x: 1 })
    expect(sync.status).toBe('offline')
  })
})
