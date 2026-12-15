// 协同模式下的击键延迟与掉帧实测（生产包）。
//
// 场景：开协同（localStorage mm-kb-collab-default-on=1），
// 两个页面同时打开同一文档，一���打字，另一页只观察 ——
// 观察远端更新到达本地时，本地输入是否被拖慢。
//
// 这测的是「协同开启后，本地打字路径是否多走了 Y.Doc / awareness 的开销」。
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

const PARAS = Array.from(
  { length: 400 },
  (_, i) => `<p>第 ${i + 1} 段。${'这是一段用于测量协同模式输入延迟的中文正文。'.repeat(8)}</p>`,
).join('')

async function newPage(ctx, collabOn) {
  const page = await ctx.newPage()
  await page.addInitScript(
    ({ t, on }) => {
      window.localStorage.setItem('metamatrix:auth:token', t)
      window.localStorage.setItem('metamatrix:launch-skip', '1')
      window.localStorage.setItem('mm-kb-collab-default-on', on ? '1' : '0')
    },
    { t: token, on: collabOn },
  )
  return page
}

/** 帧间隔 + 击键延迟，两个探针一起装。 */
const PROBE = `
window.__f = { frames: [], rec: false };
window.__k = { keys: [], rec: false };
(function () {
  let last = null;
  function loop(ts) {
    requestAnimationFrame(loop);
    if (last !== null && window.__f.rec) window.__f.frames.push(ts - last);
    last = ts;
  }
  requestAnimationFrame(loop);
  let pending = false;
  document.addEventListener('keydown', (e) => {
    if (e.key.length !== 1 || pending) return;
    pending = true;
    const start = performance.now();
    requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => {
      if (window.__k.rec) window.__k.keys.push(performance.now() - start);
      pending = false;
    }, 0)));
  }, true);
})();
`

async function run(ctx, docId, label, collabOn) {
  const page = await newPage(ctx, collabOn)
  await page.goto(`${BASE}/projects/${PROJECT_ID}/knowledge/docs/${docId}`, { waitUntil: 'networkidle' })
  await page.waitForSelector('.ProseMirror', { timeout: 30000 })
  await page.waitForTimeout(4000)

  // 协同开关只预选偏好，不会自动开启 —— 必须点一下工具栏的协同按钮。
  const toggle = await page.$('button[aria-label="开启协同编辑"], button[title="开启协同编辑"]')
  if (toggle) {
    await toggle.click()
    await page.waitForTimeout(4000)
  }

  const collabActive = await page.evaluate(() => {
    const el = document.querySelector('.doc-view__presence-count')
    const btn = document.querySelector('button[aria-label="退出协同编辑"]')
    return (el ? el.textContent.trim() : '') + (btn ? ' | 按钮已切到「退出协同编辑」' : ' | 按钮未切换')
  })
  await page.evaluate(PROBE)

  await page.evaluate(() => document.querySelector('.ProseMirror')?.focus())
  await page.keyboard.press('Control+End')
  await page.waitForTimeout(500)

  await page.evaluate(() => {
    window.__f = { frames: [], rec: true }
    window.__k = { keys: [], rec: true }
  })
  const t0 = Date.now()
  while (Date.now() - t0 < 10000) {
    await page.keyboard.type('the quick brown fox ', { delay: 30 })
  }
  await page.waitForTimeout(600)
  await page.evaluate(() => {
    window.__f.rec = false
    window.__k.rec = false
  })

  const frames = (await page.evaluate(() => window.__f.frames.slice())).sort((a, b) => a - b)
  const keys = (await page.evaluate(() => window.__k.keys.slice())).sort((a, b) => a - b)
  const pct = (arr, p) => (arr.length ? arr[Math.min(arr.length - 1, Math.floor(arr.length * p))] : NaN)
  const over = frames.filter((x) => x > 33.4).length

  console.log(`\n--- ${label} ---`)
  console.log(`协同指示器: ${collabActive ?? '（未显示）'}`)
  console.log(`击键延迟  P50 ${pct(keys, 0.5).toFixed(1)} ms  P95 ${pct(keys, 0.95).toFixed(1)} ms  样本 ${keys.length}`)
  console.log(`帧间隔    P50 ${pct(frames, 0.5).toFixed(2)} ms  P95 ${pct(frames, 0.95).toFixed(2)} ms  最大 ${frames[frames.length - 1]?.toFixed(2)} ms`)
  console.log(`掉帧(>33.4ms): ${over} (${((over / frames.length) * 100).toFixed(2)}%)`)

  await page.close()
  return { keyP50: pct(keys, 0.5), keyP95: pct(keys, 0.95), frameP95: pct(frames, 0.95), overPct: (over / frames.length) * 100 }
}

const browser = await chromium.launch({
  headless: true,
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
})
const ctx = await browser.newContext({ viewport: { width: 1440, height: 960 } })

const doc = await api('/documents', 'POST', {
  title: '协同延迟-长文档',
  projectId: PROJECT_ID,
  data: { type: 'doc', html: PARAS, schemaVersion: 1 },
})
console.log('文档 id:', doc.id, '字符数:', PARAS.length)

const off = await run(ctx, doc.id, '协同关闭', false)
const on = await run(ctx, doc.id, '协同开启（单客户端）', true)

console.log('\n=== 汇总 ===')
console.log(`协同关闭：击键 P50 ${off.keyP50.toFixed(1)} / P95 ${off.keyP95.toFixed(1)} ms，掉帧 ${off.overPct.toFixed(2)}%`)
console.log(`协同开启：击键 P50 ${on.keyP50.toFixed(1)} / P95 ${on.keyP95.toFixed(1)} ms，掉帧 ${on.overPct.toFixed(2)}%`)
console.log(`协同开启相对关闭的 P95 放大: ${(on.keyP95 / off.keyP95).toFixed(2)}x`)

await browser.close()
