import { describe, expect, it } from 'vitest'
import { convertWordPaste, isOrderedMarker } from './rteWordPaste'

const li = (level: number, marker: string, text: string, list = 1) =>
  `<p class=MsoListParagraph style='mso-list:l${list} level${level} lfo1'><![if !supportLists]><span style='mso-list:Ignore'>${marker}<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;</span></span><![endif]>${text}</p>`

describe('Word 列表还原', () => {
  it('项目符号段落变成 ul，符号文字被去掉', () => {
    const out = convertWordPaste(li(1, '·', '甲') + li(1, '·', '乙'))
    expect(out).toBe('<ul><li>甲</li><li>乙</li></ul>')
  })

  it('数字标记变成 ol 并保留起始编号', () => {
    const out = convertWordPaste(li(1, '3.', '第三') + li(1, '4.', '第四'))
    expect(out.startsWith('<ol start="3">')).toBe(true)
    expect(out.match(/<li>/g)).toHaveLength(2)
  })

  it('多级嵌套正确闭合', () => {
    const out = convertWordPaste(li(1, '·', 'A') + li(2, 'o', 'A1') + li(2, 'o', 'A2') + li(1, '·', 'B'))
    expect(out).toBe('<ul><li>A<ul><li>A1</li><li>A2</li></ul></li><li>B</li></ul>')
  })

  it('列表前后的普通段落原样保留，且被分成独立的列表', () => {
    const out = convertWordPaste(`<p>前</p>${li(1, '·', 'x')}<p>中</p>${li(1, '·', 'y')}<p>后</p>`)
    expect(out.match(/<ul>/g)).toHaveLength(2)
    expect(out.startsWith('<p>前</p>')).toBe(true)
    expect(out.endsWith('<p>后</p>')).toBe(true)
    expect(out).toContain('<p>中</p>')
  })

  it('没有 Word 标记时原样返回', () => {
    const html = '<p>普通</p><ul><li>a</li></ul>'
    expect(convertWordPaste(html)).toBe(html)
  })
})

describe('Word 标题样式', () => {
  it('MsoTitle / MsoSubtitle 映射为 h1 / h2', () => {
    const out = convertWordPaste('<p class=MsoTitle>主题</p><p class=MsoSubtitle>副题</p><p class=MsoNormal>正文</p>')
    expect(out).toBe('<h1>主题</h1><h2>副题</h2><p class=MsoNormal>正文</p>')
  })
})

describe('标记判断', () => {
  it('编号型与符号型', () => {
    for (const t of ['1.', '(2)', 'a)', '一、', '10.']) expect(isOrderedMarker(t)).toBe(true)
    for (const t of ['·', 'o', '§', '']) expect(isOrderedMarker(t)).toBe(false)
  })
})

describe('接入粘贴清洗', () => {
  it('sanitizePastedHtml 会先还原 Word 列表再清掉 mso 样式', async () => {
    const { sanitizePastedHtml } = await import('./rtePasteClean')
    const html = li(1, '·', '甲') + li(2, 'o', '乙')
    const out = sanitizePastedHtml(html)
    expect(out).toContain('<ul><li>甲<ul><li>乙</li></ul></li></ul>')
    expect(out).not.toMatch(/mso-/i)
  })
})
