/** 富文本扩充：字段、页眉、转换、粘贴映射、大纲、表格、表单、演示、会议和块约束。 */

const S2T: Record<string, string> = {
  万: '萬', 与: '與', 专: '專', 东: '東', 丝: '絲', 丢: '丟', 两: '兩', 严: '嚴',
  个: '個', 丰: '豐', 临: '臨', 为: '為', 丽: '麗', 举: '舉', 义: '義', 乌: '烏',
  乐: '樂', 乔: '喬', 习: '習', 乡: '鄉', 书: '書', 买: '買', 乱: '亂', 争: '爭',
  于: '於', 云: '雲', 亚: '亞', 产: '產', 亩: '畝', 亲: '親', 亿: '億', 仅: '僅',
  从: '從', 仓: '倉', 仪: '儀', 们: '們', 价: '價', 众: '眾', 优: '優', 会: '會',
  传: '傳', 体: '體', 余: '餘', 佣: '傭', 侠: '俠', 侣: '侶', 侥: '僥', 侧: '側',
  侨: '僑', 佩: '珮', 来: '來', 侥幸: '', 后: '後', 发: '發', 变: '變', 号: '號',
  台: '臺', 叶: '葉', 号称: '', 听: '聽', 启: '啟', 员: '員', 响: '響', 哑: '啞',
  唤: '喚', 国: '國', 图: '圖', 圆: '圓', 圣: '聖', 场: '場', 块: '塊', 坚: '堅',
  坛: '壇', 坏: '壞', 声: '聲', 处: '處', 备: '備', 复: '復', 够: '夠', 头: '頭',
  夸: '誇', 夹: '夾', 夺: '奪', 奋: '奮', 妇: '婦', 妈: '媽', 学: '學', 宁: '寧',
  宝: '寶', 实: '實', 审: '審', 对: '對', 寻: '尋', 导: '導', 寿: '壽', 将: '將',
  尔: '爾', 尘: '塵', 尧: '堯', 层: '層', 届: '屆', 属: '屬', 岁: '歲', 岛: '島',
  岭: '嶺', 峡: '峽', 币: '幣', 帅: '帥', 师: '師', 帐: '帳', 带: '帶', 帮: '幫',
  干: '幹', 并: '並', 广: '廣', 庄: '莊', 庆: '慶', 库: '庫', 应: '應', 庙: '廟',
  开: '開', 异: '異', 弃: '棄', 张: '張', 弥: '彌', 弯: '彎', 录: '錄', 彻: '徹',
  心: '心', 忆: '憶', 志: '誌', 忧: '憂', 怀: '懷', 态: '態', 怜: '憐', 总: '總',
  恋: '戀', 恒: '恆', 恳: '懇', 恶: '惡', 恼: '惱', 悦: '悅', 悬: '懸', 惊: '驚',
  惠: '惠', 愿: '願', 戏: '戲', 成: '成', 战: '戰', 戏称: '', 户: '戶', 扑: '撲',
  执: '執', 扩: '擴', 扫: '掃', 扬: '揚', 扰: '擾', 抚: '撫', 报: '報', 担: '擔',
  拟: '擬', 拢: '攏', 拣: '揀', 拥: '擁', 拦: '攔', 拧: '擰', 拨: '撥', 择: '擇',
  挂: '掛', 持: '持', 指: '指', 按: '按', 挤: '擠', 挥: '揮', 捞: '撈', 损: '損',
  捡: '撿', 换: '換', 据: '據', 捷: '捷', 授: '授', 掉: '掉', 排: '排', 控: '控',
  推: '推', 提: '提', 插: '插', 握: '握', 揽: '攬', 搀: '攙', 搁: '擱', 搂: '摟',
  搅: '攪', 携: '攜', 摄: '攝', 摆: '擺', 摇: '搖', 摊: '攤', 摔: '摔', 摘: '摘',
  撑: '撐', 撤: '撤', 播: '播', 撬: '撬', 抚慰: '', 数: '數', 断: '斷', 无: '無',
  旧: '舊', 时: '時', 旷: '曠', 暂: '暫', 术: '術', 机: '機', 杀: '殺', 杂: '雜',
  权: '權', 条: '條', 来源: '', 杨: '楊', 杰: '傑', 极: '極', 构: '構', 析: '析',
  林: '林', 软: '軟', 览: '覽', 规: '規', 视: '視', 览图: '', 认: '認', 让: '讓',
  议: '議', 记: '記', 讲: '講', 许: '許', 论: '論', 设: '設', 访: '訪', 证: '證',
  评: '評', 识: '識', 诉: '訴', 词: '詞', 译: '譯', 试: '試', 诗: '詩', 话: '話',
  诞: '誕', 询: '詢', 该: '該', 详: '詳', 语: '語', 误: '誤', 说: '說', 请: '請',
  诸: '諸', 读: '讀', 课: '課', 谁: '誰', 调: '調', 谈: '談', 谋: '謀', 谎: '謊',
  谢: '謝', 谱: '譜', 贝: '貝', 负: '負', 贡: '貢', 财: '財', 责: '責', 贤: '賢',
  败: '敗', 货: '貨', 质: '質', 贩: '販', 贪: '貪', 购: '購', 费: '費', 贺: '賀',
  贼: '賊', 贾: '賈', 资: '資', 赋: '賦', 赌: '賭', 赎: '贖', 赏: '賞', 赐: '賜',
  赔: '賠', 赖: '賴', 赛: '賽', 赞: '讚', 赠: '贈', 赢: '贏', 赵: '趙', 赶: '趕',
  趋: '趨', 跃: '躍', 践: '踐', 跷: '蹺', 踊: '踴', 踪: '蹤', 车: '車', 轨: '軌',
  转: '轉', 轮: '輪', 软体: '', 轻: '輕', 载: '載', 较: '較', 辅: '輔', 辆: '輛',
  辈: '輩', 辞: '辭', 边: '邊', 达: '達', 迁: '遷', 过: '過', 运: '運', 还: '還',
  这: '這', 进: '進', 远: '遠', 违: '違', 连: '連', 迟: '遲', 适: '適', 选: '選',
  逊: '遜', 递: '遞', 途: '途', 通: '通', 逻: '邏', 邮: '郵', 里: '裡', 钟: '鍾',
  钢: '鋼', 钱: '錢', 铁: '鐵', 铃: '鈴', 铜: '銅', 银: '銀', 链: '鏈', 销: '銷',
  锁: '鎖', 锅: '鍋', 错: '錯', 锦: '錦', 键: '鍵', 镜: '鏡', 长: '長', 门: '門',
  闪: '閃', 闭: '閉', 问: '問', 闲: '閒', 间: '間', 闷: '悶', 闹: '鬧', 闻: '聞',
  阁: '閣', 阅: '閱', 队: '隊', 阳: '陽', 阴: '陰', 阵: '陣', 阶: '階', 际: '際',
  陆: '陸', 陈: '陳', 限: '限', 险: '險', 随: '隨', 隐: '隱', 难: '難', 雾: '霧',
  静: '靜', 面: '麵', 页: '頁', 顶: '頂', 顷: '頃', 项: '項', 顺: '順', 须: '須',
  顾: '顧', 顿: '頓', 领: '領', 颈: '頸', 频: '頻', 题: '題', 额: '額', 风: '風',
  飞: '飛', 饭: '飯', 饮: '飲', 饰: '飾', 饱: '飽', 饲: '飼', 饵: '餌', 饶: '饒',
  饺: '餃', 饼: '餅', 饿: '餓', 馆: '館', 首: '首', 香: '香', 马: '馬', 驱: '驅',
  驶: '駛', 驻: '駐', 驼: '駝', 驾: '駕', 骂: '罵', 骄: '驕', 骆: '駱', 骇: '駭',
  验: '驗', 骏: '駿', 骑: '騎', 骗: '騙', 骚: '騷', 骤: '驟', 骨: '骨', 高: '高',
  鬼: '鬼', 鱼: '魚', 鲁: '魯', 鲜: '鮮', 鸟: '鳥', 鸡: '雞', 鸣: '鳴', 鸦: '鴉',
  鸭: '鴨', 鸽: '鴿', 鹅: '鵝', 麦: '麥', 黄: '黃', 齐: '齊', 齿: '齒', 龄: '齡',
  龙: '龍', 龟: '龜',
}

