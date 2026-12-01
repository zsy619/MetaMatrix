import { describe, expect, it } from 'vitest'
import {
  addPdfNote,
  applyBlockPolicy,
  buildNavIndex,
  canCastVote,
  chartFromCells,
  circularCells,
  claimDocTab,
  convertHan,
  copyAs,
  docFromRow,
  fillDown,
  fillSlots,
  filterCommands,
  headerForPage,
  lockBrandColors,
  lockedTemplateChanged,
  mapPastedHtml,
  missingAlt,
  moveSection,
  normalizeShortcut,
  paragraphFlags,
  parseAgenda,
  parseChapters,
  quarantineUnknown,
  readerLayout,
  rememberVideoTime,
  renderMargins,
  renderProps,
  replaceAttachment,
  replaceImage,
  shortcutConflict,
  slidesFromMarkdown,
  sparkline,
  splitEndnotes,
  splitTranscript,
  stripJpegExif,
  tableToLines,
  toFullwidth,
  toHalfwidth,
  toggleCollapsed,
  transpose,
  validateForm,
  visibleQuestions,
} from './rteExpand'

describe('文字与字段', () => {
  it('简繁与全半角', () => {
    expect(convertHan('软件后面', 's2t')).toBe('軟件後麵')
    expect(convertHan('軟件後麵', 't2s')).toBe('软件后面')
    expect(toFullwidth('A a')).toBe('Ａ　ａ')
    expect(toHalfwidth('Ａ　ａ')).toBe('A a')
  })
  it('属性、边注、尾注、页眉和段落标记', () => {
    expect(renderProps('作者 {{prop:author}}', { author: '李雷' })).toBe('作者 李雷')
    expect(renderMargins('{{margin:旁注}}')).toContain('class="margin-note"')
    const notes = splitEndnotes('正文[^a]\n\n[^a]: 解释')
    expect(notes.notes).toEqual([{ id: 'a', text: '解释' }])
    expect(notes.body).toContain('data-note="a"')
    expect(headerForPage(1, '首页', '正文')).toBe('首页')
    expect(headerForPage(2, '首页', '正文')).toBe('正文')
    expect(paragraphFlags({ breakBefore: true, keepNext: true, widows: 3 })).toContain('widows:3')
  })
  it('复制与粘贴映射', () => {
    expect(copyAs('<p>甲</p><p>乙</p>', 'wechat')).toBe('甲\n乙')
    const html = mapPastedHtml('<details><summary>问</summary><p>答</p></details><div class="notion-callout">注意</div><p class="title">题</p>')
    expect(html).toContain('data-type="toggle"')
    expect(html).toContain('data-type="callout"')
    expect(html).toContain('<h1>题</h1>')
  })
})

describe('结构与导航', () => {
  const blocks = [
    { id: 'h1', level: 1, text: '甲' },
    { id: 'p1', level: 0, text: '段' },
    { id: 'h2', level: 1, text: '乙' },
  ]
  it('移动标题时带走下面的段落', () => {
    expect(moveSection(blocks, 'h1', 3).map((b) => b.id)).toEqual(['h2', 'h1', 'p1'])
  })
  it('命令、目录、快捷键和模板锁', () => {
    expect(filterCommands([{ id: 'a', title: '查找', keys: 'mod+f' }], 'f')).toEqual([{ id: 'a', title: '查找', keys: 'mod+f' }])
    expect(buildNavIndex({ headings: [{ id: 'h', text: '甲' }], comments: [], footnotes: [], pages: 1 })).toHaveLength(2)
    expect(normalizeShortcut('Shift+Mod+K')).toBe('mod+shift+k')
    expect(shortcutConflict({ a: 'Mod+K', b: 'mod+k' }, 'Ctrl+K', 'b')).toBeNull()
    expect(shortcutConflict({ a: 'Mod+K' }, 'mod+k', 'b')).toBe('a')
    expect(fillSlots('你好 {{slot:name}}', { name: '韩梅梅' })).toBe('你好 韩梅梅')
    expect(lockedTemplateChanged('说明 {{slot:a}}', '说明被改 {{slot:a}}')).toBe(true)
    expect(lockedTemplateChanged('说明 {{slot:a}}', '说明 {{slot:b}}')).toBe(false)
    expect(docFromRow('# {{slot:title}}', { title: '周报' })).toBe('# 周报')
  })
})

