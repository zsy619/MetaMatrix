#!/usr/bin/env node
/**
 * 构建体积门禁：把构建产物的 chunk 与基线对比，超阈值即失败并给出归因。
 *
 * 用法：
 *   node scripts/check-bundle-size.mjs                    # 默认读 pros/output/web/assets
 *   node scripts/check-bundle-size.mjs --dir dist/assets  # CI 里 vite build 的产物目录
 *   node scripts/check-bundle-size.mjs --write-baseline   # 用当前产物重写基线
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(here, '..', '..')
const defaultDir = join(repoRoot, 'pros', 'output', 'web', 'assets')
const defaultConfig = join(here, 'check-bundle-size.config.json')

const args = process.argv.slice(2)
const opt = (name, fallback) => {
  const hit = args.find((a) => a === `--${name}` || a.startsWith(`--${name}=`))
  if (!hit) return fallback
  const eq = hit.indexOf('=')
  return eq >= 0 ? hit.slice(eq + 1) : args[args.indexOf(hit) + 1]
}
const has = (name) => args.includes(`--${name}`)

const dir = resolve(opt('dir', defaultDir))
const configPath = resolve(opt('config', defaultConfig))
const top = Number(opt('top', 15))
const writeBaseline = has('write-baseline')

const config = JSON.parse(readFileSync(configPath, 'utf8'))
const tolerance = Number(config.tolerance ?? 0.1)

let files
try {
  files = readdirSync(dir)
} catch {
  console.error(`找不到产物目录 ${dir}，请先构建（cd pros && ./build.sh web 或 npm run build）`)
  process.exit(2)
}

// chunk 名去掉内容哈希，便于跨构建对比。
const chunkName = (file) => file.replace(/-[A-Za-z0-9_-]{8}\.js$/, '').replace(/\.js$/, '')

const chunks = new Map()
let cssRaw = 0
for (const file of files) {
  const full = join(dir, file)
  if (!statSync(full).isFile()) continue
  if (file.endsWith('.css')) {
    cssRaw += statSync(full).size
    continue
  }
  if (!file.endsWith('.js')) continue
  const buf = readFileSync(full)
  const name = chunkName(file)
  const cur = chunks.get(name) || { name, raw: 0, gzip: 0 }
  cur.raw += buf.length
  cur.gzip += gzipSync(buf).length
  chunks.set(name, cur)
}

const rows = [...chunks.values()].sort((a, b) => b.raw - a.raw)
const total = rows.reduce((acc, r) => ({ raw: acc.raw + r.raw, gzip: acc.gzip + r.gzip }), { raw: 0, gzip: 0 })

const baseline = config.baseline || { chunks: {}, total: { raw: 0, gzip: 0 } }
const limitOf = (base) => ({
  raw: Math.round(base.raw * (1 + tolerance)),
  gzip: Math.round(base.gzip * (1 + tolerance)),
})

// 归因：按 chunk 名猜它来自哪个模块，方便定位是谁把包撑大了。
const ATTRIBUTION = [
  [/^RichTextEditor/, 'src/components/RichTextEditor.vue + src/components/rte/**（TipTap 扩展全家桶）'],
  [/^Rte/, 'src/components/rte/**'],
  [/^Knowledge|^Doc/, 'src/components/knowledge/**'],
  [/^Base|^base/, 'src/modules/base/**'],
  [/^echarts/i, 'echarts 运行时（图表扩展）'],
  [/^_plugin-vue_export-helper/, 'vue SFC 编译产物'],
  [/^vendor|^node_modules/, 'node_modules 第三方依赖'],
  [/^index/, 'src/main.ts 入口与公共运行时'],
  [/Canvas/, 'src/components/canvas/**'],
  [/^_/, 'src/utils/** 或共享子 chunk'],
]

const attribute = (name) => {
  for (const [re, hint] of ATTRIBUTION) {
    if (re.test(name)) return hint
  }
  return '入口或公共依赖（用 vite build 的 chunk 归因日志反查）'
}

const fmt = (n) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(2)}MB` : `${(n / 1024).toFixed(0)}KB`)
const pad = (text, width) => String(text).padEnd(width)
const padL = (text, width) => String(text).padStart(width)

if (writeBaseline) {
  const minBytes = Number(config.baselineMinBytes ?? 20480)
  const next = {
    ...config,
    baselineDate: new Date().toISOString().slice(0, 10),
    baseline: {
      total: { raw: total.raw, gzip: total.gzip },
      chunks: Object.fromEntries(
        rows.filter((r) => r.raw >= minBytes).map((r) => [r.name, { raw: r.raw, gzip: r.gzip }]),
      ),
    },
  }
  writeFileSync(configPath, `${JSON.stringify(next, null, 2)}\n`)
  console.log(`已写入基线：${configPath}`)
  console.log(`  基线日期 ${next.baselineDate} · 记录 ${Object.keys(next.baseline.chunks).length} 个 ≥${fmt(minBytes)} 的 chunk · 原始 ${fmt(total.raw)} · gzip ${fmt(total.gzip)}`)
  process.exit(0)
}

const failures = []
const warnings = []
const newChunkLimit = config.newChunkLimit || { raw: 262144, gzip: 90112 }

for (const row of rows) {
  const base = baseline.chunks?.[row.name]
  if (!base) {
    if (row.raw > newChunkLimit.raw || row.gzip > newChunkLimit.gzip) {
      const msg = `${row.name}（新增 chunk）原始 ${fmt(row.raw)} / gzip ${fmt(row.gzip)} 超过单 chunk 上限 ${fmt(newChunkLimit.raw)} / ${fmt(newChunkLimit.gzip)} → 可能来源：${attribute(row.name)}`
      if (config.failOnNewChunk) failures.push(msg)
      else warnings.push(msg)
    }
    continue
  }
  const limit = limitOf(base)
  if (row.raw > limit.raw) {
    failures.push(`${row.name} 原始 ${fmt(row.raw)} > 阈值 ${fmt(limit.raw)}（超 ${fmt(row.raw - limit.raw)}，基线 ${fmt(base.raw)}）→ 可能来源：${attribute(row.name)}`)
  }
  if (row.gzip > limit.gzip) {
    failures.push(`${row.name} gzip ${fmt(row.gzip)} > 阈值 ${fmt(limit.gzip)}（超 ${fmt(row.gzip - limit.gzip)}，基线 ${fmt(base.gzip)}）→ 可能来源：${attribute(row.name)}`)
  }
}

if (baseline.total && baseline.total.raw > 0) {
  const limit = limitOf(baseline.total)
  if (total.raw > limit.raw) {
    failures.push(`JS 总量原始 ${fmt(total.raw)} > 阈值 ${fmt(limit.raw)}（基线 ${fmt(baseline.total.raw)}，容忍 +${Math.round(tolerance * 100)}%）`)
  }
  if (total.gzip > limit.gzip) {
    failures.push(`JS 总量 gzip ${fmt(total.gzip)} > 阈值 ${fmt(limit.gzip)}（基线 ${fmt(baseline.total.gzip)}，容忍 +${Math.round(tolerance * 100)}%）`)
  }
}

console.log(`构建体积门禁 · 产物目录 ${dir}`)
console.log(`基线日期 ${config.baselineDate || '未设置'} · 容忍 +${Math.round(tolerance * 100)}% · JS chunk ${rows.length} 个 · CSS ${fmt(cssRaw)}`)
console.log('')
console.log(`${pad('chunk', 32)}${padL('原始', 11)}${padL('gzip', 11)}${padL('基线原始', 13)}${padL('基线gzip', 12)}  变化`)
for (const row of rows.slice(0, top)) {
  const base = baseline.chunks?.[row.name]
  const delta = base ? ((row.raw - base.raw) / base.raw) * 100 : null
  const deltaText = delta === null ? '新增' : `${delta >= 0 ? '+' : ''}${delta.toFixed(1)}%`
  console.log(
    `${pad(row.name.slice(0, 31), 32)}${padL(fmt(row.raw), 11)}${padL(fmt(row.gzip), 11)}` +
      `${padL(base ? fmt(base.raw) : '-', 13)}${padL(base ? fmt(base.gzip) : '-', 12)}  ${deltaText}`,
  )
}
if (rows.length > top) console.log(`  … 其余 ${rows.length - top} 个 chunk 见 ${configPath}`)
console.log('')
console.log(`JS 总量 原始 ${fmt(total.raw)} · gzip ${fmt(total.gzip)}（基线 ${baseline.total ? fmt(baseline.total.raw) : '-'} / ${baseline.total ? fmt(baseline.total.gzip) : '-'}）`)

const gone = Object.keys(baseline.chunks || {}).filter((name) => !chunks.has(name))
if (gone.length) console.log(`基线里有 ${gone.length} 个 chunk 本次不存在（如 ${gone.slice(0, 3).join(', ')}），不算回归`)

if (warnings.length) {
  console.log('')
  console.log('提示（不阻断）：')
  warnings.forEach((w) => console.log(`  - ${w}`))
}

if (failures.length) {
  console.error('')
  console.error('✘ 体积超阈值：')
  failures.forEach((f) => console.error(`  - ${f}`))
  console.error('处理建议：先确认是不是误引入了大依赖；确属预期增长就更新基线（node scripts/check-bundle-size.mjs --write-baseline）并在 PR 里写明原因。')
  process.exit(1)
}

console.log('')
console.log('✔ 体积门禁通过')