const T2S: Record<string, string> = {}
for (const [s, t] of Object.entries(S2T)) {
  if (t && !(t in T2S)) T2S[t] = s
}

export function convertHan(text: string, mode: 's2t' | 't2s'): string {
  const map = mode === 's2t' ? S2T : T2S
  return [...text].map((ch) => map[ch] || ch).join('')
}

export function toFullwidth(text: string): string {
  return [...text].map((ch) => {
    const c = ch.codePointAt(0) || 0
    if (c === 0x20) return '\u3000'
    if (c >= 0x21 && c <= 0x7e) return String.fromCodePoint(c + 0xfee0)
    return ch
  }).join('')
}

export function toHalfwidth(text: string): string {
  return [...text].map((ch) => {
    const c = ch.codePointAt(0) || 0
    if (c === 0x3000) return ' '
    if (c >= 0xff01 && c <= 0xff5e) return String.fromCodePoint(c - 0xfee0)
    return ch
  }).join('')
}

const PROP = /\{\{prop:([\w.-]+)\}\}/g
const MARGIN = /\{\{margin:([^}]+)\}\}/g
const SLOT = /\{\{slot:([\w.-]+)\}\}/g

export function renderProps(text: string, props: Record<string, string>): string {
  return text.replace(PROP, (_a, key: string) => props[key] ?? '')
}

