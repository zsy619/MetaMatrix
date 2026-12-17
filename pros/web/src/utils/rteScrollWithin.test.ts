// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { scrollWithinContainer } from './rteScrollWithin'

describe('scrollWithinContainer', () => {
  it('只滚动最近的纵向容器，外层页面的滚动位置不变', () => {
    const outer = document.createElement('div')
    const pane = document.createElement('div')
    const target = document.createElement('div')
    pane.style.overflowY = 'auto'
    outer.style.overflowY = 'auto'
    pane.append(target)
    outer.append(pane)
    document.body.append(outer)
    Object.defineProperty(pane, 'scrollHeight', { value: 800 })
    Object.defineProperty(pane, 'clientHeight', { value: 200 })
    Object.defineProperty(outer, 'scrollHeight', { value: 800 })
    Object.defineProperty(outer, 'clientHeight', { value: 200 })
    pane.getBoundingClientRect = () => ({ top: 0, bottom: 200, height: 200, left: 0, right: 100, width: 100, x: 0, y: 0, toJSON() {} })
    target.getBoundingClientRect = () => ({ top: 360, bottom: 400, height: 40, left: 0, right: 100, width: 100, x: 0, y: 360, toJSON() {} })
    pane.scrollTo = ((opts: ScrollToOptions) => { pane.scrollTop = Number(opts.top) }) as typeof pane.scrollTo
    outer.scrollTo = ((opts: ScrollToOptions) => { outer.scrollTop = Number(opts.top) }) as typeof outer.scrollTo
    scrollWithinContainer(target, 'start')
    expect(pane.scrollTop).toBe(360)
    expect(outer.scrollTop).toBe(0)
    outer.remove()
  })
})
