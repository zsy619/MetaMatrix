#!/usr/bin/env node
/**
 * 类型检查闸门（带基线）。
 *
 * 背景：早期 `vue-tsc -b` 有 63 个历史类型债，直接跑会让 `npm run build` / CI 长期红灯，
 * 于是引入"基线"概念。**2026-12-18 起类型债已全部还清，基线文件是空的**：
 *
 *   - 基线文件 `scripts/typecheck-baseline.json` 记录"每个文件允许存在多少个类型错误"；
 *   - 实际错误数 **超过** 基线 → 视为新增回归，退出码 1，CI 红；
 *   - 实际错误数 **少于** 基线 → 通过（说明债被还掉了，基线待收敛）；
 *   - 出现基线里没有的新文件错误 → 一律判为新增回归。
 *
 * 现在基线为空：**任何一条类型错误都是红灯**，不要往基线里加豁免。
 *
 * 用法：
 *   node scripts/typecheck.mjs            # 校验（CI / 本地都用这个）
 *   node scripts/typecheck.mjs --update   # 用当前结果重写基线（还债时手动执行）
 *   node scripts/typecheck.mjs --print    # 只打印错误清单
 */

import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const webRoot = resolve(here, '..')
const baselinePath = resolve(webRoot, 'scripts/typecheck-baseline.json')

const args = new Set(process.argv.slice(2))
const update = args.has('--update')
const printOnly = args.has('--print')

/** 跑 vue-tsc，拿到原始输出。 */
function runTypecheck() {
  const result = spawnSync(
    process.platform === 'win32' ? 'npx.cmd' : 'npx',
    ['vue-tsc', '-b', '--pretty', 'false'],
    { cwd: webRoot, encoding: 'utf8', shell: process.platform === 'win32' },
  )
  const output = `${result.stdout || ''}${result.stderr || ''}`
  return { code: result.status ?? 1, output }
}

/**
 * 解析 vue-tsc 输出：按文件统计错误条数。
 * 行格式：`src/foo/bar.ts(12,34): error TS1234: ...`
 */
function parseErrors(output) {
  const counts = new Map()
  for (const line of output.split('\n')) {
    const match = line.match(/^(.+?)\(\d+,\d+\):\s+error\s+TS\d+:/)
    if (!match) continue
    const file = match[1].trim()
    counts.set(file, (counts.get(file) || 0) + 1)
  }
  return counts
}

function loadBaseline() {
  if (!existsSync(baselinePath)) return {}
  try {
    return JSON.parse(readFileSync(baselinePath, 'utf8'))
  } catch (error) {
    console.error(`[typecheck] 基线文件解析失败：${error.message}`)
    process.exit(1)
  }
}

const { code, output } = runTypecheck()
const actual = parseErrors(output)

if (printOnly) {
  for (const [file, count] of [...actual.entries()].sort()) {
    console.log(`${count}\t${file}`)
  }
  console.log(`合计 ${[...actual.values()].reduce((sum, n) => sum + n, 0)} 个类型错误`)
  process.exit(0)
}

if (update) {
  const next = {}
  for (const [file, count] of [...actual.entries()].sort()) next[file] = count
  writeFileSync(baselinePath, `${JSON.stringify(next, null, 2)}\n`)
  console.log(`[typecheck] 基线已更新：${Object.keys(next).length} 个文件 / ${Object.values(next).reduce((s, n) => s + n, 0)} 个错误`)
  process.exit(0)
}

const baseline = loadBaseline()
const regressions = []
for (const [file, count] of actual) {
  const allowed = Number(baseline[file] ?? 0)
  if (count > allowed) regressions.push({ file, count, allowed })
}

const totalActual = [...actual.values()].reduce((sum, n) => sum + n, 0)
const totalBaseline = Object.values(baseline).reduce((sum, n) => sum + Number(n || 0), 0)

if (regressions.length === 0) {
  console.log(`[typecheck] 通过：实际 ${totalActual} 个错误，基线 ${totalBaseline} 个（未新增）`)
  process.exit(0)
}

console.error('[typecheck] 出现新的类型错误（超出基线），构建中止：')
for (const item of regressions) {
  console.error(`  ${item.file}：${item.count} 个错误（基线允许 ${item.allowed}）`)
}
console.error('\n修复这些问题；如果确认要接受当前状态，执行：node scripts/typecheck.mjs --update')
process.exit(1)