export function renderMargins(text: string): string {
  return text.replace(MARGIN, (_a, body: string) => `<aside class="margin-note">${body}</aside>`)
}

export type Endnote = { id: string; text: string }

export function splitEndnotes(text: string): { body: string; notes: Endnote[] } {
  const notes: Endnote[] = []
  const body = text
    .replace(/^\[\^([\w-]+)\]:\s*(.+)$/gm, (_a, id: string, def: string) => {
      notes.push({ id, text: def.trim() })
      return ''
    })
    .replace(/\[\^([\w-]+)\]/g, (_a, id: string) => `<sup class="endnote" data-note="${id}">${notes.findIndex((n) => n.id === id) + 1 || '?'}</sup>`)
  return { body: body.replace(/\n{3,}/g, '\n\n').trim(), notes }
}

export function headerForPage(page: number, first: string, rest: string): string {
  return page <= 1 ? first : rest
}

export function paragraphFlags(flags: { breakBefore?: boolean; keepNext?: boolean; widows?: number }): string {
  const parts: string[] = []
  if (flags.breakBefore) parts.push('page-break-before:always')
  if (flags.keepNext) parts.push('page-break-after:avoid')
  if (flags.widows && flags.widows > 0) parts.push(`widows:${flags.widows}`, `orphans:${flags.widows}`)
  return parts.join(';')
}

