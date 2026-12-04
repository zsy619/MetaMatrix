// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { announce, clearAnnouncement } from './a11yAnnounce'

afterEach(() => {
  document.body.innerHTML = ''
  vi.useRealTimers()
})

describe('a11yAnnounce', () => {
  it('只挂一个 live region，且是视觉隐藏但可读', () => {
    announce('已保存')
    announce('已保存')
    const regions = document.querySelectorAll('#mm-a11y-announcer')
    expect(regions).toHaveLength(1)
    const el = regions[0] as HTMLElement
    expect(el.getAttribute('aria-live')).toBe('polite')
    expect(el.getAttribute('role')).toBe('status')
    expect(el.style.display).not.toBe('none')
    expect(el.style.visibility).not.toBe('hidden')
  })

  it('同一句话连续两次也会重播：先清空再写入', () => {
    vi.useFakeTimers()
    announce('保存失败')
    expect(document.getElementById('mm-a11y-announcer')?.textContent).toBe('')
    vi.advanceTimersByTime(40)
    expect(document.getElementById('mm-a11y-announcer')?.textContent).toBe('保存失败')
    announce('保存失败')
    expect(document.getElementById('mm-a11y-announcer')?.textContent).toBe('')
    vi.advanceTimersByTime(40)
    expect(document.getElementById('mm-a11y-announcer')?.textContent).toBe('保存失败')
  })

  it('assertive 会切换 aria-live 等级', () => {
    announce('文档已冻结', { assertive: true })
    expect(document.getElementById('mm-a11y-announcer')?.getAttribute('aria-live')).toBe('assertive')
  })

  it('空消息不写、clearAnnouncement 清空', () => {
    announce('')
    expect(document.getElementById('mm-a11y-announcer')).toBeNull()
    announce('有内容')
    clearAnnouncement()
    expect(document.getElementById('mm-a11y-announcer')?.textContent).toBe('')
  })
})
