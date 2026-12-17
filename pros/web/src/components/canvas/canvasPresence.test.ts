// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import {
  canvasBlockBox,
  canvasCursorFromPointer,
  canvasPeersFromStates,
  decodeCanvasCursor,
  isCanvasPeerStale,
  pickCanvasBlockId,
} from './canvasPresence'

describe('画布 presence 坐标换算', () => {
  it('按缩放比例把屏幕坐标换算成内容坐标', () => {
    const point = canvasCursorFromPointer(210, 130, { left: 10, top: 30 }, 2)
    expect(point.x).toBe(100)
    expect(point.y).toBe(50)
  })

  it('缩放非法时按 1 处理', () => {
    const point = canvasCursorFromPointer(110, 130, { left: 10, top: 30 }, 0)
    expect(point).toEqual({ x: 100, y: 100 })
  })
})

describe('画布 presence 块占用', () => {
  it('从事件目标往上找可占用块', () => {
    const host = document.createElement('div')
    host.setAttribute('data-cv-block-id', 'b-1')
    const child = document.createElement('span')
    host.appendChild(child)
    expect(pickCanvasBlockId(child)).toBe('b-1')
  })

  it('没有标记时返回 null', () => {
    const host = document.createElement('div')
    expect(pickCanvasBlockId(host)).toBeNull()
    expect(pickCanvasBlockId(null)).toBeNull()
  })

  it('占用框换算到内容坐标系', () => {
    const box = canvasBlockBox(
      { left: 120, top: 80, width: 200, height: 100 },
      { left: 20, top: 30 },
      2,
    )
    expect(box).toEqual({ left: 50, top: 25, width: 100, height: 50 })
  })
})

describe('画布 presence 解析', () => {
  it('解析 awareness 里的光标', () => {
    const cursor = decodeCanvasCursor({ x: 12, y: 34, blockId: 'b-2', zoom: 1.5 })
    expect(cursor?.x).toBe(12)
    expect(cursor?.y).toBe(34)
    expect(cursor?.blockId).toBe('b-2')
    expect(cursor?.zoom).toBe(1.5)
  })

  it('结构不对时返回 null', () => {
    expect(decodeCanvasCursor(null)).toBeNull()
    expect(decodeCanvasCursor({ x: 'a', y: 1 })).toBeNull()
  })

  it('从 awareness 状态里挑出他人光标（跳过自己）', () => {
    const states = new Map<number, unknown>([
      [1, { user: { id: 'u1', name: '我' }, canvas: { x: 1, y: 1 } }],
      [2, { user: { id: 'u2', name: '同事' }, canvas: { x: 5, y: 6 } }],
      [3, { user: { id: 'u3' } }],
    ])
    const peers = canvasPeersFromStates(states, 1, () => '#000')
    expect(peers).toHaveLength(1)
    expect(peers[0]!.name).toBe('同事')
    expect(peers[0]!.cursor.x).toBe(5)
  })

  it('太久没上报的光标算过期', () => {
    const peer = {
      clientId: 2,
      id: 'u2',
      name: '同事',
      color: '#000',
      cursor: { x: 1, y: 1, at: 1000 },
    }
    expect(isCanvasPeerStale(peer, 2000)).toBe(false)
    expect(isCanvasPeerStale(peer, 40_000)).toBe(true)
  })
})
