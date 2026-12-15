// 编辑器击键延迟实测（生产包）。
// 测两件事：
// 1. 每次击键到浏览器下一次绘制（input → paint）的间隔，即「用户感知到的延迟」；
// 2. 长文档（10 万字符）下的同一指标，与短文档对比。
//
// 口径：用 performance.now() 在按键前打点，用 requestAnimationFrame + setTimeout(0)
// 连续探测到下一次绘制完成，取中位数与 P95。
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

/** 在页面里装好探针：按键 → 到下一次绘制完成的耗时。 */
const PROBE = `
window.__rteProbe = { samples: [], recording: false };
(function () {
  let pending = null;
  function settle(start) {
    // 连续两帧 + 一个宏任务，确保绘制已完成
    requestAnimationFrame(() => requestAnimationFrame(() => {
      setTimeout(() => {
        const dt = performance.now() - start;
        if (window.__rteProbe.recording) window.__rteProbe.samples.push(dt);
        pending = null;
      }, 0);
    }));
  }
  document.addEventListener('keydown', (e) => {
    if (e.key.length !== 1) return;
    if (pending !== null) return;
    pending = true;
    settle(performance.now());
  }, true);
})();
`

async function measure(page, docId, label) {
  await page.goto(`${BASE}/projects/${PROJECT_ID}/knowledge/docs/${docId}`, { waitUntil: 'networkidle' })
  await page.waitForSelector('.ProseMirror', { timeout: 20000 })
  await page.waitForTimeout(3000)
  await page.evaluate(PROBE)

  const size = await page.evaluate(() => document.querySelector('.ProseMirror')?.textContent?.length ?? 0)
  const nodeSize = await page.evaluate(() => {
    const el = document.querySelector('.ProseMirror')
    return el ? el.textContent.length : 0
  })

  // 光标放到文末，连续击键
  await page.evaluate(() => {
    const el = document.querySelector('.ProseMirror')
    el.focus()
  })
  await page.keyboard.press('Control+End')
  await page.waitForTimeout(400)

  await page.evaluate(() => {
    window.__rteProbe.samples = []
    window.__rteProbe.recording = true
  })

  const text = 'The quick brown fox jumps over the lazy dog. '
  for (let i = 0; i < 40; i += 1) {
    await page.keyboard.type(text.slice(0, 10), { delay: 60 })
  }
  await page.waitForTimeout(1200)
  await page.evaluate(() => {
    window.__rteProbe.recording = false
  })

  const samples = await page.evaluate(() => window.__rteProbe.samples.slice())
  samples.sort((a, b) => a - b)
  const pct = (p) => (samples.length ? samples[Math.min(samples.length - 1, Math.floor(samples.length * p))] : NaN)
  const avg = samples.length ? samples.reduce((a, b) => a + b, 0) / samples.length : NaN

  console.log(`\n--- ${label} ---`)
  console.log(`正文字符数: ${size}  (nodeSize ${nodeSize})`)
  console.log(`样本数: ${samples.length}`)
  console.log(`平均: ${avg.toFixed(1)} ms`)
  console.log(`P50: ${pct(0.5).toFixed(1)} ms`)
  console.log(`P95: ${pct(0.95).toFixed(1)} ms`)
  console.log(`最大: ${samples[samples.length - 1]?.toFixed(1)} ms`)
  return { avg, p50: pct(0.5), p95: pct(0.95), n: samples.length, size }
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

// 短文档
const short = await api('/documents', 'POST', {
  title: '击键延迟-短文档',
  projectId: PROJECT_ID,
  data: { type: 'doc', html: '<p>短文档，用于击键延迟基线。</p>', schemaVersion: 1 },
})

// 长文档：600 段，每段约 170 字符 ≈ 10 万字符
const paras = Array.from({ length: 600 }, (_, i) => `<p>第 ${i + 1} 段。${'这是一段用于测量编辑器击键延迟的中文正文，'.repeat(6)}</p>`).join('')
const long = await api('/documents', 'POST', {
  title: '击键延迟-长文档',
  projectId: PROJECT_ID,
  data: { type: 'doc', html: paras, schemaVersion: 1 },
})
console.log('短文档 id:', short.id, ' 长文档 id:', long.id, ' 长文档字符数:', paras.length)

const r1 = await measure(page, short.id, '短文档')
const r2 = await measure(page, long.id, '长文档（10 万字符）')

console.log('\n=== 汇总 ===')
console.log(`短文档 P50 ${r1.p50.toFixed(1)} ms / P95 ${r1.p95.toFixed(1)} ms`)
console.log(`长文档 P50 ${r2.p50.toFixed(1)} ms / P95 ${r2.p95.toFixed(1)} ms`)
console.log(`长文档相对短文档 P95 放大: ${(r2.p95 / r1.p95).toFixed(2)}x`)

await browser.close()
