/**
 * 单文件 HTML 导出。
 *
 * 目标：产出**一个** .html 文件，样式和图片全部内联，
 * 直接丢进邮件 / IM 就能看，不依赖任何外部资源。
 *
 * 与已有的「导出 HTML」区别：
 * - 已有导出只带一份极简内联样式，图片仍是远程地址；
 * - 这里把远程图片转成 data URI，并附带一份完整的可读排版样式表。
 */
import type { Editor } from '@tiptap/core'
import { buildExportHtmlWithCharts } from './rteExportChartSnapshots'
import { withExternalLinkRel } from './rteExportMd'
import {
  applyExportCleanOptions,
  DEFAULT_EXPORT_CLEAN_OPTIONS,
  prepareExportHtml,
  type ExportCleanOptions,
} from './rteExportPrep'

/** 单文件导出的统计结果，用于导出后的提示文案。 */
export interface SingleFileHtmlStats {
  /** 正文里出现的图片总数 */
  images: number
  /** 成功转成 data URI 的图片数 */
  inlined: number
  /** 抓取失败、只能保留原地址的图片数 */
  failed: number
  /** 原本就是 data URI 的图片数 */
  embedded: number
  /** 产出的文件体积（字节） */
  bytes: number
}

export interface SingleFileHtmlOptions {
  /** 文档标题，同时作为 <title> 与正文一级标题 */
  title?: string
  /** 是否把远程图片转成 data URI，默认 true */
  inlineImages?: boolean
  /** 并发抓取图片数，默认 6 */
  concurrency?: number
  /** 单张图片抓取超时（毫秒），默认 15000 */
  timeoutMs?: number
  /** 剔除批注 / 版本 / 在场信息 */
  clean?: ExportCleanOptions
  /** 编辑器根元素：给了就把图表块换成白底快照图 */
  root?: HTMLElement | null
  /** 追加到内联样式表末尾的自定义 CSS */
  css?: string
  /** 取消信号 */
  signal?: AbortSignal
  /** 阶段进度回调 */
  onProgress?: (progress: {
    phase: string
    completed: number
    total: number
    percent: number
  }) => void
}

