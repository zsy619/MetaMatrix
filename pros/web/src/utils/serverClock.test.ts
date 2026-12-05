import { describe, expect, it, beforeEach } from 'vitest'
import {
  applyServerTime,
  resetServerClock,
  serverClockAnchored,
  serverClockOffsetMs,
  serverNow,
  syncServerClock,
} from './serverClock'

describe('serverClock', () => {
  beforeEach(() => {
    resetServerClock()
  })

  it('未校准时与本地时间一致', () => {
    expect(serverClockAnchored()).toBe(false)
    expect(serverClockOffsetMs()).toBe(0)
    expect(Math.abs(serverNow() - Date.now())).toBeLessThan(50)
  })

  it('按服务端时间校准偏移', () => {
    applyServerTime(Date.now() + 5 * 60 * 1000)
    expect(serverClockAnchored()).toBe(true)
    expect(serverClockOffsetMs()).toBeGreaterThan(4 * 60 * 1000)
    expect(serverNow()).toBeGreaterThan(Date.now())
  })

  it('真实的大幅时钟偏移也必须被采纳', () => {
    // 客户端时钟快 3 天：正是这个功能要治的病，不能被上限挡掉。
    applyServerTime(Date.now() - 3 * 24 * 60 * 60 * 1000)
    expect(serverClockAnchored()).toBe(true)
    expect(serverClockOffsetMs()).toBeLessThan(-2 * 24 * 60 * 60 * 1000)
  })

  it('明显不是时间的值直接丢弃', () => {
    applyServerTime(0)
    expect(serverClockAnchored()).toBe(false)
    applyServerTime(Date.now() + 10 * 365 * 24 * 60 * 60 * 1000)
    expect(serverClockAnchored()).toBe(false)
    expect(serverClockOffsetMs()).toBe(0)
  })

  it('从响应头读服务端时间', () => {
    syncServerClock({ get: (name) => (name.toLowerCase() === 'x-server-time' ? String(Date.now() + 1000) : null) })
    expect(serverClockAnchored()).toBe(true)
    expect(serverClockOffsetMs()).toBeGreaterThan(0)
  })

  it('没有该头或值非法时不动', () => {
    syncServerClock({ get: () => null })
    expect(serverClockAnchored()).toBe(false)
    syncServerClock({ get: () => '不是数字' })
    expect(serverClockAnchored()).toBe(false)
  })
})
