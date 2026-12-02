/**
 * 导入溯源与缺损分析。
 *
 * 两个能力：
 * 1. 导入时记下「来源文件名 / 解析器版本 / 导入时间」，让文档能追溯是从哪来的；
 * 2. 解析后统计「没带过来的东西」，在导入预览里明确列出来，不静默丢。
 *
 * 后端目前没有落库字段，先存在本地元数据里（localStorage）。
 * 需要后端补的字段见 IMPORT_PROVENANCE_BACKEND_FIELDS。
 */

/**
 * 解析器版本。
 *
 * 与服务端 internal/service/knowledge_v5_import.go 的解析规则同步：
 * 解析规则一改，这里必须一起改，否则溯源信息会说谎。
 */
export const IMPORT_PARSER_VERSION = 'knowledge-import/2026.12.02'

/**
 * 后端需要补的字段（当前只在本地元数据里保存）。
 *
 * 建议加在 kb_documents 上：
 * - import_source      text        来源文件名
 * - import_source_size bigint      来源文件字节数
 * - import_parser      text        解析器版本
 * - imported_at        timestamptz 导入时间
 * - import_meta        jsonb       其余元数据（来源类型、mime 等）
 */
export const IMPORT_PROVENANCE_BACKEND_FIELDS = [
  'kb_documents.import_source',
  'kb_documents.import_source_size',
  'kb_documents.import_parser',
  'kb_documents.imported_at',
  'kb_documents.import_meta',
] as const

/** 本地元数据存储 key（非鉴权数据，只放导入溯源）。 */
export const IMPORT_PROVENANCE_STORAGE_KEY = 'metamatrix:import-provenance'

/** 导入来源类型。 */
export type ImportSourceKind = 'local-file' | 'feishu-doc' | 'feishu-space'

export interface ImportProvenance {
  /** 导入后的文档节点 id */
  nodeId?: string
  /** 来源文件名 */
  sourceFileName: string
  /** 来源文件字节数 */
  sourceFileSize: number
  /** 来源文件 MIME */
  sourceMimeType: string
  /** 导入来源类型 */
  source: ImportSourceKind
  /** 解析器版本 */
  parserVersion: string
  /** 导入时间（ISO 字符串） */
  importedAt: string
}

/** 构造一条导入溯源记录。 */
export function buildImportProvenance(input: {
  nodeId?: string
  fileName: string
  fileSize?: number
  mimeType?: string
  source?: ImportSourceKind
  importedAt?: Date
}): ImportProvenance {
  return {
    nodeId: input.nodeId,
    sourceFileName: input.fileName || '未命名文件',
    sourceFileSize: Math.max(0, Math.round(input.fileSize ?? 0)),
    sourceMimeType: input.mimeType || '',
    source: input.source ?? 'local-file',
    parserVersion: IMPORT_PARSER_VERSION,
    importedAt: (input.importedAt ?? new Date()).toISOString(),
  }
}

function readStore(): Record<string, ImportProvenance> {
  if (typeof localStorage === 'undefined') return {}
  try {
    const raw = localStorage.getItem(IMPORT_PROVENANCE_STORAGE_KEY)
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    return parsed as Record<string, ImportProvenance>
  } catch {
    return {}
  }
}

function writeStore(store: Record<string, ImportProvenance>) {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(IMPORT_PROVENANCE_STORAGE_KEY, JSON.stringify(store))
  } catch {
    // 配额满或隐私模式禁用存储时，溯源信息丢失不应阻断导入。
  }
}

/** 保存导入溯源；没有 nodeId 时按文件名 + 时间建一个键。 */
export function saveImportProvenance(provenance: ImportProvenance): void {
  const key = provenance.nodeId || `${provenance.sourceFileName}@${provenance.importedAt}`
  const store = readStore()
  store[key] = provenance
  writeStore(store)
}

/** 读取某个文档节点的导入溯源。 */
export function readImportProvenance(nodeId: string): ImportProvenance | null {
  if (!nodeId) return null
  const found = readStore()[nodeId]
  return found ?? null
}

/** 全部导入溯源记录。 */
export function listImportProvenance(): ImportProvenance[] {
  return Object.values(readStore())
}

/** 溯源一行摘要，例如「report.docx · knowledge-import/2026.12.02 · 2026-12-02 10:00」。 */
export function formatImportProvenance(provenance: ImportProvenance | null): string {
  if (!provenance) return ''
  const time = formatImportTime(provenance.importedAt)
  return [provenance.sourceFileName, provenance.parserVersion, time].filter(Boolean).join(' · ')
}

