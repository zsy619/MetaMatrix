import { describe, expect, it } from 'vitest'
import { emptyKbState, type KbDocRef, type KbState } from './kbHundred'
import {
  advanceImport,
  buildHomeDigest,
  cleanImportName,
  folderDescendants,
  groupSearchHits,
  highlightParts,
  importProgress,
  moveDocs,
  moveFolders,
  parseSearchQuery,
  planMarkdownImport,
  pushSearchHistory,
  recommendTemplates,
  suggestFromHistory,
} from './kbDeep'

function stateWithFolders(): KbState {
  return {
    ...emptyKbState(),
    folders: [
      { id: 'a', name: 'A', parentId: null },
      { id: 'b', name: 'B', parentId: 'a' },
      { id: 'c', name: 'C', parentId: 'b' },
      { id: 'd', name: 'D', parentId: null },
    ],
  }
}

describe('检索语法', () => {
  it('解析 title/tag/from 并保留正文', () => {
    expect(parseSearchQuery('title:周报 tag:运营 from:李雷 上线')).toEqual({
      text: '上线',
      title: ['周报'],
      tag: ['运营'],
      from: ['李雷'],
    })
  })
  it('引号包住含空格的值，中文冒号与中文字段名也认', () => {
    const p = parseSearchQuery('标题：“Q3 计划” 标签:重点 目标')
    expect(p.title).toEqual(['Q3 计划'])
    expect(p.tag).toEqual(['重点'])
    expect(p.text).toBe('目标')
  })
  it('未知字段当普通文本', () => {
    expect(parseSearchQuery('foo:bar').text).toBe('foo:bar')
  })
})

describe('检索分组', () => {
  it('按知识库分组，未归类单独成组', () => {
    const groups = groupSearchHits([
      { spaceId: 'a', spaceName: '产品', title: '一' },
      { spaceId: 'b', spaceName: '研发', title: '二' },
      { spaceId: 'a', spaceName: '产品', title: '三' },
      { title: '散' },
    ])
    expect(groups.map((g) => g.spaceName)).toEqual(['产品', '研发', '未归类'])
    expect(groups[0]!.hits.map((h) => h.title)).toEqual(['一', '三'])
  })
})

describe('高亮', () => {
  it('命中片段被标出，长词优先并合并重叠', () => {
    const parts = highlightParts('知识库搜索支持高亮', ['搜索', '搜索支持'])
    expect(parts.filter((p) => p.hit).map((p) => p.text)).toEqual(['搜索支持'])
    expect(parts.map((p) => p.text).join('')).toBe('知识库搜索支持高亮')
  })
  it('忽略大小写', () => {
    expect(highlightParts('Hello World', ['world']).find((p) => p.hit)?.text).toBe('World')
  })
  it('长文本从命中处前 20 字截取并加省略号', () => {
    const text = 'x'.repeat(100) + '目标' + 'y'.repeat(100)
    const parts = highlightParts(text, ['目标'])
    expect(parts[0]).toEqual({ text: '…', hit: false })
    expect(parts.some((p) => p.hit && p.text === '目标')).toBe(true)
  })
  it('无关键词时只截断', () => {
    expect(highlightParts('abc', [])).toEqual([{ text: 'abc', hit: false }])
  })

  // 条 052：多字节安全。
  // 旧实现用 toLower() 后的字节下标切原串，
  // 而 'İ'(U+0130) 折叠后字节数会变（3 → 2），
  // 导致下标错位、高亮到错误的字符上。
  it('大小写折叠会改变长度的字符不会让高亮错位', () => {
    const parts = highlightParts('İstanbul budget', ['budget'])
    expect(parts.filter((p) => p.hit).map((p) => p.text)).toEqual(['budget'])
    expect(parts.map((p) => p.text).join('')).toBe('İstanbul budget')
  })

  it('中文按码点命中', () => {
    const parts = highlightParts('本季度预算超支', ['预算'])
    expect(parts.filter((p) => p.hit).map((p) => p.text)).toEqual(['预算'])
  })

  it('多处出现都会被标记', () => {
    const parts = highlightParts('预算一，预算二', ['预算'])
    expect(parts.filter((p) => p.hit).map((p) => p.text)).toEqual(['预算', '预算'])
  })

  // 条 009：树搜索此前用 v-html + 「先整体转义再匹配」，
  // 遇到 & < > 这类字符就匹配不上（搜 "A&B" 高亮不出来）。
  it('含 & 的关键词能正常命中', () => {
    const parts = highlightParts('A&B 预算', ['A&B'])
    expect(parts.filter((p) => p.hit).map((p) => p.text)).toEqual(['A&B'])
  })

  it('含 < 的关键词能正常命中', () => {
    const parts = highlightParts('a<b 预算', ['a<b'])
    expect(parts.filter((p) => p.hit).map((p) => p.text)).toEqual(['a<b'])
  })

  it('多个关键词分别标记', () => {
    // 用不重叠的词，避免触发重叠合并（重叠合并另有测试覆盖）。
    const parts = highlightParts('预算 与 报告', ['预算', '报告'])
    expect(parts.filter((p) => p.hit).map((p) => p.text)).toEqual(['预算', '报告'])
  })

  it('原文内容不被改写（不会吞掉字符）', () => {
    const parts = highlightParts('A&B 预算', ['A&B'])
    expect(parts.map((p) => p.text).join('')).toBe('A&B 预算')
  })
})