describe('表格、图和附件', () => {
  it('转置、填充、循环引用和迷你图', () => {
    expect(transpose([['a', 'b'], ['c', 'd']])).toEqual([['a', 'c'], ['b', 'd']])
    expect(fillDown(2, 2, 3)).toEqual([2, 4, 6])
    expect(tableToLines([['甲', '乙']])).toEqual(['甲 乙'])
    expect(circularCells({ A1: '=B1', B1: '=A1' }).sort()).toEqual(['A1', 'B1'])
    expect(circularCells({ A1: '=1' })).toEqual([])
    expect(sparkline([1, 3, 2])).toContain('<polyline')
    expect(chartFromCells(['类', '值'], [['甲', '2']]).series[0]).toEqual({ name: '值', data: [2] })
  })
  it('缺替代文本、替换范围、EXIF 和附件版本', () => {
    expect(missingAlt('<img src="a"><img alt="有" src="b">')).toBe(1)
    const uses = [{ id: '1', src: 'old' }, { id: '2', src: 'old' }]
    expect(replaceImage(uses, 'old', 'new', 'one', '2').map((u) => u.src)).toEqual(['old', 'new'])
    expect(replaceImage(uses, 'old', 'new', 'all').every((u) => u.src === 'new')).toBe(true)
    const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x08, 1, 2, 3, 4, 5, 6, 0xff, 0xd9])
    const stripped = stripJpegExif(jpeg)
    expect([...stripped]).toEqual([0xff, 0xd8, 0xff, 0xd9])
    expect(stripJpegExif(Uint8Array.from([1, 2]))).toEqual(Uint8Array.from([1, 2]))
    expect(replaceAttachment({ id: 'a', name: 'v2', history: ['v1'] }, 'v3').history).toEqual(['v1', 'v2'])
    expect(rememberVideoTime({}, 'u', 12).u).toBe(12)
    expect(parseChapters('00:01 开场\n坏行')).toEqual([{ at: 1, title: '开场' }])
    expect(addPdfNote([], { page: 2, quote: '原文', text: '注' })).toHaveLength(1)
    expect(addPdfNote([], { page: 0, quote: '', text: 'x' })).toHaveLength(0)
  })
})

describe('表单、演示、会议和约束', () => {
  it('条件题、投票、幻灯片、议程和转写', () => {
    const qs = [
      { id: 'a', required: true },
      { id: 'b', required: true, type: 'file' as const, when: { id: 'a', equals: '要' } },
    ]
    expect(visibleQuestions(qs, { a: '不要' }).map((q) => q.id)).toEqual(['a'])
    expect(validateForm(qs, { a: '要' }, {})).toEqual(['b'])
    expect(canCastVote({ now: '2026-02-02', deadline: '2026-02-01', voted: false }).reason).toBe('已过截止时间')
    expect(canCastVote({ now: '2026-01-01', voted: true, allowChange: false }).ok).toBe(false)
    expect(slidesFromMarkdown('# 封面\n你好\n## 第二').map((s) => s.title)).toEqual(['封面', '第二'])
    const agenda = parseAgenda('- 讨论 @张三\n- [ ] 写方案 @李雷 截止:2026-02-01')
    expect(agenda[1]).toMatchObject({ owner: '李雷', due: '2026-02-01', task: true })
    expect(splitTranscript('张三：你好\n李雷:好的').map((u) => u.speaker)).toEqual(['张三', '李雷'])
  })
  it('禁用块、隔离坏块、品牌色、阅读版式和标签页', () => {
    expect(applyBlockPolicy('<div data-type="callout">x</div><p>留</p>', ['callout'])).toBe('<p>留</p>')
    expect(quarantineUnknown('<div data-type="mystery">')).toContain('data-original="mystery"')
    expect(quarantineUnknown('<div data-type="callout">')).toContain('data-type="callout"')
    expect(lockBrandColors('<span style="color:#ff0000">', ['#3390ec'])).toContain('color:inherit')
    expect(readerLayout({ width: 10, paper: '#111', paginate: true }).maxWidth).toBe('480px')
    expect(claimDocTab({ d: 'tab-a' }, 'd', 'tab-b').conflict).toBe(true)
    expect(toggleCollapsed(['a'], 'a')).toEqual([])
  })
})
