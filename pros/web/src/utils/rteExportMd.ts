/**
 * 轻量 HTML → Markdown（覆盖标题/列表/引用/代码/链接/粗斜体/高亮/脚注/表格粗略/分割线）
 */
import { imageLinkHref } from './rteImageLayout'
import { isPendingMediaUrl, PENDING_MEDIA_NOTE } from './rteExportPrep'
import { sanitizeInlineStyle } from './rteInlineHtml'
/** 导出的 HTML 里，外链补上 rel，已有 rel 的不改。 */
export function withExternalLinkRel(html: string): string {
  return String(html || '').replace(/<a\b([^>]*?)>/gi, (full, attrs: string) => {
    if (!/\bhref\s*=\s*["']https?:/i.test(attrs)) return full
    if (/\brel\s*=/i.test(attrs)) return full
    return `<a${attrs} rel="noopener noreferrer">`
  })
}

export function htmlToMarkdown(html: string): string {
  const tmp = typeof document !== 'undefined' ? document.createElement('div') : null
  if (!tmp) return stripTags(html)
  tmp.innerHTML = html || ''
  const notes = new Map<string, string>()
  const body = nodeToMd(tmp, notes).replace(/\n{3,}/g, '\n\n').trim()
  const defs = [...notes.entries()].map(([label, text]) => {
    const lines = String(text || '').split('\n')
    const head = `[^${label}]: ${lines[0] ?? ''}`
    const tail = lines.slice(1).map((line) => (line ? `    ${line}` : ''))
    return [head, ...tail].join('\n')
  }).join('\n\n')
  return (defs ? `${body}\n\n${defs}` : body) + '\n'
}

function stripTags(s: string): string {
  return String(s || '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

function footnoteLabel(el: HTMLElement, notes: Map<string, string>): string {
  const id = el.getAttribute('data-fn-id') || ''
  const text = (el.getAttribute('data-fn-text') || el.getAttribute('title') || '').trim()
  const n = el.getAttribute('data-fn-n') || ''
  let label = ''
  if (id.startsWith('fn-')) {
    const rest = id.slice(3)
    if (rest && !/[\s\]]/.test(rest)) label = rest
  }
  if (!label) label = n || '1'
  const existing = notes.get(label)
  if (existing !== undefined && existing !== text) {
    let suffix = 2
    while (notes.has(`${label}-${suffix}`)) suffix += 1
    label = `${label}-${suffix}`
  }
  if (!notes.has(label)) notes.set(label, text)
  return label
}

function nodeToMd(root: HTMLElement, notes: Map<string, string>): string {
  const parts: string[] = []
  const walkBlocks = (el: Element) => {
    for (const child of Array.from(el.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) {
        const t = (child.textContent || '').replace(/\s+/g, ' ')
        if (t.trim()) parts.push(t)
        continue
      }
      if (child.nodeType !== Node.ELEMENT_NODE) continue
      const e = child as HTMLElement
      const tag = e.tagName.toLowerCase()
      if (e.getAttribute('data-type') === 'callout') {
        parts.push(calloutToMd(e, notes))
      } else if (e.getAttribute('data-type') === 'columns') {
        parts.push(columnsToMd(e, notes))
      } else if (e.getAttribute('data-type') === 'toggle-block' || e.getAttribute('data-type') === 'toggle') {
        parts.push(toggleToMd(e, notes))
      } else if (e.getAttribute('data-type') === 'progress-bar') {
        parts.push(progressToMd(e))
      } else if (e.getAttribute('data-page-break') === 'true' || e.classList.contains('rte-page-break')) {
        parts.push('<!-- page-break -->\n\n')
      } else if (e.getAttribute('data-type') === 'echarts-block') {
        parts.push(chartToMd(e))
      } else if (e.getAttribute('data-type') === 'mermaid-block') {
        // 流程图：导出成 mermaid 围栏，导回来还能渲染成图
        const code = (e.getAttribute('data-code') || e.querySelector('pre')?.textContent || '').trim()
        if (code) parts.push(`\`\`\`mermaid\n${code}\n\`\`\`\n\n`)
      } else if (tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'h4' || tag === 'h5' || tag === 'h6') {
        const n = Number(tag[1])
        parts.push(`${'#'.repeat(n)} ${inlineMd(e, notes)}\n\n`)
      } else if (tag === 'p') {
        parts.push(`${inlineMd(e, notes)}\n\n`)
      } else if (tag === 'blockquote') {
        const inner = inlineMd(e, notes).split('\n').map((l) => `> ${l}`).join('\n')
        parts.push(`${inner}\n\n`)
      } else if (tag === 'ul' && e.getAttribute('data-type') === 'taskList') {
        const lines: string[] = []
        listItemsToMd(e, notes, '', lines, false)
        parts.push(`${lines.join('\n')}\n\n`)
      } else if (e.getAttribute('data-type') === 'image-group') {
        const layout = e.getAttribute('data-layout') || 'row'
        const images = [...e.querySelectorAll('img')].map((img) => imageMarkdown(img).trimEnd())
        parts.push(`<!-- image-group:${layout} -->\n${images.join('\n')}\n\n`)
      } else if (tag === 'ul') {
        const lines: string[] = []
        listItemsToMd(e, notes, '', lines, false)
        parts.push(`${lines.join('\n')}\n\n`)
      } else if (tag === 'ol') {
        const lines: string[] = []
        listItemsToMd(e, notes, '', lines, true)
        parts.push(`${lines.join('\n')}\n\n`)
      } else if (e.getAttribute('data-type') === 'math-display' || e.classList.contains('rte-math-display')) {
        const tex = e.getAttribute('data-tex') || ''
        parts.push(tex ? `$$\n${tex}\n$$\n\n` : '')
      } else if (tag === 'pre') {
        const code = e.textContent || ''
        const langClass = `${e.querySelector('code')?.className || ''} ${e.getAttribute('class') || ''}`
        const lang = /language-([\w-]+)/.exec(langClass)?.[1] || ''
        const filename = (e.getAttribute('data-filename') || e.querySelector('code')?.getAttribute('data-filename') || '').trim()
        const numbered = e.getAttribute('data-line-numbers') === 'true' || e.querySelector('code')?.getAttribute('data-line-numbers') === 'true'
        const info = [lang, filename, numbered ? 'ln' : ''].filter(Boolean).join(' ')
        parts.push(`\`\`\`${info}\n${code.replace(/\n$/, '')}\n\`\`\`\n\n`)
      } else if (tag === 'hr') {
        parts.push('---\n\n')
      } else if (tag === 'table') {
        parts.push(tableToMd(e, notes) + '\n\n')
      } else if (tag === 'img') {
        parts.push(imageMarkdown(e))
      } else if (tag === 'br') {
        parts.push('  \n')
      } else {
        walkBlocks(e)
      }
    }
  }
  walkBlocks(root)
  return parts.join('')
}

function imageMarkdown(img: HTMLElement): string {
  const src = img.getAttribute('src') || ''
  if (isPendingMediaUrl(src)) return `${PENDING_MEDIA_NOTE}\n\n`
  const caption = (img.getAttribute('data-caption') || '').trim()
  const rawAlt = (img.getAttribute('alt') || '').trim()
  const title = (img.getAttribute('title') || '').trim()
  const alt = (rawAlt || (title && title !== caption ? title : '') || 'image')
    .replace(/\\/g, '\\\\')
    .replace(/[\[\]]/g, '\\$&')
    .replace(/\r?\n/g, ' ')
  // data URL 里可能有空格 / 括号（SVG 快照），用 <...> 包起来才不会截断链接
  const safeSrc = /[\s()]/.test(src) ? `<${src}>` : src
  const href = imageLinkHref(img.getAttribute('data-href') || '')
  const body = `![${alt}](${safeSrc})`
  const linked = href ? `[${body}](${/[\s()]/.test(href) ? `<${href}>` : href})` : body
  const captionLine = caption && caption !== rawAlt ? `\n${caption}` : ''
  return `${linked}${captionLine}\n\n`
}

/**
 * 列表条目转 Markdown 行。
 *
 * 之前任务列表只取一层 `<li>` 的行内文本，嵌套的子任务会被拍平成纯文本，
 * 再解析回来就丢了勾选框。这里逐层递归，嵌套列表按 4 空格缩进输出，
 * 与 CommonMark 的缩进规则兼容，也保证 md → html → md → html 往返不丢结构。
 */
function listItemsToMd(
  listEl: Element,
  notes: Map<string, string>,
  indent: string,
  out: string[],
  ordered: boolean,
) {
  let n = Number(listEl.getAttribute('start') || 1) || 1
  for (const child of Array.from(listEl.children)) {
    if (child.tagName.toLowerCase() !== 'li') continue
    const li = child as HTMLElement
    const isTask = li.getAttribute('data-type') === 'taskItem'
    const checked = li.getAttribute('data-checked') === 'true'
    const marker = isTask ? `- [${checked ? 'x' : ' '}]` : ordered ? `${n}.` : '-'
    if (ordered) n += 1
    const text = inlineMd(li, notes, true)
    out.push(text ? `${indent}${marker} ${text}` : `${indent}${marker}`)
    // 任务条目的正文包在 <div> 里，普通条目的正文就是 <li> 本身。
    const container =
      (isTask ? Array.from(li.children).find((c) => c.tagName.toLowerCase() === 'div') : li) ?? li
    const nestedLists = Array.from(container.querySelectorAll('ul, ol')).filter(
      (n) => n.closest('li') === li,
    )
    for (const nested of nestedLists) {
      const tag = nested.tagName.toLowerCase()
      if (tag !== 'ul' && tag !== 'ol') continue
      listItemsToMd(nested, notes, `${indent}    `, out, tag === 'ol')
    }
  }
}

function inlineMd(el: HTMLElement, notes: Map<string, string>, skipLists = false): string {
  let out = ''
  for (const child of Array.from(el.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      out += (child.textContent || '').replace(/\s+/g, ' ')
      continue
    }
    if (child.nodeType !== Node.ELEMENT_NODE) continue
    const e = child as HTMLElement
    const tag = e.tagName.toLowerCase()
    // 条目正文里不夹带嵌套列表：嵌套列表单独按缩进输出成子条目。
    if (skipLists && (tag === 'ul' || tag === 'ol')) continue
    if (tag === 'strong' || tag === 'b') out += `**${inlineMd(e, notes)}**`
    else if (tag === 'em' || tag === 'i') out += `*${inlineMd(e, notes)}*`
    else if (tag === 'code') out += `\`${e.textContent || ''}\``
    else if (e.getAttribute('data-type') === 'math-inline' || e.classList.contains('rte-math-inline')) {
      const tex = e.getAttribute('data-tex') || ''
      out += tex ? `$${tex}$` : ''
    }
    else if (tag === 'a') {
      const href = e.getAttribute('href') || ''
      if (/^\s*(javascript|data|vbscript):/i.test(href)) out += inlineMd(e, notes)
      else out += `[${inlineMd(e, notes)}](${href})`
    } else if (tag === 'img') {
      out += imageMarkdown(e).trim()
    } else if (tag === 'del' || tag === 's' || tag === 'strike') {
      out += `~~${inlineMd(e, notes)}~~`
    } else if (tag === 'br') out += '  \n'
    else if (tag === 'mark') out += `==${inlineMd(e, notes)}==`
    else if (e.getAttribute('data-type') === 'status-chip') {
      const tone = e.getAttribute('data-tone') || 'blue'
      const label = (e.getAttribute('data-label') || e.textContent || '状态').trim()
      out += `[[status:${tone}:${label}]]`
    }
    else if (e.getAttribute('data-type') === 'footnote' || e.hasAttribute('data-fn-id')) {
      out += `[^${footnoteLabel(e, notes)}]`
    }
    // 字符样式（字号 / 字体 / 颜色 / 下划线 / 上下标）：
    // 标准 Markdown 表达不了，原样以白名单行内 HTML 带出去，
    // Markdown 预览才能和编辑器正文保持 1:1（详见 utils/rteInlineHtml.ts）。
    // 放在 status-chip / footnote 之后：这两种带 data-type 的标记有自己的语义。
    else if (tag === 'span') {
      const style = sanitizeInlineStyle(e.getAttribute('style') || '')
      out += style
        ? `<span style="${style.replace(/"/g, '&quot;')}">${inlineMd(e, notes)}</span>`
        : inlineMd(e, notes)
    }
    else if (tag === 'u') out += `<u>${inlineMd(e, notes)}</u>`
    else if (tag === 'sub') out += `<sub>${inlineMd(e, notes)}</sub>`
    else if (tag === 'sup') out += `<sup>${inlineMd(e, notes)}</sup>`
    else out += inlineMd(e, notes, skipLists)
  }
  return out.trim()
}

function tableToMd(table: HTMLElement, notes: Map<string, string>): string {
  const rows = Array.from(table.querySelectorAll('tr')).filter((tr) => !tr.closest('.rte-print-head'))
  if (!rows.length) return ''
  let hidden = 0
  const visible = rows.filter((tr) => {
    if (tr.getAttribute('data-rte-filter-hide') === '1') {
      hidden += 1
      return false
    }
    return true
  })
  if (!visible.length) return hidden ? `（筛选未显示 ${hidden} 行）` : ''
  const hasSpan = visible.some((tr) =>
    Array.from(tr.children).some((cell) => {
      const el = cell as HTMLTableCellElement
      return el.colSpan > 1 || el.rowSpan > 1
    }),
  )
  const note = hidden ? `\n\n（筛选未显示 ${hidden} 行）` : ''
  if (hasSpan) return htmlTableMd(visible) + note
  const cellsOf = (tr: Element) =>
    Array.from(tr.querySelectorAll(':scope > th, :scope > td')).map((c) => inlineMd(c as HTMLElement, notes).replace(/\|/g, '\\|'))
  const lines: string[] = []
  visible.forEach((tr, i) => {
    const cells = cellsOf(tr)
    lines.push(`| ${cells.join(' | ')} |`)
    if (i === 0) lines.push(`| ${cells.map(() => '---').join(' | ')} |`)
  })
  return lines.join('\n') + note
}

function htmlEscape(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** 有合并单元格时用 HTML 表格，普通 Markdown 管道表放不下跨列跨行。 */
function htmlTableMd(rows: Element[]): string {
  const lines = ['<table>']
  for (const tr of rows) {
    const cells = Array.from(tr.children)
      .filter((cell) => cell.tagName === 'TD' || cell.tagName === 'TH')
      .map((cell) => {
        const el = cell as HTMLTableCellElement
        const attrs = [
          el.colSpan > 1 ? ` colspan="${el.colSpan}"` : '',
          el.rowSpan > 1 ? ` rowspan="${el.rowSpan}"` : '',
        ].join('')
        const tag = el.tagName.toLowerCase()
        return `<${tag}${attrs}>${htmlEscape(el.textContent || '')}</${tag}>`
      })
    lines.push(`<tr>${cells.join('')}</tr>`)
  }
  lines.push('</table>')
  return lines.join('\n')
}

const CALLOUT_ALERT: Record<string, string> = {
  info: 'NOTE',
  success: 'TIP',
  warn: 'WARNING',
  error: 'CAUTION',
}

/** 告示框导出成 GitHub 提示块：`> [!NOTE]`，正文逐行加引用前缀。 */
function calloutToMd(el: HTMLElement, notes: Map<string, string>): string {
  const alert = CALLOUT_ALERT[el.getAttribute('data-variant') || 'info'] || 'NOTE'
  const inner = nodeToMd(el, notes).replace(/\n{3,}/g, '\n\n').trim()
  const lines = inner ? inner.split('\n').map((line) => (line ? `> ${line}` : '>')) : []
  return [`> [!${alert}]`, ...lines].join('\n') + '\n\n'
}

function toggleToMd(el: HTMLElement, notes: Map<string, string>): string {
  const summary = (el.getAttribute('data-summary') || el.querySelector('.rte-toggle-summary')?.textContent || '折叠标题').trim()
  const body = el.querySelector('.rte-toggle-body')
  let source: HTMLElement
  if (body instanceof HTMLElement) source = body
  else {
    source = el.cloneNode(true) as HTMLElement
    source.querySelectorAll('.rte-toggle-summary').forEach((node) => node.remove())
    source.removeAttribute('data-type')
  }
  const inner = nodeToMd(source, notes).replace(/\n{3,}/g, '\n\n').trim()
  return `:::toggle ${summary}\n\n${inner}\n\n:::\n\n`
}

function progressToMd(el: HTMLElement): string {
  const percent = el.getAttribute('data-percent') || '0'
  const label = (el.getAttribute('data-label') || '').trim()
  return label ? `[[progress:${percent}:${label}]]\n\n` : `[[progress:${percent}]]\n\n`
}

/** 分栏导出成按列顺序排列的正文，用注释标出栏边界，方便再导入时识别。 */
function columnsToMd(el: HTMLElement, notes: Map<string, string>): string {
  const cols = Array.from(el.children).filter((c) => c.getAttribute('data-type') === 'column')
  if (!cols.length) return nodeToMd(el, notes)
  const bodies = cols.map((col) => nodeToMd(col as HTMLElement, notes).replace(/\n{3,}/g, '\n\n').trim())
  return `<!-- columns:${cols.length} -->\n\n${bodies.join('\n\n<!-- column -->\n\n')}\n\n<!-- /columns -->\n\n`
}

type ChartSeries = { name?: unknown; data?: unknown }

/** 图表导出：标题 + 数据表（纯文本读者也能看到数据）+ 可还原的 echarts 配置代码块。 */
function chartToMd(el: HTMLElement): string {
  const raw = el.getAttribute('data-option') || ''
  const chartType = el.getAttribute('data-chart-type') || ''
  let option: Record<string, unknown> | null = null
  try {
    const parsed: unknown = JSON.parse(raw)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) option = parsed as Record<string, unknown>
  } catch {
    option = null
  }
  const title =
    (el.getAttribute('data-chart-title') || '').trim() ||
    String((option?.title as { text?: unknown } | undefined)?.text ?? '').trim()
  const out: string[] = []
  if (title) out.push(`**${title}**`)
  const cell = (v: unknown) => String(v ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')
  const axis = option?.xAxis as { data?: unknown } | undefined
  const cats = Array.isArray(axis?.data) ? (axis!.data as unknown[]) : null
  const series = (Array.isArray(option?.series) ? option!.series : []) as ChartSeries[]
  const valueOf = (item: unknown) =>
    Array.isArray(item) ? item[item.length - 1] : item && typeof item === 'object' ? (item as { value?: unknown }).value : item
  if (cats && series.length && series.every((one) => Array.isArray(one.data))) {
    const head = ['类别', ...series.map((one, i) => cell(one.name || `系列${i + 1}`))]
    const rows = cats.map((cat, row) => [cell(cat), ...series.map((one) => cell(valueOf((one.data as unknown[])[row])))])
    out.push([head, ['---', ...head.slice(1).map(() => '---')], ...rows].map((r) => `| ${r.join(' | ')} |`).join('\n'))
  }
  if (option) out.push(`<!-- chart:${chartType || 'bar'} -->\n\`\`\`echarts\n${JSON.stringify(option, null, 2)}\n\`\`\``)
  return out.length ? `${out.join('\n\n')}\n\n` : ''
}
