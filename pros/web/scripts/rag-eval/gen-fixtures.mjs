#!/usr/bin/env node
/**
 * 从知识库正文/标题生成检索评测夹具。
 *
 * 用法：
 *   node scripts/rag-eval/gen-fixtures.mjs --limit 20 --title-limit 30
 *   node scripts/rag-eval/gen-fixtures.mjs --dsn "postgresql://..." --project-id <uuid> --out fixtures.json
 *
 * 两类用例：
 *   title 型：唯一标题当查询（同名标题会失真，直接跳过）。
 *   body  型：正文里一段真实中文片段当查询，避免只测标题匹配。
 *
 * 只读 `kb_nodes` / `kb_documents`，不写库。模板/占位文档（无标题、测试、副本）不参与。
 */
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const DEFAULTS = {
  dsn: process.env.DATABASE_URL || 'postgresql://metamatrix:metamatrix@localhost:5433/metamatrix',
  limit: 20,
  titleLimit: 30,
  minLength: 120,
  queryLength: 12,
  out: path.join(process.cwd(), 'scripts/rag-eval/fixtures.json'),
  projectId: '',
  k: 5,
}

function parseArgs(argv) {
  const args = { ...DEFAULTS }
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i]
    const value = argv[i + 1]
    if (key === '--limit') (args.limit = Number(value)), (i += 1)
    else if (key === '--title-limit') (args.titleLimit = Number(value)), (i += 1)
    else if (key === '--min-length') (args.minLength = Number(value)), (i += 1)
    else if (key === '--query-length') (args.queryLength = Number(value)), (i += 1)
    else if (key === '--dsn') (args.dsn = value), (i += 1)
    else if (key === '--out') (args.out = path.resolve(value)), (i += 1)
    else if (key === '--project-id') (args.projectId = value), (i += 1)
    else if (key === '--k') (args.k = Number(value)), (i += 1)
    else if (key === '--help' || key === '-h') {
      console.log('用法: node scripts/rag-eval/gen-fixtures.mjs [--limit N] [--title-limit N] [--project-id UUID] [--dsn DSN] [--out FILE]')
      process.exit(0)
    }
  }
  return args
}

const PUNCT = /[。！？；，、,.!?;:：\n\r\t"'“”‘’（）()《》〈〉【】\[\]…—-]+/u
const CJK = /[\u4e00-\u9fff]/gu
// 模板/占位文档不适合当金标准：命中它不能说明检索能力。
const GENERIC_TITLE = /^(无标题(文档)?|测试\d*|新建(文档|页面)?|untitled.*|副本|test\d*)$/i

const cjkCount = (text) => (String(text).match(CJK) || []).length
const cjkRatio = (text) => (text.length === 0 ? 0 : cjkCount(text) / text.length)

export function cleanTitle(raw) {
  return String(raw || '')
    .replace(/\.(pdf|docx?|md|txt)$/i, '')
    .replace(/（副本）|\(copy\)/gi, '')
    .trim()
}

export function pickPhrase(text, len) {
  const plain = String(text || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const segments = plain
    .split(PUNCT)
    .map((part) => part.trim())
    // 只取以中文为主的整句，避免把测试 ID、英文片段、堆砌空格当查询。
    .filter((part) => part.length >= len + 4 && cjkRatio(part) >= 0.7)
  if (segments.length === 0) return ''
  const longest = segments.reduce((best, part) => (part.length > best.length ? part : best), '')
  const clean = longest.replace(/^[\d.\-、\s]+/, '')
  if (clean.length < len) return ''
  const start = Math.max(0, Math.floor((clean.length - len) / 2))
  const phrase = clean.slice(start, start + len).trim()
  return cjkRatio(phrase) >= 0.7 ? phrase : ''
}

function queryRows(args) {
  const where = [
    "n.node_type = 'doc'",
    'n.trashed_at IS NULL',
    `length(coalesce(d.content_text, '')) >= ${Number(args.minLength)}`,
  ]
  if (args.projectId) where.push(`n.project_id = '${args.projectId.replace(/'/g, "''")}'`)
  const sql = `
    SELECT n.id, n.project_id, n.document_id, n.title, d.content_text
    FROM kb_nodes n
    JOIN kb_documents d ON d.id = n.document_id
    WHERE ${where.join(' AND ')}
    ORDER BY length(d.content_text) DESC, n.updated_at DESC
    LIMIT ${Math.max(Number(args.limit) * 4, 200)}
  `
  const out = execFileSync('psql', [args.dsn, '-Atc', sql], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  return out
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [id, projectId, documentId, title, content] = line.split('|')
      return { id, projectId, documentId, title, content: content || '' }
    })
}

export function buildCases(rows, args) {
  const cases = []
  const seenQuery = new Set()
  const titleCounts = new Map()
  for (const row of rows) {
    const title = cleanTitle(row.title)
    if (title.length < 4) continue
    titleCounts.set(title, (titleCounts.get(title) || 0) + 1)
  }

  // 标题型：唯一标题才是可靠金标准（同名「会议纪要」会让指标失真）。
  for (const row of rows) {
    if (cases.length >= args.titleLimit) break
    const title = cleanTitle(row.title)
    if (title.length < 4 || titleCounts.get(title) !== 1 || GENERIC_TITLE.test(title)) continue
    if (seenQuery.has(title)) continue
    seenQuery.add(title)
    cases.push({
      id: `title-${String(cases.length + 1).padStart(3, '0')}`,
      type: 'title',
      query: title,
      expected: [{ nodeId: row.id, documentId: row.documentId, title: row.title }],
    })
  }

  // 正文型：真实片段，避免把「只认标题」当成检索能力。
  for (const row of rows) {
    if (cases.length >= args.titleLimit + args.limit) break
    if (GENERIC_TITLE.test(cleanTitle(row.title))) continue
    const query = pickPhrase(row.content, args.queryLength)
    if (!query || seenQuery.has(query)) continue
    seenQuery.add(query)
    cases.push({
      id: `body-${String(cases.length + 1).padStart(3, '0')}`,
      type: 'body',
      query,
      expected: [{ nodeId: row.id, documentId: row.documentId, title: row.title }],
    })
  }
  return cases
}

function main() {
  const args = parseArgs(process.argv.slice(2))
  const rows = queryRows(args)
  const cases = buildCases(rows, args)
  if (cases.length === 0) {
    console.error('没有生成任何夹具：请降低 --min-length，或用 --project-id 指定有正文的空间。')
    process.exit(1)
  }
  const payload = {
    meta: {
      generatedAt: new Date().toISOString(),
      source: 'kb_documents.content_text',
      projectId: args.projectId || '',
      k: args.k,
      thresholds: { hitRate: 0.8, mrr: 0.55, precision: 0.4, degradedRate: 0.2 },
      note: 'title 型：唯一标题当查询；body 型：正文真实片段。命中即引擎能在前 k 条找回该文档。',
    },
    cases,
  }
  writeFileSync(args.out, `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
  const titleCount = cases.filter((item) => item.type === 'title').length
  console.log(`已写 ${args.out}：${cases.length} 条夹具（title ${titleCount} / body ${cases.length - titleCount}）`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
