// @vitest-environment happy-dom
/** 概览冷启动裁剪（清单 v2 #85）：首屏只拉概览，面板可见时才补请求。 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'

const mocks = vi.hoisted(() => ({
  summaryMock: vi.fn(),
  eventsMock: vi.fn(),
  qualityMock: vi.fn(),
  similarMock: vi.fn(),
  boardMock: vi.fn(),
  dictMock: vi.fn(),
}))
const summaryMock = mocks.summaryMock
const eventsMock = mocks.eventsMock
const qualityMock = mocks.qualityMock
const similarMock = mocks.similarMock
const boardMock = mocks.boardMock
const dictMock = mocks.dictMock

vi.mock('../../api/knowledge', () => ({
  getKnowledgeSummaryLite: mocks.summaryMock,
  listKnowledgeEvents: mocks.eventsMock,
  listQualityIssues: mocks.qualityMock,
  listSimilarDocs: mocks.similarMock,
  exportKnowledgeTree: vi.fn(async () => ({ filename: 't.md', format: 'markdown', content: '' })),
  exportKnowledgeSpaceZip: vi.fn(async () => undefined),
}))
vi.mock('../../api/knowledge_v5', () => ({
  getDocPropsBoard: mocks.boardMock,
  listTagDict: mocks.dictMock,
  addTagDict: vi.fn(),
  deleteTagDict: vi.fn(),
}))

import SpaceHome from './SpaceHome.vue'

/** 可控的 IntersectionObserver：手动触发「进入视口」。 */
class FakeObserver {
  static instances: FakeObserver[] = []
  elements: Element[] = []
  callback: (entries: unknown[]) => void
  constructor(callback: (entries: unknown[]) => void) {
    this.callback = callback
    FakeObserver.instances.push(this)
  }
  observe(el: Element) {
    this.elements.push(el)
  }
  unobserve(el: Element) {
    this.elements = this.elements.filter((item) => item !== el)
  }
  disconnect() {
    this.elements = []
  }
  takeRecords() {
    return []
  }
}

describe('概览冷启动裁剪', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    summaryMock.mockResolvedValue({
      nodeCount: 54,
      docCount: 47,
      folderCount: 1,
      commentCount: 8,
      openComments: 4,
      tagCount: 8,
      recentUpdates: [],
      health: [],
    })
    eventsMock.mockResolvedValue([])
    qualityMock.mockResolvedValue([])
    similarMock.mockResolvedValue([])
    boardMock.mockResolvedValue([])
    dictMock.mockResolvedValue([])
    FakeObserver.instances = []
    ;(globalThis as unknown as { IntersectionObserver: unknown }).IntersectionObserver = FakeObserver
  })

  it('首屏只发概览一个请求，其余延后', async () => {
    const wrapper = mount(SpaceHome, {
      props: { projectId: 'p1', spaceId: 's1' },
      global: {
        stubs: {
          'el-skeleton': true,
          'el-button': true,
          'el-input': true,
          'el-icon': true,
          'el-radio-group': true,
          'el-radio-button': true,
          'el-table': true,
          'el-table-column': true,
          SpaceMembers: true,
        },
      },
    })
    await new Promise((r) => setTimeout(r, 60))

    expect(summaryMock).toHaveBeenCalledTimes(1)
    expect(eventsMock).not.toHaveBeenCalled()
    expect(qualityMock).not.toHaveBeenCalled()
    expect(similarMock).not.toHaveBeenCalled()
    expect(boardMock).not.toHaveBeenCalled()
    expect(dictMock).not.toHaveBeenCalled()

    // 面板进入视口后才补请求。
    const observer = FakeObserver.instances[FakeObserver.instances.length - 1]
    expect(observer).toBeTruthy()
    const qualityEl = wrapper.element.querySelector('[data-cold-resource="quality"]')
    expect(qualityEl).toBeTruthy()
    observer.callback(
      observer.elements.map((el) => ({ isIntersecting: true, target: el })),
    )
    await new Promise((r) => setTimeout(r, 60))

    expect(qualityMock).toHaveBeenCalledTimes(1)
    expect(eventsMock).toHaveBeenCalledTimes(1)
    expect(similarMock).toHaveBeenCalledTimes(1)
    expect(boardMock).toHaveBeenCalledTimes(1)
    expect(dictMock).toHaveBeenCalledTimes(1)
    // 每个资源只请求一次。
    expect(summaryMock).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })
})