/** 导入时间格式化到分钟。 */
export function formatImportTime(iso: string): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`
}

/** 一段正文里各类结构的数量。 */
export interface ImportFeatureCounts {
  tables: number
  images: number
  headings: number
  footnotes: number
  lists: number
  links: number
  styled: number
}

export const EMPTY_IMPORT_FEATURE_COUNTS: ImportFeatureCounts = {
  tables: 0,
  images: 0,
  headings: 0,
  footnotes: 0,
  lists: 0,
  links: 0,
  styled: 0,
}

/** 一项确认丢失的结构。 */
export interface ImportLossItem {
  kind: 'table' | 'image' | 'heading' | 'footnote' | 'list' | 'link' | 'style'
  label: string
  /** 源文件里有几个 */
  expected: number
  /** 解析结果里有几个 */
  actual: number
  /** 少了几个 */
  missing: number
}

export interface ImportLossReport {
  filename: string
  /** 文件后缀（小写，不含点） */
  kind: string
  /** 是否做了「源文件 vs 解析结果」对照 */
  comparable: boolean
  /** 预览被服务端截断时，计数只能当下限 */
  truncated: boolean
  parserVersion: string
  /** 解析结果里保留下来的结构数量 */
  kept: ImportFeatureCounts
  /** 确认丢失的结构 */
  losses: ImportLossItem[]
  /** 无法核对、但可能有损的提示 */
  notes: string[]
  /** 一行摘要 */
  summary: string
}

const FEATURE_LABELS: Record<keyof ImportFeatureCounts, string> = {
  tables: '表格',
  images: '图片',
  headings: '标题',
  footnotes: '脚注',
  lists: '列表',
  links: '链接',
  styled: '行内样式',
}

/** 缺损项的类型用单数，统计口径用复数，这里做一次映射。 */
const FEATURE_KINDS: Record<keyof ImportFeatureCounts, ImportLossItem['kind']> = {
  tables: 'table',
  images: 'image',
  headings: 'heading',
  footnotes: 'footnote',
  lists: 'list',
  links: 'link',
  styled: 'style',
}

/** 统计一段 HTML 里的结构数量。 */
export function countImportFeatures(html: string): ImportFeatureCounts {
  const counts: ImportFeatureCounts = { ...EMPTY_IMPORT_FEATURE_COUNTS }
  const text = String(html || '')
  if (!text) return counts
  if (typeof DOMParser === 'undefined') {
    // 无 DOM 环境（Node 侧测试）退化为正则粗算。
    counts.tables = (text.match(/<table[\s>]/gi) || []).length
    counts.images = (text.match(/<img[\s>]/gi) || []).length
    counts.headings = (text.match(/<h[1-6][\s>]/gi) || []).length
    counts.footnotes = (text.match(/data-fn-id=/gi) || []).length
    counts.lists = (text.match(/<(ul|ol)[\s>]/gi) || []).length
    counts.links = (text.match(/<a[\s>][^>]*href=/gi) || []).length
    counts.styled = (text.match(/<(strong|em|u|mark|s|span)[\s>]/gi) || []).length
    return counts
  }
  const doc = new DOMParser().parseFromString(text, 'text/html')
  counts.tables = doc.querySelectorAll('table').length
  counts.images = doc.querySelectorAll('img').length
  counts.headings = doc.querySelectorAll('h1, h2, h3, h4, h5, h6').length
  counts.footnotes = doc.querySelectorAll('[data-fn-id], sup').length
  counts.lists = doc.querySelectorAll('ul, ol').length
  counts.links = doc.querySelectorAll('a[href]').length
  counts.styled = doc.querySelectorAll('strong, em, u, mark, s, del, [style]').length
  return counts
}

/** Markdown 源文件的结构粗算。 */
export function countMarkdownFeatures(markdown: string): ImportFeatureCounts {
  const text = String(markdown || '')
  const counts: ImportFeatureCounts = { ...EMPTY_IMPORT_FEATURE_COUNTS }
  if (!text) return counts
  counts.tables = (text.match(/^\s*\|.*\|\s*$/gm) || []).filter((line) =>
    /\|\s*:?-{2,}/.test(line),
  ).length
  counts.images = (text.match(/!\[[^\]]*\]\([^)]*\)/g) || []).length
  counts.headings = (text.match(/^#{1,6}\s+\S/gm) || []).length
  counts.footnotes = (text.match(/\[\^[^\]]+\]/g) || []).length
  counts.lists = (text.match(/^\s*([-*+]|\d+\.)\s+\S/gm) || []).length
  counts.links = (text.match(/(?<!!)\[[^\]]*\]\([^)]*\)/g) || []).length
  counts.styled = (text.match(/(\*\*|__|\*|_|`)/g) || []).length
  return counts
}

