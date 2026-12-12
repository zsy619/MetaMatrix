// @vitest-environment node
import assert from 'node:assert/strict'
import { createRafScheduler } from './rteRafSchedule.ts'

{
  const calls: number[] = []
  const queue: FrameRequestCallback[] = []
  const sched = createRafScheduler({
    raf: (cb) => {
      queue.push(cb)
      return queue.length
    },
    caf: () => {
      queue.length = 0
    },
  })
  sched.schedule(() => calls.push(1))
  sched.schedule(() => calls.push(2))
  sched.schedule(() => calls.push(3))
  assert.equal(calls.length, 0)
  assert.equal(queue.length, 1)
  queue[0]!(0)
  assert.deepEqual(calls, [3], '同帧多次 schedule 只跑最后一次')
  assert.equal(sched.pending(), false)
}

{
  let ran = 0
  const queue: FrameRequestCallback[] = []
  const sched = createRafScheduler({
    raf: (cb) => {
      queue.push(cb)
      return 1
    },
    caf: () => {
      queue.length = 0
    },
  })
  sched.schedule(() => {
    ran += 1
  })
  assert.equal(sched.pending(), true)
  sched.cancel()
  assert.equal(sched.pending(), false)
  assert.equal(ran, 0, 'cancel 后不应执行')
}

{
  const g = globalThis as { requestAnimationFrame?: unknown; cancelAnimationFrame?: unknown }
  const prevRaf = g.requestAnimationFrame
  const prevCaf = g.cancelAnimationFrame
  delete g.requestAnimationFrame
  delete g.cancelAnimationFrame
  try {
    let ran = 0
    const sched = createRafScheduler()
    sched.schedule(() => {
      ran += 1
    })
    assert.equal(ran, 1, '无 rAF 时同步执行')
  } finally {
    if (prevRaf !== undefined) g.requestAnimationFrame = prevRaf
    else delete g.requestAnimationFrame
    if (prevCaf !== undefined) g.cancelAnimationFrame = prevCaf
    else delete g.cancelAnimationFrame
  }
}

{
  let syncRan = 0
  const sched = createRafScheduler({
    raf: (cb) => {
      cb(0)
      return 0
    },
    caf: () => {},
  })
  sched.schedule(() => {
    syncRan += 1
  })
  assert.equal(syncRan, 1, '注入的同步 rAF 立刻执行')
}

console.log('rteRafSchedule.test.ts ok')