/** 单文件 HTML 自带的排版样式：不依赖项目里的任何样式表。 */
export const SINGLE_FILE_BASE_CSS = `
:root { color-scheme: light; }
* { box-sizing: border-box; }
body {
  margin: 0;
  padding: 40px 24px 80px;
  background: #ffffff;
  color: #1d2129;
  font-family: system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif;
  font-size: 16px;
  line-height: 1.75;
  -webkit-font-smoothing: antialiased;
}
.mm-doc { max-width: 780px; margin: 0 auto; }
.mm-doc h1 { font-size: 30px; line-height: 1.35; font-weight: 700; margin: 0 0 24px; }
.mm-doc h2 { font-size: 24px; line-height: 1.4; font-weight: 650; margin: 36px 0 14px; }
.mm-doc h3 { font-size: 20px; line-height: 1.45; font-weight: 600; margin: 30px 0 12px; }
.mm-doc h4, .mm-doc h5, .mm-doc h6 { font-size: 17px; font-weight: 600; margin: 24px 0 10px; }
.mm-doc p { margin: 0 0 14px; }
.mm-doc a { color: #165dff; text-decoration: none; }
.mm-doc a:hover { text-decoration: underline; }
.mm-doc ul, .mm-doc ol { margin: 0 0 14px; padding-left: 26px; }
.mm-doc li { margin: 4px 0; }
.mm-doc blockquote {
  margin: 0 0 16px;
  padding: 10px 16px;
  border-left: 3px solid #d0d3d6;
  background: #f7f8fa;
  color: #4e5969;
}
.mm-doc pre {
  margin: 0 0 16px;
  padding: 14px 16px;
  border-radius: 10px;
  background: #f7f8fa;
  overflow-x: auto;
  font-size: 13px;
  line-height: 1.6;
}
.mm-doc pre code { background: transparent; padding: 0; font-size: inherit; }
.mm-doc code {
  padding: 2px 5px;
  border-radius: 5px;
  background: #f2f3f5;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 0.9em;
}
.mm-doc table { width: 100%; border-collapse: collapse; margin: 0 0 18px; font-size: 14px; }
.mm-doc th, .mm-doc td { border: 1px solid #e5e6eb; padding: 8px 10px; text-align: left; vertical-align: top; }
.mm-doc th { background: #f7f8fa; font-weight: 600; }
.mm-doc img, .mm-doc video { max-width: 100%; height: auto; border-radius: 8px; }
.mm-doc figure { margin: 0 0 18px; }
.mm-doc figcaption { margin-top: 6px; font-size: 13px; color: #86909c; text-align: center; }
.mm-doc hr { margin: 28px 0; border: none; border-top: 1px solid #e5e6eb; }
.mm-doc mark { background: #ffe8a3; padding: 0 2px; }
.mm-doc s { color: #86909c; }
.mm-doc .rte-export-chart { margin: 0 0 18px; }
.mm-doc [data-type="callout"] {
  margin: 0 0 18px;
  padding: 12px 16px;
  border-radius: 10px;
  border: 1px solid #e5e6eb;
  background: #f7f8fa;
}
.mm-doc [data-type="callout"][data-variant="warn"] { border-color: #ff9a2e; background: #fff7e8; }
.mm-doc [data-type="callout"][data-variant="error"] { border-color: #f53f3f; background: #ffece8; }
.mm-doc [data-type="callout"][data-variant="success"] { border-color: #00b42a; background: #e8ffea; }
.mm-doc [data-type="columns"] { display: flex; gap: 18px; margin: 0 0 18px; }
.mm-doc [data-type="columns"] > [data-type="column"] { flex: 1; min-width: 0; }
.mm-doc [data-type="status-chip"] {
  display: inline-block;
  padding: 1px 8px;
  border-radius: 8px;
  font-size: 13px;
  border: 1px solid #165dff;
  color: #165dff;
}
.mm-doc [data-type="progress-bar"] { margin: 0 0 16px; }
.mm-doc [data-type="toggle-block"] { margin: 0 0 12px; }
.mm-doc .rte-toggle-summary { font-weight: 600; }
.mm-doc sup a { text-decoration: none; }
`

function isDataUri(src: string): boolean {
  return /^data:/i.test(src)
}

function isBlobUri(src: string): boolean {
  return /^blob:/i.test(src)
}

/** 相对地址按当前站点解析；解析不了就原样返回。 */
function resolveUrl(src: string): string {
  try {
    return new URL(src, typeof document !== 'undefined' ? document.baseURI : undefined).href
  } catch {
    return src
  }
}

/** 抓远程图片；失败返回 null，由调用方保留原地址。 */
export async function fetchImageBlob(
  url: string,
  options: { timeoutMs: number; signal?: AbortSignal },
): Promise<Blob | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), Math.max(1, options.timeoutMs))
  const onAbort = () => controller.abort()
  options.signal?.addEventListener('abort', onAbort, { once: true })
  try {
    const response = await fetch(url, { signal: controller.signal })
    if (!response.ok) return null
    return await response.blob()
  } catch {
    return null
  } finally {
    clearTimeout(timer)
    options.signal?.removeEventListener('abort', onAbort)
  }
}

/** 抓远程图片并转成 data URI；失败返回 null，由调用方保留原地址。 */
async function fetchImageAsDataUri(
  url: string,
  options: { timeoutMs: number; signal?: AbortSignal },
): Promise<string | null> {
  const blob = await fetchImageBlob(url, options)
  if (!blob) return null
  try {
    return await blobToDataUri(blob)
  } catch {
    return null
  }
}

function blobToDataUri(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(reader.error || new Error('读取图片失败'))
    reader.readAsDataURL(blob)
  })
}