describe('检索历史', () => {
  it('去重置顶并限长', () => {
    expect(pushSearchHistory(['a', 'b', 'c'], 'b', 3)).toEqual(['b', 'a', 'c'])
    expect(pushSearchHistory(['a', 'b'], 'c', 2)).toEqual(['c', 'a'])
    expect(pushSearchHistory(['a'], '  ')).toEqual(['a'])
  })
  it('前缀联想不含完全相同项', () => {
    expect(suggestFromHistory(['周报', '周报模板', '月报'], '周报')).toEqual(['周报模板'])
  })
})

describe('文件夹批量移动', () => {
  it('子孙集合包含自身', () => {
    expect([...folderDescendants(stateWithFolders(), 'a')].sort()).toEqual(['a', 'b', 'c'])
  })
  it('禁止移入自己的子孙', () => {
    const r = moveFolders(stateWithFolders(), ['a'], 'c')
    expect(r.error).toBeTruthy()
    expect(r.moved).toBe(0)
  })
  it('批量移动并统计数量，父级不变的不计', () => {
    const r = moveFolders(stateWithFolders(), ['b', 'c'], 'd')
    expect(r.moved).toBe(2)
    expect(r.state.folders.find((f) => f.id === 'c')?.parentId).toBe('d')
    expect(moveFolders(r.state, ['b'], 'd').moved).toBe(0)
  })
  it('目标不存在报错；null 表示根目录', () => {
    expect(moveFolders(stateWithFolders(), ['a'], 'zzz').error).toBeTruthy()
    expect(moveFolders(stateWithFolders(), ['b'], null).state.folders.find((f) => f.id === 'b')?.parentId).toBeNull()
  })
  it('批量放入与移回根目录', () => {
    const placed = moveDocs(stateWithFolders(), ['x', 'y'], 'a')
    expect(placed.moved).toBe(2)
    expect(placed.state.placement).toEqual({ x: 'a', y: 'a' })
    const back = moveDocs(placed.state, ['x', 'nope'], null)
    expect(back.moved).toBe(1)
    expect(back.state.placement).toEqual({ y: 'a' })
    expect(moveDocs(placed.state, ['x'], 'ghost').error).toBeTruthy()
  })
})

