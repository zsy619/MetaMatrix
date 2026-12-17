#!/usr/bin/env node
/**
 * 对采集到的检索结果打分并按阈值判定（CI / 本地回归门禁）。
 *
 * 用法：
 *   node scripts/rag-eval/run.mjs --results results.json --fixtures fixtures.json
 *   node scripts/rag-eval/run.mjs --results results.json --thresholds '{"hitRate":0.85}'
 *
 * 退出码：0 达标；1 低于阈值；2 参数/文件问题。
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { checkThresholds, summarize } from './metrics.mjs'

const args = {
  results: path.join(process.cwd(), 'scripts/rag-eval/results.json'),
  fixtures: '',
  thresholds: '',
  k: 0,
  json: false,
}
for (let i = 2; i < process.argv.length; i += 1) {
  const key = process.argv[i]
  const value = process.argv[i + 1]
  if (key === '--results') args.results = path.resolve(value), (i += 1)
  else if (key === '--fixtures') args.fixtures = path.resolve(value), (i += 1)
  else if (key === '--thresholds') args.thresholds = value, (i += 1)
  else if (key === '--k') args.k = Number(value), (i += 1)
  else if (key === '--json') args.json = true
  else if (key === '--help' || key === '-h') {
    console.log('用法: node scripts/rag-eval/run.mjs --results FILE [--fixtures FILE] [--thresholds JSON] [--k N] [--json]')
    process.exit(0)
  }
}

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    console.error(`读取失败 ${file}: ${error.message}`)
    process.exit(2)
  }
}

const results = readJson(args.results)
const fixtures = args.fixtures ? readJson(args.fixtures) : null
const k = args.k || Number(results.meta?.k || fixtures?.meta?.k || 5)

// fixtures 里可以只放「期望」，results 里只放「命中」；两边按 id 合并，避免手工维护两份完整数据。
const expectedById = new Map()
for (const item of fixtures?.cases || []) expectedById.set(String(item.id), item)
const cases = (results.cases || []).map((item) => {
  const fixture = expectedById.get(String(item.id))
  return {
    id: item.id,
    query: item.query ?? fixture?.query ?? '',
    expected: item.expected ?? fixture?.expected ?? [],
    hits: item.hits || [],
  }
})

if (cases.length === 0) {
  console.error('结果里没有用例（results.cases 为空）。')
  process.exit(2)
}

const summary = summarize(cases, k)
const thresholds = args.thresholds
  ? JSON.parse(args.thresholds)
  : results.meta?.thresholds || fixtures?.meta?.thresholds || { hitRate: 0.8 }
const verdict = checkThresholds(summary, thresholds)

if (args.json) {
  console.log(JSON.stringify({ k, summary: { ...summary, rows: undefined }, thresholds, verdict }, null, 2))
} else {
  console.log(`用例 ${summary.total} 条，k=${k}`)
  console.log(`hit@${k} ${(summary.hitRate * 100).toFixed(1)}%   MRR ${summary.mrr.toFixed(3)}   precision@${k} ${(summary.precision * 100).toFixed(1)}%   recall@${k} ${(summary.recall * 100).toFixed(1)}%   degraded ${(summary.degradedRate * 100).toFixed(1)}%`)
  if (summary.missed.length > 0) {
    console.log('\n未命中：')
    for (const row of summary.missed) console.log(`  ${row.id}  rank=${Number.isFinite(row.rank) ? row.rank : '-'}  ${row.query}`)
  }
  if (!verdict.ok) {
    console.log('\n阈值未达标：')
    for (const item of verdict.failures) {
      console.log(`  ${item.metric} 实际 ${Number(item.actual).toFixed(3)}，要求 ${item.direction} ${item.expected}`)
    }
  } else {
    console.log('\n阈值全部达标。')
  }
}

process.exit(verdict.ok ? 0 : 1)