/** 简单的并发闸门：一次只放行 concurrency 个请求。 */
async function runWithConcurrency<T>(
  tasks: Array<() => Promise<T>>,
  concurrency: number,
): Promise<T[]> {
  const results: T[] = new Array(tasks.length)
  let cursor = 0
  const workers = Array.from({ length: Math.max(1, Math.min(concurrency, tasks.length)) }, async () => {
    for (;;) {
      const index = cursor
      cursor += 1
      if (index >= tasks.length) return
      results[index] = await tasks[index]!()
    }
  })
  await Promise.all(workers)
  return results
}

/**
 * 把正文 HTML 打包成一个自包含的 HTML 字符串。
 *
 * 步骤：整理正文 → 剔除批注 / 版本 / 在场信息 → 远程图片转 data URI → 套内联样式表。
 */
export async function buildSingleFileHtml(
  html: string,
  options: SingleFileHtmlOptions = {},
): Promise<{ html: string; stats: SingleFileHtmlStats }> {
  const title = (options.title || '').trim() || '未命名文档'
  // 默认就是干净版：批注、版本标记、在场人一律不带。
  const clean: ExportCleanOptions = options.clean ?? DEFAULT_EXPORT_CLEAN_OPTIONS
  const prepared = prepareExportHtml(html || '', clean)
  const root = document.createElement('div')
  root.innerHTML = prepared
  applyExportCleanOptions(root, clean)

  const images = [...root.querySelectorAll('img')]
  const stats: SingleFileHtmlStats = {
    images: images.length,
    inlined: 0,
    failed: 0,
    embedded: 0,
    bytes: 0,
  }

  const pending = images.filter((img) => {
    const src = (img.getAttribute('src') || '').trim()
    if (!src) return false
    if (isDataUri(src)) {
      stats.embedded += 1
      return false
    }
    if (isBlobUri(src)) {
      // 还在上传的临时地址没有内容可抓，保留原样由阅读方看到占位。
      stats.failed += 1
      return false
    }
    return true
  })

  if (options.inlineImages !== false && pending.length) {
    options.onProgress?.({ phase: 'inline', completed: 0, total: pending.length, percent: 10 })
    let done = 0
    await runWithConcurrency(
      pending.map((img) => async () => {
        const src = (img.getAttribute('src') || '').trim()
        const dataUri = await fetchImageAsDataUri(resolveUrl(src), {
          timeoutMs: options.timeoutMs ?? 15000,
          signal: options.signal,
        })
        if (dataUri) {
          img.setAttribute('src', dataUri)
          stats.inlined += 1
        } else {
          stats.failed += 1
        }
        done += 1
        options.onProgress?.({
          phase: 'inline',
          completed: done,
          total: pending.length,
          percent: 10 + Math.round((done / pending.length) * 70),
        })
      }),
      options.concurrency ?? 6,
    )
  } else if (pending.length) {
    stats.failed += pending.length
  }

  const bodyHtml = withExternalLinkRel(root.innerHTML)
  const css = [SINGLE_FILE_BASE_CSS, options.css || ''].filter(Boolean).join('\n')
  const doc = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtmlText(title)}</title>
<style>
${css}
</style>
</head>
<body>
<div class="mm-doc">
<h1>${escapeHtmlText(title)}</h1>
${bodyHtml}
</div>
</body>
</html>
`
  stats.bytes = new Blob([doc]).size
  return { html: doc, stats }
}

function escapeHtmlText(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/**
 * 从编辑器直接导出单文件 HTML。
 *
 * 返回 Blob 与统计，由调用方决定下载与提示文案，避免这里耦合 UI。
 */
export async function exportSingleFileHtml(
  editor: Editor,
  options: SingleFileHtmlOptions = {},
): Promise<{ blob: Blob; stats: SingleFileHtmlStats }> {
  const editorHtml = editor.getHTML() || ''
  // 有编辑器根元素时先把图表块换成白底快照图，单文件里就是普通图片。
  const source = options.root
    ? await buildExportHtmlWithCharts({ editorHtml, root: options.root })
    : editorHtml
  const { html, stats } = await buildSingleFileHtml(source, options)
  return {
    blob: new Blob([html], { type: 'text/html;charset=utf-8' }),
    stats,
  }
}
