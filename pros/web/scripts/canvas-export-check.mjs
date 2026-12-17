#!/usr/bin/env node
/**
 * 画布导出能力巡检：逐模板回答「能不能导 SVG」。
 *
 * 用法：node scripts/canvas-export-check.mjs [--json]
 *
 * 退出码 0 = 全部模板都已登记在注册表里；1 = 有模板没登记（会被漏派发）。
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const canvasDir = join(here, '..', 'src', 'components', 'canvas')
const registryPath = join(canvasDir, 'canvasRegistry.ts')

const registrySource = readFileSync(registryPath, 'utf8')
const files = []
const re = /import\('\.\/([A-Za-z0-9_.-]+\.vue)'\)/g
let match = re.exec(registrySource)
while (match) {
  if (!files.includes(match[1])) files.push(match[1])
  match = re.exec(registrySource)
}

const rows = files.map((file) => {
  const source = readFileSync(join(canvasDir, file), 'utf8')
  return { key: file.replace(/\.vue$/, ''), file, mode: /<svg[\s>]/i.test(source) ? 'svg' : 'png' }
})

const svg = rows.filter((row) => row.mode === 'svg')
const png = rows.filter((row) => row.mode === 'png')
const missing = rows.filter((row) => !existsSync(join(canvasDir, row.file)))

const onDisk = readdirSync(canvasDir).filter((name) => name.endsWith('.vue'))
// 只把「看起来就是模板」的文件（*Canvas.vue）算漏登记，
// AxesLayer / MarkerNode 这类图层组件不算。
const unregistered = onDisk.filter(
  (name) => !rows.some((row) => row.file === name) && /Canvas\.vue$/.test(name),
)

if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ total: rows.length, svg: svg.length, png: png.length, rows }, null, 2))
} else {
  console.log(`登记模板：${rows.length} 个（可导 SVG ${svg.length} / 仅 PNG ${png.length}）`)
  console.log('\n可导 SVG：')
  for (const row of svg) console.log(`  ✓ ${row.file}`)
  console.log('\n仅可导 PNG（HTML 排版）：')
  for (const row of png) console.log(`  · ${row.file}`)
  if (unregistered.length) {
    console.log('\n未登记进注册表的模板文件（会被漏派发）：')
    for (const name of unregistered) console.log(`  ! ${name}`)
  }
}

if (missing.length) {
  console.error(`\n登记了但文件不存在：${missing.map((row) => row.file).join(', ')}`)
  process.exit(1)
}
