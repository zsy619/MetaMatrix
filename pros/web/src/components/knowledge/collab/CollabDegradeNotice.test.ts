// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import CollabDegradeNotice from './CollabDegradeNotice.vue'
import type { CollabBackpressureMetrics } from './collabBackpressure'

function metrics(overrides: Partial<CollabBackpressureMetrics> = {}): CollabBackpressureMetrics {
  return {
    link: 'online',
    pendingMessages: 0,
    pendingAcks: 0,
    timeoutStreak: 0,
    unstableMs: 0,
    sinceLastInboundMs: 0,
    heartbeatEnabled: true,
    degraded: false,
    reason: '',
    lastSyncAt: 0,
    lastHeartbeatAt: 0,
    ...overrides,
  }
}

describe('CollabDegradeNotice', () => {
  it('非降级也非恢复时不渲染任何东西', () => {
    const wrapper = mount(CollabDegradeNotice, { props: { degraded: false } })
    expect(wrapper.find('.collab-degrade').exists()).toBe(false)
    wrapper.unmount()
  })

  it('降级时给出中文提示，并展示积压条数', () => {
    const wrapper = mount(CollabDegradeNotice, {
      props: {
        degraded: true,
        reason: '本地队列积压（待发送 40 条）',
        metrics: metrics({ pendingMessages: 40, pendingAcks: 3 }),
      },
    })
    const text = wrapper.find('.collab-degrade__text').text()
    expect(text).toContain('协同连接降级中')
    expect(text).toContain('本地队列积压')
    expect(wrapper.find('.collab-degrade__count').text()).toBe('积压 43')
    expect(wrapper.find('.collab-degrade').attributes('role')).toBe('status')
    wrapper.unmount()
  })

  it('恢复后给出「已恢复」提示', () => {
    const wrapper = mount(CollabDegradeNotice, {
      props: { degraded: false, recovered: true },
    })
    expect(wrapper.find('.collab-degrade__text').text()).toBe('协同连接已恢复实时同步')
    expect(wrapper.find('.collab-degrade').classes()).toContain('is-recovered')
    wrapper.unmount()
  })
})