export function htmlToPlain(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export function copyAs(html: string, kind: 'plain' | 'markdown' | 'wechat'): string {
  const plain = htmlToPlain(html)
  if (kind === 'plain' || kind === 'wechat') return plain.replace(/\n{2,}/g, '\n')
  return plain
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n\n')
}

export function mapPastedHtml(html: string): string {
  let out = html
  out = out.replace(/<details\b[^>]*>\s*<summary\b[^>]*>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/gi, (_a, sum: string, body: string) => {
    return `<div data-type="toggle"><p>${sum}</p>${body}</div>`
  })
  out = out.replace(/<div\b[^>]*class="[^"]*(?:callout|ace-highlight|notion-callout)[^"]*"[^>]*>([\s\S]*?)<\/div>/gi, (_a, body: string) => {
    return `<div data-type="callout" data-variant="info">${body}</div>`
  })
  out = out.replace(/<p\b[^>]*class="[^"]*\btitle\b[^"]*"[^>]*>([\s\S]*?)<\/p>/gi, '<h1>$1</h1>')
  out = out.replace(/<p\b[^>]*class="[^"]*\bsubtitle\b[^"]*"[^>]*>([\s\S]*?)<\/p>/gi, '<h2>$1</h2>')
  return out
}

export type OutlineBlock = { id: string; level: number; text: string }

export function moveSection(blocks: OutlineBlock[], id: string, toIndex: number): OutlineBlock[] {
  const start = blocks.findIndex((b) => b.id === id)
  if (start < 0 || blocks[start]!.level < 1) return blocks
  const level = blocks[start]!.level
  let end = start + 1
  while (end < blocks.length && (blocks[end]!.level === 0 || blocks[end]!.level > level)) end += 1
  const chunk = blocks.slice(start, end)
  const rest = blocks.slice(0, start).concat(blocks.slice(end))
  const at = Math.max(0, Math.min(toIndex > start ? toIndex - chunk.length : toIndex, rest.length))
  return rest.slice(0, at).concat(chunk, rest.slice(at))
}

export type CommandItem = { id: string; title: string; keys?: string }

export function filterCommands(items: CommandItem[], query: string): CommandItem[] {
  const q = query.trim().toLowerCase()
  if (!q) return items
  return items.filter((item) => `${item.title} ${item.keys || ''}`.toLowerCase().includes(q))
}

export type NavEntry = { kind: 'heading' | 'comment' | 'footnote' | 'page'; id: string; label: string }

export function buildNavIndex(input: {
  headings: { id: string; text: string }[]
  comments: { id: string; quote: string }[]
  footnotes: { id: string; text: string }[]
  pages: number
}): NavEntry[] {
  const out: NavEntry[] = []
  for (let i = 1; i <= input.pages; i += 1) out.push({ kind: 'page', id: `p${i}`, label: `第 ${i} 页` })
  input.headings.forEach((h) => out.push({ kind: 'heading', id: h.id, label: h.text }))
  input.comments.forEach((c) => out.push({ kind: 'comment', id: c.id, label: c.quote }))
  input.footnotes.forEach((f) => out.push({ kind: 'footnote', id: f.id, label: f.text }))
  return out
}

export function normalizeShortcut(raw: string): string {
  const parts = raw.split('+').map((p) => p.trim().toLowerCase()).filter(Boolean)
  const order = ['mod', 'ctrl', 'alt', 'shift']
  const mods = order.filter((m) => parts.includes(m))
  const key = parts.filter((p) => !order.includes(p)).join('+')
  return [...mods, key].filter(Boolean).join('+')
}

export function shortcutConflict(bindings: Record<string, string>, chord: string, owner: string): string | null {
  const norm = normalizeShortcut(chord)
  for (const [id, value] of Object.entries(bindings)) {
    if (id !== owner && normalizeShortcut(value) === norm) return id
  }
  return null
}

export function fillSlots(template: string, values: Record<string, string>): string {
  return template.replace(SLOT, (_a, key: string) => values[key] ?? '')
}

export function lockedTemplateChanged(before: string, after: string): boolean {
  const strip = (s: string) => s.replace(SLOT, '\u0000')
  return strip(before) !== strip(after)
}

export function docFromRow(template: string, row: Record<string, string>): string {
  return fillSlots(template, row)
}

export function transpose(grid: string[][]): string[][] {
  const h = grid.length
  const w = Math.max(0, ...grid.map((r) => r.length))
  const out: string[][] = []
  for (let c = 0; c < w; c += 1) {
    const row: string[] = []
    for (let r = 0; r < h; r += 1) row.push(grid[r]?.[c] ?? '')
    out.push(row)
  }
  return out
}

export function fillDown(start: number, step: number, count: number): number[] {
  return Array.from({ length: Math.max(0, count) }, (_v, i) => start + step * i)
}

export function tableToLines(grid: string[][]): string[] {
  return grid.map((row) => row.filter((c) => c.trim()).join(' ')).filter(Boolean)
}

export function linesToTable(lines: string[]): string[][] {
  return lines.map((line) => line.split(/[,，\t]/).map((c) => c.trim()))
}

const CELL = /\$?[A-Z]+\$?\d+/g

export function circularCells(formulas: Record<string, string>): string[] {
  const deps: Record<string, string[]> = {}
  for (const [cell, formula] of Object.entries(formulas)) {
    deps[cell.toUpperCase()] = [...formula.toUpperCase().matchAll(CELL)].map((m) => m[0].replace(/\$/g, ''))
  }
  const seen = new Set<string>()
  const stack = new Set<string>()
  const bad = new Set<string>()
  const walk = (cell: string) => {
    if (stack.has(cell)) {
      bad.add(cell)
      return
    }
    if (seen.has(cell)) return
    seen.add(cell)
    stack.add(cell)
    for (const next of deps[cell] || []) {
      if (deps[next]) walk(next)
      if (bad.has(next)) bad.add(cell)
    }
    stack.delete(cell)
  }
  Object.keys(deps).forEach(walk)
  return [...bad].sort()
}

export function sparkline(values: number[], width = 80, height = 24): string {
  if (!values.length) return ''
  const min = Math.min(...values)
  const max = Math.max(...values)
  const span = max - min || 1
  const pts = values.map((v, i) => {
    const x = values.length === 1 ? 0 : (i / (values.length - 1)) * width
    const y = height - ((v - min) / span) * height
    return `${x.toFixed(1)},${y.toFixed(1)}`
  })
  return `<svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"><polyline fill="none" stroke="currentColor" points="${pts.join(' ')}"/></svg>`
}

export function chartFromCells(header: string[], rows: string[][]): { categories: string[]; series: { name: string; data: number[] }[] } {
  const categories = rows.map((r) => r[0] || '')
  const series = header.slice(1).map((name, col) => ({
    name,
    data: rows.map((r) => Number(r[col + 1]) || 0),
  }))
  return { categories, series }
}

export function missingAlt(html: string): number {
  return [...html.matchAll(/<img\b([^>]*)>/gi)].filter((m) => !/\balt\s*=\s*["'][^"']+["']/i.test(m[1] || '')).length
}

export type ImageUse = { id: string; src: string }

export function replaceImage(uses: ImageUse[], from: string, to: string, scope: 'one' | 'all', onlyId?: string): ImageUse[] {
  let done = false
  return uses.map((use) => {
    if (use.src !== from) return use
    if (scope === 'one') {
      if (onlyId ? use.id !== onlyId : done) return use
      done = true
    }
    return { ...use, src: to }
  })
}

export type FormQuestion = {
  id: string
  required?: boolean
  type?: 'text' | 'file'
  when?: { id: string; equals: string }
}

export function visibleQuestions(questions: FormQuestion[], answers: Record<string, string>): FormQuestion[] {
  return questions.filter((q) => !q.when || answers[q.when.id] === q.when.equals)
}

export function validateForm(questions: FormQuestion[], answers: Record<string, string>, files: Record<string, boolean>): string[] {
  const errors: string[] = []
  for (const q of visibleQuestions(questions, answers)) {
    if (!q.required) continue
    if (q.type === 'file') {
      if (!files[q.id]) errors.push(q.id)
    } else if (!String(answers[q.id] || '').trim()) errors.push(q.id)
  }
  return errors
}

export function canCastVote(input: {
  now: string
  deadline?: string
  closed?: boolean
  voted?: boolean
  allowChange?: boolean
}): { ok: boolean; reason: string } {
  if (input.closed) return { ok: false, reason: '已关闭' }
  if (input.deadline && input.now > input.deadline) return { ok: false, reason: '已过截止时间' }
  if (input.voted && !input.allowChange) return { ok: false, reason: '不能改投' }
  return { ok: true, reason: '' }
}

export type Slide = { title: string; body: string }

export function slidesFromMarkdown(text: string): Slide[] {
  const parts = text.split(/\n(?=#{1,2}\s+)/)
  return parts
    .map((part) => {
      const lines = part.trim().split('\n')
      const title = lines[0]?.replace(/^#{1,2}\s+/, '') || '无标题'
      return { title, body: lines.slice(1).join('\n').trim() }
    })
    .filter((s) => s.title || s.body)
}

export type AgendaItem = { text: string; owner: string; due: string; task: boolean }

export function parseAgenda(text: string): AgendaItem[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('-'))
    .map((line) => {
      const task = /^\-\s+\[[ xX]\]/.test(line)
      const owner = /@([\u4e00-\u9fa5\w]+)/.exec(line)?.[1] || ''
      const due = /截止[:：]\s*(\d{4}-\d{2}-\d{2})/.exec(line)?.[1] || ''
      const textOnly = line.replace(/^\-\s+(\[[ xX]\]\s+)?/, '').replace(/@[\u4e00-\u9fa5\w]+/g, '').replace(/截止[:：]\s*\d{4}-\d{2}-\d{2}/, '').trim()
      return { text: textOnly, owner, due, task }
    })
}

export type Utterance = { speaker: string; text: string }

export function splitTranscript(text: string): Utterance[] {
  const out: Utterance[] = []
  for (const line of text.split('\n')) {
    const m = /^([^:：]{1,12})[:：]\s*(.*)$/.exec(line.trim())
    if (!m) continue
    out.push({ speaker: m[1]!, text: m[2] || '' })
  }
  return out
}

const KNOWN_BLOCKS = new Set([
  'callout', 'columns', 'column', 'toggle', 'echarts-block', 'image-group', 'tabs', 'timeline',
  'toc', 'footnote', 'sync-block', 'page-break', 'status', 'form', 'quarantine',
])

export function applyBlockPolicy(html: string, disabled: string[]): string {
  let out = html
  for (const type of disabled) {
    const re = new RegExp(`<div\\b[^>]*data-type="${type}"[^>]*>[\\s\\S]*?<\\/div>`, 'gi')
    out = out.replace(re, '')
  }
  return out
}

export function quarantineUnknown(html: string): string {
  return html.replace(/<div\b([^>]*)data-type="([^"]+)"([^>]*)>/gi, (all, _a, type: string) => {
    if (KNOWN_BLOCKS.has(type)) return all
    return all.replace(`data-type="${type}"`, `data-type="quarantine" data-original="${type}"`)
  })
}

