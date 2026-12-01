#!/usr/bin/env node
/**
 * 体积预算检查：读取 dist/assets 下的 JS，按 chunk 名与总量对照 bundle-budget.json。
 * 用法：npm run build && npm run budget [-- --dist=路径]
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'

const here = dirname(fileURLToPath(import.meta.url))
const distArg = process.argv.find((a) => a.startsWith('--dist='))
const dist = distArg ? distArg.slice(7) : join(here, '..', 'dist')
const budget = JSON.parse(readFileSync(join(here, 'bundle-budget.json'), 'utf8'))

const assets = join(dist, 'assets')
let files
try {
  files = readdirSync(assets).filter((f) => f.endsWith('.js'))
} catch {
  console.error(`找不到 ${assets}，请先执行 npm run build`)
  process.exit(2)
}

const rows = files.map((file) => {
  const buf = readFileSync(join(assets, file))
  const name = file.replace(/-[A-Za-z0-9_-]{8}\.js$/, '')
  return { file, name, raw: statSync(join(assets, file)).size, gzip: gzipSync(buf).length }
})

const fmt = (n) => `${(n / 1024).toFixed(0)}KB`
const failures = []
for (const row of rows) {
  const limit = budget.chunks[row.name] ?? budget.defaultChunk
  if (row.raw > limit.raw) failures.push(`${row.file} 原始 ${fmt(row.raw)} > ${fmt(limit.raw)}`)
  if (row.gzip > limit.gzip) failures.push(`${row.file} gzip ${fmt(row.gzip)} > ${fmt(limit.gzip)}`)
}
const total = rows.reduce((a, r) => ({ raw: a.raw + r.raw, gzip: a.gzip + r.gzip }), { raw: 0, gzip: 0 })
if (total.raw > budget.totalJs.raw) failures.push(`JS 总量原始 ${fmt(total.raw)} > ${fmt(budget.totalJs.raw)}`)
if (total.gzip > budget.totalJs.gzip) failures.push(`JS 总量 gzip ${fmt(total.gzip)} > ${fmt(budget.totalJs.gzip)}`)

console.log(`JS ${rows.length} 个 chunk，原始 ${fmt(total.raw)}，gzip ${fmt(total.gzip)}`)
rows
  .sort((a, b) => b.raw - a.raw)
  .slice(0, 5)
  .forEach((r) => console.log(`  ${r.name.padEnd(24)} ${fmt(r.raw).padStart(8)}  gzip ${fmt(r.gzip)}`))
if (failures.length) {
  console.error('\n超出体积预算：')
  failures.forEach((f) => console.error(`  - ${f}`))
  process.exit(1)
}
console.log('体积预算通过')