/** 二进制格式（docx / xlsx / pptx / pdf）无法在浏览器端核对，只能给提示。 */
const BINARY_KINDS = new Set(['docx', 'xlsx', 'pptx', 'pdf', 'doc', 'xls', 'ppt'])

/** 各格式「可能有损、但无法核对」的提示。 */
const KIND_NOTES: Record<string, string[]> = {
  docx: ['Word 的分栏、文本框、修订记录不会保留', '页眉页脚与脚注编号按正文顺序重排'],
  xlsx: ['只导入第一个工作表', '单元格公式、图表与条件格式不会保留'],
  pptx: ['每页幻灯片按顺序转成正文段落', '母版、动画与备注不会保留'],
  pdf: ['扫描件没有文字层，只能存成附件', '原文档的分页会按正文顺序合并'],
  csv: ['只保留数据本身，公式与单元格格式不会保留'],
  tsv: ['只保留数据本身，公式与单元格格式不会保留'],
  html: ['脚本、内联事件与页面级样式不会执行', '只保留 body 里的正文'],
  md: ['Markdown 不支持的富文本样式会被拍平'],
  markdown: ['Markdown 不支持的富文本样式会被拍平'],
  txt: ['纯文本没有结构信息，标题与列表层级按空行推断'],
}

function extensionOf(filename: string): string {
  const idx = String(filename || '').lastIndexOf('.')
  return idx >= 0 ? String(filename || '').slice(idx + 1).toLowerCase() : ''
}

/**
 * 分析导入缺损。
 *
 * 文本类来源（html / md / txt）能拿源文件与解析结果对照，给出确认丢了什么；
 * 二进制来源（docx / xlsx / pptx / pdf）浏览器端解析不了，只给提示，不谎报数量。
 */
export function analyzeImportLoss(input: {
  filename: string
  /** 源文件文本内容（文本类来源才需要） */
  sourceText?: string
  /** 服务端返回的解析结果 HTML（可能被截断） */
  previewHtml?: string
}): ImportLossReport {
  const filename = input.filename || ''
  const kind = extensionOf(filename)
  const previewHtml = input.previewHtml || ''
  const kept = countImportFeatures(previewHtml)
  const truncated = /…$|\.\.\.$/.test(previewHtml.trim())
  const sourceText = input.sourceText
  const textKind = kind === 'html' || kind === 'htm' || kind === 'xhtml'
  const mdKind = kind === 'md' || kind === 'markdown'
  const txtKind = kind === 'txt' || kind === 'text'
  const comparable = Boolean(sourceText) && (textKind || mdKind || txtKind)

  const losses: ImportLossItem[] = []
  if (comparable && sourceText) {
    const expected = mdKind ? countMarkdownFeatures(sourceText) : countImportFeatures(sourceText)
    ;(Object.keys(expected) as Array<keyof ImportFeatureCounts>).forEach((key) => {
      const missing = Math.max(0, expected[key] - kept[key])
      if (missing <= 0) return
      losses.push({
        kind: FEATURE_KINDS[key],
        label: FEATURE_LABELS[key],
        expected: expected[key],
        actual: kept[key],
        missing,
      })
    })
  }

  const notes = [...(KIND_NOTES[kind] || [])]
  if (truncated) notes.push('服务端返回的预览被截断，实际保留数量可能更多')
  if (!comparable && !BINARY_KINDS.has(kind)) {
    notes.push('该格式无法在浏览器端核对缺损，以下仅为提示')
  }

  const summary = losses.length
    ? losses.map((item) => `${item.label}少了 ${item.missing} 个`).join('，')
    : comparable
      ? '未发现明显缺损'
      : '该格式无法逐项核对缺损，请检查预览内容'

  return {
    filename,
    kind,
    comparable,
    truncated,
    parserVersion: IMPORT_PARSER_VERSION,
    kept,
    losses,
    notes,
    summary,
  }
}

/** 一行缺损摘要，用于导入预览里直接显示。 */
export function formatImportLossSummary(report: ImportLossReport | null): string {
  if (!report) return ''
  if (report.losses.length) {
    return `缺损：${report.losses
      .map((item) => `${item.label} ${item.expected}→${item.actual}`)
      .join('，')}`
  }
  return report.comparable ? '未发现明显缺损' : '无法逐项核对缺损'
}
