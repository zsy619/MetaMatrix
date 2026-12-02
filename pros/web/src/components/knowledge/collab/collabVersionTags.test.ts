import { describe, expect, it } from 'vitest'
import {
  collectTagStats,
  filterVersions,
  loadVersionTags,
  memoryVersionTagStore,
  normalizeTag,
  saveVersionTags,
  toggleVersionTag,
  versionDisplayTitle,
  versionTagsOf,
  type VersionTagMap,
} from './collabVersionTags'

const versions = [
  { id: 'v1', label: '发布版', title: '一版', saveVersion: 1, authorName: '张三' },
  { id: 'v2', label: '', title: '二版', saveVersion: 2, authorName: '李四' },
  { id: 'v3', label: '终稿', title: '三版', saveVersion: 3, authorName: '张三' },
]

describe('collabVersionTags · 标签增删', () => {
  it('加标签与去标签', () => {
    let map: VersionTagMap = {}
    map = toggleVersionTag(map, 'v1', '评审稿')
    expect(versionTagsOf(map, 'v1')).toEqual(['评审稿'])
    map = toggleVersionTag(map, 'v1', '终稿')
    expect(versionTagsOf(map, 'v1')).toEqual(['评审稿', '终稿'])
    map = toggleVersionTag(map, 'v1', '评审稿')
    expect(versionTagsOf(map, 'v1')).toEqual(['终稿'])
    map = toggleVersionTag(map, 'v1', '终稿')
    expect(versionTagsOf(map, 'v1')).toEqual([])
  })

  it('标签归一化：去空白、去重、限长', () => {
    expect(normalizeTag('  评审 稿 ')).toBe('评审 稿')
    expect(normalizeTag('x'.repeat(30))).toHaveLength(16)
  })

  it('统计标签使用次数', () => {
    const map: VersionTagMap = {
      v1: ['评审稿', '终稿'],
      v2: ['评审稿'],
    }
    expect(collectTagStats(map)).toEqual([
      { tag: '评审稿', count: 2 },
      { tag: '终稿', count: 1 },
    ])
  })
})

describe('collabVersionTags · 筛选与搜索', () => {
  const tagMap: VersionTagMap = {
    v1: ['评审稿'],
    v2: ['草稿'],
  }

  it('按标签筛选', () => {
    const rows = filterVersions(versions, { tag: '评审稿', tagMap })
    expect(rows.map((v) => v.id)).toEqual(['v1'])
  })

  it('关键词命中标签 / 备注 / 作者 / 版本号', () => {
    expect(filterVersions(versions, { keyword: '评审稿', tagMap }).map((v) => v.id)).toEqual(['v1'])
    expect(filterVersions(versions, { keyword: '终稿', tagMap }).map((v) => v.id)).toEqual(['v3'])
    expect(filterVersions(versions, { keyword: '李四', tagMap }).map((v) => v.id)).toEqual(['v2'])
    expect(filterVersions(versions, { keyword: 'v3', tagMap }).map((v) => v.id)).toEqual(['v3'])
    expect(filterVersions(versions, { keyword: '不存在的词', tagMap })).toHaveLength(0)
  })

  it('展示名优先用标签，其次备注，最后版本号', () => {
    expect(versionDisplayTitle(versions[0]!, ['评审稿'])).toBe('评审稿')
    expect(versionDisplayTitle(versions[0]!, [])).toBe('发布版')
    expect(versionDisplayTitle(versions[1]!, [])).toBe('版本 2')
  })
})

describe('collabVersionTags · 本地存储', () => {
  it('保存后能读回来', () => {
    const store = memoryVersionTagStore()
    saveVersionTags('doc-1', { v1: ['评审稿'] }, store)
    expect(loadVersionTags('doc-1', store)).toEqual({ v1: ['评审稿'] })
    expect(loadVersionTags('doc-2', store)).toEqual({})
  })
})

