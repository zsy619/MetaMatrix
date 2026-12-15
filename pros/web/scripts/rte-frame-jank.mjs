// 打字期间掉帧实测（生产包）。
//
// 口径：打字期间用 rAF 连续采样帧间隔，统计
//  - 超预算帧（> 16.7 ms，即 60fps 的一帧预算）占比
//  - P50 / P95 / 最大帧间隔
//  - 长文档 vs 短文档对比
//
// 探针本身是 rAF 循环，不额外注入按键事件，开销可忽略。
import { chromium } from 'playwright-core'
import { readFileSync } from 'node:fs'

const BASE = process.env.RTE_BASE || 'http://localhost:4180'
const API = 'http://localhost:3000'
const token = readFileSync('/tmp/tok-lazy.txt', 'utf8').trim()
const PROJECT_ID = '3f030ea3-61a5-4156-9b77-a9ca1d29d107'

async function api(path, method = 'GET', body) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
  return res.json()
}

const PROBE = `
window.__frameSamples = [];
window.__frameRecording = false;
(function () {
  let last = null;
  function loop(ts) {
    requestAnimationFrame(loop);
    if (last !== null && window.__frameRecording) window.__frameSamples.push(ts - last);
    last = ts;
  }
  requestAnimationFrame(loop);
})();
`

async function measure(page, docId, label) {
  await page.goto(`${BASE}/projects/${PROJECT_ID}/knowledge/docs/${docId}`, { waitUntil: 'networkidle' })
  await page.waitForSelector('.ProseMirror', { timeout: 30000 })
  await page.waitForTimeout(3000)
  await page.evaluate(PROBE)

  const chars = await page.evaluate(() => document.querySelector('.ProseMirror')?.textContent?.length ?? 0)

  await page.evaluate(() => document.querySelector('.ProseMirror')?.focus())
  await page.keyboard.press('Control+End')
  await page.waitForTimeout(500)

  await page.evaluate(() => {
    window.__frameSamples = []
    window.__frameRecording = true
  })
  // 打字 12 秒（模拟持续输入）
  const t0 = Date.now()
  while (Date.now() - t0 < 12000) {
    await page.keyboard.type('the quick brown fox ', { delay: 30 })
  }
  await page.waitForTimeout(500)
  await page.evaluate(() => {
    window.__frameRecording = false
  })

  const s = (await page.evaluate(() => window.__frameSamples.slice())).sort((a, b) => a - b)
  const pct = (p) => (s.length ? s[Math.min(s.length - 1, Math.floor(s.length * p))] : NaN)
  const over = s.filter((x) => x > 16.7).length
  const over32 = s.filter((x) => x > 33.4).length
  console.log(`\n--- ${label}（正文字符 ${chars}）---`)
  console.log(`帧样本 ${s.length}  总时长 ${(s.reduce((a, b) => a + b, 0) / 1000).toFixed(1)} s`)
  console.log(`P50 ${pct(0.5).toFixed(2)} ms  P95 ${pct(0.95).toFixed(2)} ms  P99 ${pct(0.99).toFixed(2)} ms  最大 ${s[s.length - 1]?.toFixed(2)} ms`)
  console.log(`超 16.7ms 帧: ${over} (${((over / s.length) * 100).toFixed(2)}%)   超 33.4ms 帧: ${over32} (${((over32 / s.length) * 100).toFixed(2)}%)`)
  return { p50: pct(0.5), p95: pct(0.95), overPct: (over / s.length) * 100, over32Pct: (over32 / s.length) * 100, n: s.length }
}

const browser = await chromium.launch({
  headless: true,
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
})
const ctx = await browser.newContext({ viewport: { width: 1440, height: 960 } })
const page = await ctx.newPage()
await page.addInitScript((t) => {
  window.localStorage.setItem('metamatrix:auth:token', t)
  window.localStorage.setItem('metamatrix:launch-skip', '1')
}, token)

const short = await api('/documents', 'POST', {
  title: '掉帧-短文档',
  projectId: PROJECT_ID,
  data: { type: 'doc', html: '<p>短文档。</p>', schemaVersion: 1 },
})
const paras = Array.from({ length: 600 }, (_, i) => `<p>第 ${i + 1} 段。${'这是一段用于测量编辑器打字掉帧的中文正文。'.repeat(8)}</p>`).join('')
const long = await api('/documents', 'POST', {
  title: '掉帧-长文档',
  projectId: PROJECT_ID,
  data: { type: 'doc', html: paras, schemaVersion: 1 },
})

const a = await measure(page, short.id, '短文档')
const b = await measure(page, long.id, '长文档（10 万字符）')
console.log('\n=== 汇总 ===')
console.log(`短文档：P50 ${a.p50.toFixed(2)} ms  P95 ${a.p95.toFixed(2)} ms  超 16.7ms ${a.overPct.toFixed(2)}%`)
console.log(`长文档：P50 ${b.p50.toFixed(2)} ms  P95 ${b.p95.toFixed(2)} ms  超 16.7ms ${b.overPct.toFixed(2)}%`)

await browser.close()
