/** 分享页 Stage 2：把实时取到的表格行画进已剥行的 database-block（条 56）。 */

export type HydrateSheet = {
  columns: string[]
  rows: string[][]
}

const MAX_ROWS = 200
const MAX_COLS = 40

function asString(v: unknown): string {
  if (v == null) return ''
  if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return String(v)
  try {
    return JSON.stringify(v)
  } catch {
    return ''
  }
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  )
}

/** 从 getNodeData / data-sheet JSON 抽出列名与行。 */
export function parseHydrateSheet(data: unknown, dataSheetAttr?: string | null): HydrateSheet {
  const columns: string[] = []
  const rows: string[][] = []

  const pushCols = (list: unknown) => {
    if (!Array.isArray(list)) return
    for (const c of list.slice(0, MAX_COLS)) {
      if (typeof c === 'string') columns.push(c)
      else if (c && typeof c === 'object' && 'name' in (c as object)) columns.push(asString((c as { name?: unknown }).name))
      else columns.push(asString(c))
    }
  }

  const pushRows = (list: unknown) => {
    if (!Array.isArray(list)) return
    for (const r of list.slice(0, MAX_ROWS)) {
      if (Array.isArray(r)) {
        rows.push(r.slice(0, MAX_COLS).map(asString))
      } else if (r && typeof r === 'object') {
        const obj = r as Record<string, unknown>
        const cells =
          obj.cells && typeof obj.cells === 'object'
            ? (obj.cells as Record<string, unknown>)
            : obj
        if (columns.length) {
          // Base live 行用 fieldId 做 key；列名顺序对应 fields。
          const fieldIds = (sheet.fields as unknown[]) || []
          rows.push(
            columns.map((c, idx) => {
              const f = fieldIds[idx]
              const fid =
                f && typeof f === 'object' && f && 'id' in (f as object)
                  ? asString((f as { id?: unknown }).id)
                  : ''
              if (fid && fid in cells) return asString(cells[fid])
              if (c in cells) return asString(cells[c])
              return ''
            }),
          )
        } else {
          rows.push(Object.values(cells).slice(0, MAX_COLS).map(asString))
        }
      }
    }
  }

  const root = data && typeof data === 'object' ? (data as Record<string, unknown>) : {}
  const sheet = (root.sheet && typeof root.sheet === 'object' ? root.sheet : root) as Record<string, unknown>
  pushCols(sheet.columns || sheet.fields)
  pushRows(sheet.rows)

  if (dataSheetAttr) {
    try {
      const raw = dataSheetAttr
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&')
      const parsed = JSON.parse(raw) as { sheet?: { columns?: unknown; fields?: unknown; rows?: unknown } }
      const s = parsed.sheet || (parsed as { columns?: unknown; fields?: unknown })
      if (!columns.length) pushCols(s?.columns || s?.fields)
    } catch {
      /* ignore bad attr */
    }
  }

  if (!columns.length) {
    const width = rows.reduce((m, r) => Math.max(m, r.length), 0)
    for (let i = 0; i < width; i += 1) columns.push(`列 ${i + 1}`)
  }
  return { columns, rows }
}

/** 生成只读表格 HTML（分享页插入 DOM）。 */
export function renderHydrateTableHtml(sheet: HydrateSheet): string {
  const head = sheet.columns.map((c) => `<th>${escapeHtml(c)}</th>`).join('')
  const body = sheet.rows
    .map((r) => {
      const cells = sheet.columns.map((_, i) => `<td>${escapeHtml(r[i] ?? '')}</td>`).join('')
      return `<tr>${cells}</tr>`
    })
    .join('')
  const more =
    sheet.rows.length >= MAX_ROWS
      ? `<p class="rte-database-block__hint">仅展示前 ${MAX_ROWS} 行</p>`
      : ''
  return `<div class="rte-database-block__live-table-wrap"><table class="rte-database-block__live-table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>${more}</div>`
}

/** 把行写进剥行后的 database-block 节点。 */
export function applyHydratedSheetToBlock(el: HTMLElement, data: unknown): HydrateSheet {
  const sheet = parseHydrateSheet(data, el.getAttribute('data-sheet'))
  el.removeAttribute('data-rows-hidden')
  el.dataset.liveHydrated = '1'
  const meta = el.querySelector('.rte-database-block__meta')
  const label = `${sheet.rows.length} 行（已按权限实时加载）`
  if (meta) meta.textContent = label
  else {
    const tip = document.createElement('span')
    tip.className = 'rte-database-block__meta'
    tip.textContent = label
    el.appendChild(tip)
  }
  el.querySelector('.rte-database-block__live-table-wrap')?.remove()
  const wrap = document.createElement('div')
  wrap.innerHTML = renderHydrateTableHtml(sheet)
  const node = wrap.firstElementChild
  if (node) el.appendChild(node)
  // 条 56：禁止把未过滤/已加载的行写回 data-sheet。
  // 分享在「禁止复制」时服务端会剥掉该属性里的行；写回后查看源码又能抠出行。
  return sheet
}
