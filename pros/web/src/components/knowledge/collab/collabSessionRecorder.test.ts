import { describe, expect, it } from 'vitest'
import {
  createSessionRecorder,
  summarizePayload,
  type SessionRecordEntry,
} from './collabSessionRecorder'

describe('collabSessionRecorder 记录结构', () => {
  it('记录包含类型 / 块 id / 操作者 / 时间戳 / payload 摘要', () => {
    const recorder = createSessionRecorder({ now: () => 1_234 })
    const entry = recorder.record({
      type: 'update',
      blockId: 'block-1',
      actorId: 'user-1',
      payload: { text: 'hello' },
    })
    expect(entry.type).toBe('update')
    expect(entry.blockId).toBe('block-1')
    expect(entry.actorId).toBe('user-1')
    expect(entry.ts).toBe(1_234)
    expect(entry.payload.shape).toBe('object')
    expect(entry.payload.keys).toEqual(['text'])
  })

  it('没有给时间戳时用记录器自己的时间源', () => {
    const recorder = createSessionRecorder({ now: () => 999 })
    expect(recorder.record({ type: 'flush' }).ts).toBe(999)
  })

  it('类型 / 块 id / 操作者会被裁剪长度，避免被当成正文通道', () => {
    const recorder = createSessionRecorder()
    const entry = recorder.record({
      type: 'x'.repeat(200),
      blockId: 'b'.repeat(400),
      actorId: 'a'.repeat(200),
    })
    expect(entry.type.length).toBe(32)
    expect(entry.blockId.length).toBe(128)
    expect(entry.actorId.length).toBe(64)
  })
})

describe('collabSessionRecorder 隐私边界', () => {
  it('字符串载荷只保留长度，不落原文', () => {
    const recorder = createSessionRecorder()
    recorder.record({ type: 'update', payload: '这是一段不该进日志的正文' })
    const json = recorder.exportJSON()
    expect(json).not.toContain('不该进日志的正文')
    expect(recorder.list()[0]?.payload.length).toBe('这是一段不该进日志的正文'.length)
    expect(recorder.list()[0]?.payload.shape).toBe('text')
  })

  it('对象载荷只保留字段名，不保留字段值', () => {
    const recorder = createSessionRecorder()
    recorder.record({ type: 'update', payload: { title: '机密标题', body: '机密正文' } })
    const json = recorder.exportJSON()
    expect(json).not.toContain('机密标题')
    expect(json).not.toContain('机密正文')
    expect(recorder.list()[0]?.payload.keys).toEqual(['title', 'body'])
  })

  it('字节载荷只保留字节数', () => {
    const recorder = createSessionRecorder()
    recorder.record({ type: 'update', payload: new Uint8Array([1, 2, 3, 4]) })
    expect(recorder.list()[0]?.payload.shape).toBe('binary')
    expect(recorder.list()[0]?.payload.length).toBe(4)
  })

  it('summarizePayload 对空值与非对象都有稳定形状', () => {
    expect(summarizePayload(undefined)).toEqual({ keys: [], length: 0, shape: 'empty' })
    expect(summarizePayload(null)).toEqual({ keys: [], length: 0, shape: 'empty' })
    expect(summarizePayload(42).shape).toBe('text')
    expect(summarizePayload(true).shape).toBe('text')
  })
})

describe('collabSessionRecorder 容量与导出', () => {
  it('超过上限时环形淘汰最旧记录', () => {
    const recorder = createSessionRecorder({ limit: 3 })
    for (let i = 0; i < 6; i += 1) recorder.record({ type: `t${i}` })
    expect(recorder.size()).toBe(3)
    expect(recorder.list().map((e) => e.type)).toEqual(['t3', 't4', 't5'])
  })

  it('limit 为 0 或负数时兜底成 1', () => {
    expect(createSessionRecorder({ limit: 0 }).limit()).toBe(1)
    expect(createSessionRecorder({ limit: -5 }).limit()).toBe(1)
  })

  it('export 返回可回放的 JSON 数组（按写入顺序）', () => {
    const recorder = createSessionRecorder()
    recorder.record({ type: 'update', ts: 3 })
    recorder.record({ type: 'batch', ts: 1 })
    recorder.record({ type: 'flush', ts: 2 })
    const exported = recorder.export()
    expect(Array.isArray(exported)).toBe(true)
    const types = exported.map((e: SessionRecordEntry) => e.type)
    expect(types).toEqual(['update', 'batch', 'flush'])
    expect(JSON.parse(recorder.exportJSON())).toHaveLength(3)
  })

  it('list 返回副本，改副本不影响内部记录', () => {
    const recorder = createSessionRecorder()
    recorder.record({ type: 'update', payload: { a: 1 } })
    const list = recorder.list()
    list[0]!.type = 'tampered'
    list[0]!.payload.keys.push('injected')
    expect(recorder.list()[0]?.type).toBe('update')
    expect(recorder.list()[0]?.payload.keys).toEqual(['a'])
  })

  it('clear 清空全部记录', () => {
    const recorder = createSessionRecorder()
    recorder.record({ type: 'update' })
    recorder.record({ type: 'batch' })
    recorder.clear()
    expect(recorder.size()).toBe(0)
    expect(recorder.export()).toHaveLength(0)
    expect(JSON.parse(recorder.exportJSON())).toHaveLength(0)
  })

  it('默认上限是 500 条', () => {
    expect(createSessionRecorder().limit()).toBe(500)
  })
})