describe('首页聚合', () => {
  const docs: KbDocRef[] = [
    { id: '1', title: '一', updatedAt: '2026-01-03' },
    { id: '2', title: '二', updatedAt: '2026-01-05' },
    { id: '3', title: '三', updatedAt: '2026-01-04', archived: true },
    { id: '4', title: '四', updatedAt: '2026-01-01' },
  ]
  it('排除归档与回收站，按更新时间倒序', () => {
    const s: KbState = { ...emptyKbState(), trash: [{ docId: '4', at: '2026-01-06' }] }
    expect(buildHomeDigest(docs, s, '2026-01-06').recent.map((d) => d.id)).toEqual(['2', '1'])
  })
  it('统计待办、到期、未解决评论与待审', () => {
    const s: KbState = {
      ...emptyKbState(),
      favorite: ['1', '3'],
      tasks: [
        { id: 't1', docId: '1', text: 'a', done: false, due: '2026-01-05' },
        { id: 't2', docId: '1', text: 'b', done: true, due: '2026-01-01' },
        { id: 't3', docId: '2', text: 'c', done: false, due: '' },
      ],
      comments: [
        { id: 'c1', docId: '1', text: '', resolved: false },
        { id: 'c2', docId: '1', text: '', resolved: true },
      ],
      status: { '2': 'review' },
    }
    const d = buildHomeDigest(docs, s, '2026-01-06')
    expect(d.favorites.map((x) => x.id)).toEqual(['1'])
    expect(d.openTasks).toHaveLength(2)
    expect(d.dueTasks.map((t) => t.id)).toEqual(['t1'])
    expect(d.openComments).toBe(1)
    expect(d.inReview.map((x) => x.id)).toEqual(['2'])
  })
})

describe('模板推荐', () => {
  const templates = [
    { id: 'a', name: '周报' },
    { id: 'b', name: '会议纪要' },
    { id: 'c', name: 'PRD' },
    { id: 'd', name: '复盘' },
  ]
  it('没有历史时取最前面的', () => {
    expect(recommendTemplates(templates, []).map((r) => r.id)).toEqual(['a', 'b', 'c'])
  })
  it('用得多的优先并说明原因', () => {
    const r = recommendTemplates(templates, ['d', 'd', 'c'])
    expect(r.map((x) => x.id)).toEqual(['d', 'c', 'a'])
    expect(r[0]!.reason).toBe('你用过 2 次')
  })
})

describe('Markdown 文件夹导入', () => {
  it('去掉 Notion 名字里的 32 位 id', () => {
    expect(cleanImportName('产品 规划 0123456789abcdef0123456789abcdef.md')).toBe('产品 规划')
    expect(cleanImportName('readme.markdown')).toBe('readme')
  })
  it('目录映射为文件夹，标题优先 front matter 再 H1 再文件名', () => {
    const plan = planMarkdownImport([
      { path: 'docs/规划/a.md', text: '---\ntitle: "路线图"\n---\n正文' },
      { path: 'docs/规划/b.md', text: '# 第二篇\n内容' },
      { path: 'docs/c.md', text: '没有标题' },
    ])
    expect(plan.nodes.map((n) => n.title)).toEqual(['路线图', '第二篇', 'c'])
    expect(plan.nodes[0]!.body).toBe('正文')
    expect(plan.folders).toEqual(['docs', 'docs/规划'])
    expect(plan.nodes[1]!.folders).toEqual(['docs', '规划'])
  })
  it('跳过非 Markdown 与超大文件，同目录同名加序号', () => {
    const plan = planMarkdownImport(
      [
        { path: 'x.png', text: '' },
        { path: 'big.md', text: 'a'.repeat(20) },
        { path: 'd/one.md', text: '# 同名' },
        { path: 'd/two.md', text: '# 同名' },
      ],
      10,
    )
    expect(plan.skipped.map((s) => s.reason)).toEqual(['不是 Markdown 文件', '文件过大'])
    expect(plan.nodes.map((n) => n.title)).toEqual(['同名', '同名 (2)'])
  })
  it('提示本地图片与双链', () => {
    const plan = planMarkdownImport([{ path: 'a.md', text: '![x](img/a.png) [[页面]] ![y](https://e.com/a.png)' }])
    expect(plan.nodes[0]!.warnings).toHaveLength(2)
  })
  it('进度累计成功与失败', () => {
    let p = importProgress(3)
    p = advanceImport(p, 'a.md')
    p = advanceImport(p, 'b.md', '超时')
    expect(p).toEqual({ total: 3, done: 1, failed: [{ path: 'b.md', reason: '超时' }] })
  })
})
