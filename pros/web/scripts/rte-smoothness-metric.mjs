/**
 * 编辑器「丝滑度」量化基线。
 *
 * 飞书级别的输入体验没有单一指标，但有三项可以量化：
 * 1. 冷启动：导航到正文可编辑的耗时（首屏白屏时间）；
 * 2. 击键延迟：keydown → 浏览器下一次绘制完成，这是用户真正感知到的延迟；
 * 3. 滚动帧率：长文滚动 1 秒内的帧数。
 *
 * 阈值（对齐飞书观感）：
 * - 击键延迟中位数 ≤ 50ms、P95 ≤ 100ms；
 * - 滚动 ≥ 45 帧/秒；
 * - 冷启动 ≤ 3000ms（开发态 vite 首次编译偏慢，生产包通常 <1500ms）。
 *
 * 用法：
 *   RTE_DOC_ID=xxx RTE_PROJECT_ID=yyy RTE_TOKEN_FILE=/tmp/tok_local.txt \
 *     node scripts/rte-smoothness-metric.mjs
 */
import { chromium } from 'playwright-core'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const BASE = process.env.RTE_BASE || 'http://localhost:5173'
const PROJECT_ID = process.env.RTE_PROJECT_ID || 'dc81685b-08e1-43a6-babc-04194025c1fd'
const DOC_ID = process.env.RTE_DOC_ID || ''
const TOKEN_FILE = process.env.RTE_TOKEN_FILE || '/tmp/tok_local.txt'
const OUT_DIR = process.env.RTE_METRIC_DIR || '/tmp/rte-smoothness'
const CHROME =
  process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

const THRESHOLDS = {
  typingMedianMs: 50,
  typingP95Ms: 100,
  scrollFps: 45,
  coldStartMs: 3000,
}

mkdirSync(OUT_DIR, { recursive: true })

if (!DOC_ID) {
  console.error('缺少 RTE_DOC_ID（要测的文档 id）')
  process.exit(2)
}

const token = readFileSync(TOKEN_FILE, 'utf8').trim()
const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
})
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const page = await context.newPage()
await page.addInitScript((t) => {
  window.localStorage.setItem('metamatrix:auth:token', t)
  window.localStorage.setItem('metamatrix:launch-skip', '1')
}, token)

const started = Date.now()
await page.goto(`${BASE}/projects/${PROJECT_ID}/knowledge/docs/${DOC_ID}`, {
  waitUntil: 'domcontentloaded',
})
await page.waitForSelector('.ProseMirror', { timeout: 30000 })
await page.waitForTimeout(1200)
const coldStartMs = Date.now() - started
const textLength = await page.evaluate(
  () => document.querySelector('.ProseMirror')?.textContent?.length ?? 0,
)

// 探针：keydown → 连续两帧 + 一个宏任务（绘制已完成）
await page.evaluate(`
window.__smooth = { samples: [], recording: false }
;(function () {
  let pending = null
  function settle(start) {
    requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => {
      const dt = performance.now() - start
      if (window.__smooth.recording) window.__smooth.samples.push(dt)
      pending = null
    }, 0)))
  }
  document.addEventListener('keydown', (event) => {
    if (event.key.length !== 1) return
    if (pending !== null) return
    pending = true
    settle(performance.now())
  }, true)
})()
`)

await page.click('.ProseMirror p')
await page.keyboard.press('End')
await page.evaluate(() => {
  window.__smooth.recording = true
})
for (const ch of 'abcdefghijklmnopqrstuvwxyz') {
  await page.keyboard.type(ch)
  await page.waitForTimeout(30)
}
await page.waitForTimeout(400)
const samples = await page.evaluate(() => {
  window.__smooth.recording = false
  return window.__smooth.samples
})
samples.sort((a, b) => a - b)
const median = samples.length ? samples[Math.floor(samples.length / 2)] : NaN
const p95 = samples.length ? samples[Math.floor(samples.length * 0.95)] : NaN

const scrollFps = await page.evaluate(async () => {
  const scroller =
    document.querySelector('.rte-scroll') || document.querySelector('.rte-canvas')?.parentElement
  if (!scroller) return 0
  let frames = 0
  const begin = performance.now()
  const loop = () => {
    frames += 1
    if (performance.now() - begin < 1000) requestAnimationFrame(loop)
  }
  requestAnimationFrame(loop)
  scroller.scrollTop = scroller.scrollHeight
  await new Promise((resolve) => setTimeout(resolve, 1100))
  return frames
})

await browser.close()

const report = {
  docId: DOC_ID,
  textLength,
  coldStartMs,
  typingMedianMs: Number(median.toFixed(1)),
  typingP95Ms: Number(p95.toFixed(1)),
  typingSamples: samples.length,
  scrollFps,
  thresholds: THRESHOLDS,
}

const failures = []
if (!(report.typingMedianMs <= THRESHOLDS.typingMedianMs))
  failures.push(`击键中位 ${report.typingMedianMs}ms > ${THRESHOLDS.typingMedianMs}ms`)
if (!(report.typingP95Ms <= THRESHOLDS.typingP95Ms))
  failures.push(`击键 P95 ${report.typingP95Ms}ms > ${THRESHOLDS.typingP95Ms}ms`)
if (!(report.scrollFps >= THRESHOLDS.scrollFps))
  failures.push(`滚动 ${report.scrollFps}fps < ${THRESHOLDS.scrollFps}fps`)
if (!(report.coldStartMs <= THRESHOLDS.coldStartMs))
  failures.push(`冷启动 ${report.coldStartMs}ms > ${THRESHOLDS.coldStartMs}ms`)

writeFileSync(join(OUT_DIR, 'report.json'), JSON.stringify(report, null, 2))
console.log(JSON.stringify(report, null, 2))
if (failures.length) {
  failures.forEach((item) => console.error(`FAIL ${item}`))
  process.exit(1)
}
console.log('PASS 丝滑度指标全部达标')