export function lockBrandColors(html: string, allowed: string[]): string {
  const ok = new Set(allowed.map((c) => c.toLowerCase()))
  return html.replace(/color:\s*(#[0-9a-fA-F]{3,8})/g, (all, color: string) => (ok.has(color.toLowerCase()) ? all : 'color:inherit'))
}

export function readerLayout(input: { width: number; paper: string; paginate: boolean }): Record<string, string> {
  const width = Math.min(960, Math.max(480, input.width || 720))
  return {
    maxWidth: `${width}px`,
    background: input.paper || '#fff',
    columnFill: input.paginate ? 'auto' : 'balance',
  }
}

export function claimDocTab(open: Record<string, string>, docId: string, tabId: string): { open: Record<string, string>; conflict: boolean } {
  const prev = open[docId]
  return { open: { ...open, [docId]: tabId }, conflict: !!prev && prev !== tabId }
}

export function toggleCollapsed(ids: string[], id: string): string[] {
  return ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]
}

/** 去掉 JPEG 的 APP1（EXIF）段，其它字节不动。不是 JPEG 时原样返回。 */
export function stripJpegExif(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return bytes
  const out: number[] = [0xff, 0xd8]
  let i = 2
  while (i + 4 < bytes.length && bytes[i] === 0xff) {
    const marker = bytes[i + 1]!
    if (marker === 0xda || marker === 0xd9) {
      out.push(...bytes.slice(i))
      return Uint8Array.from(out)
    }
    const size = (bytes[i + 2]! << 8) + bytes[i + 3]!
    if (size < 2 || i + 2 + size > bytes.length) break
    if (marker !== 0xe1) out.push(...bytes.slice(i, i + 2 + size))
    i += 2 + size
  }
  out.push(...bytes.slice(i))
  return Uint8Array.from(out)
}

export type AttachmentRev = { id: string; name: string; history: string[] }

export function replaceAttachment(file: AttachmentRev, nextName: string): AttachmentRev {
  return { ...file, name: nextName, history: [...file.history, file.name] }
}

export function rememberVideoTime(map: Record<string, number>, user: string, seconds: number): Record<string, number> {
  return { ...map, [user]: Math.max(0, seconds) }
}

export function parseChapters(text: string): { at: number; title: string }[] {
  return text
    .split('\n')
    .map((line) => /^(\d{1,2}):(\d{2})\s+(.+)$/.exec(line.trim()))
    .filter((m): m is RegExpExecArray => !!m)
    .map((m) => ({ at: Number(m[1]) * 60 + Number(m[2]), title: m[3]! }))
}

export type PdfNote = { page: number; quote: string; text: string }

export function addPdfNote(notes: PdfNote[], note: PdfNote): PdfNote[] {
  if (note.page < 1 || !note.quote.trim()) return notes
  return [...notes, note]
}
