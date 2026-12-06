/**
 * 视觉回归截图（清单 v6 #92）。
 *
 * 做法：对关键页面在**固定断点**截图，与仓库里的基线图做哈希比对。
 * 基线不在 → 记为 NEW 并写入基线（首次建立基线不算失败）；
 * 基线在但哈希不同 → 记为 DIFF，保存新图到产物目录并让进程以非 0 退出。
 *
 * 为什么用哈希而不是像素 diff：
 *  - 依赖为零（不需要 pngjs / pixelmatch），CI 里只多一个 node 脚本；
 *  - 命中即失败、误报少；要做细粒度比对再叠加像素 diff 也不冲突。
 *
 * 用法：
 *   RTE_TOKEN_FILE=/tmp/tok_rte.txt node scripts/visual/visual-regression.mjs          # 比对
 *   RTE_TOKEN_FILE=/tmp/tok_rte.txt node scripts/visual/visual-regression.mjs --update # 刷新基线
 */
import pw from 'playwright-core'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const { chromium } = pw
const here = path.dirname(fileURLToPath(import.meta.url))
const baselineDir = path.join(here, 'baselines')
const outDir = process.env.VISUAL_OUT_DIR || '/tmp/visual'
mkdirSync(baselineDir, { recursive: true })
mkdirSync(outDir, { recursive: true })

const web = process.env.RTE_WEB_URL || 'http://127.0.0.1:5173'
const tokenFile = process.env.RTE_TOKEN_FILE || '/tmp/tok_rte.txt'
const projectId = process.env.RTE_PROJECT_ID || 'dc81685b-08e1-43a6-babc-04194025c1fd'
const update = process.argv.includes('--update')

let token = ''
try {
  token = readFileSync(tokenFile, 'utf8').trim()
} catch {
  token = ''
}

const pages = JSON.parse(readFileSync(path.join(here, 'pages.json'), 'utf8'))

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || chromium.executablePath(),
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
})
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
await ctx.addInitScript(
  ([tok, uid]) => {
    localStorage.setItem('metamatrix:auth:token', tok)
    localStorage.setItem(
      'metamatrix:auth:user',
      JSON.stringify({ id: uid, email: 'visual@example.com', name: 'visual' }),
    )
  },
  [token, '8271bb9f-afb3-415d-8b71-c2a9eb4b4861'],
)

const results = []
for (const spec of pages) {
  const page = await ctx.newPage()
  await page.setViewportSize(spec.viewport ?? { width: 1440, height: 900 })
  const url = spec.url.replace('{projectId}', projectId)
  try {
    await page.goto(new URL(url, web).toString(), { waitUntil: 'domcontentloaded' })
    await page.waitForTimeout(spec.waitMs ?? 1200)
    if (spec.dismissSplash) {
      const skip = page.locator('.splash .skip, .splash button.go').first()
      if (await skip.isVisible().catch(() => false)) {
        await skip.click().catch(() => {})
        await page.waitForTimeout(400)
      }
    }
    if (spec.waitFor) await page.waitForSelector(spec.waitFor, { timeout: 10000 }).catch(() => {})
    // 用 JPEG 而不是 PNG：页面截图以渐变为主，PNG 动辄 500KB，
    // 入库后 diff 很难看；JPEG 质量 82 视觉足够、体积小一个量级。
    const file = path.join(outDir, `${spec.name}.jpg`)
    await page.screenshot({ path: file, type: 'jpeg', quality: 82, fullPage: false })
    const hash = createHash('sha256').update(readFileSync(file)).digest('hex')
    const base = path.join(baselineDir, `${spec.name}@${spec.viewport?.width ?? 1440}x${spec.viewport?.height ?? 900}.jpg`)
    if (!existsSync(base)) {
      copyFileSync(file, base)
      results.push({ name: spec.name, status: 'NEW', file })
    } else {
      const baseHash = createHash('sha256').update(readFileSync(base)).digest('hex')
      if (baseHash === hash) {
        results.push({ name: spec.name, status: 'SAME', file })
      } else if (update) {
        copyFileSync(file, base)
        results.push({ name: spec.name, status: 'UPDATED', file })
      } else {
        results.push({ name: spec.name, status: 'DIFF', file, baseline: base })
      }
    }
  } catch (err) {
    results.push({ name: spec.name, status: 'ERROR', detail: String(err && err.message ? err.message : err).slice(0, 200) })
  } finally {
    await page.close()
  }
}
await browser.close()

let failed = 0
for (const item of results) {
  console.log(`${item.status} ${item.name}${item.detail ? ` — ${item.detail}` : ''}${item.file ? ` — ${item.file}` : ''}`)
  if (item.status === 'DIFF' || item.status === 'ERROR') failed += 1
}
console.log(`\n共 ${results.length} 个页面，差异 ${failed} 个`)
if (failed) {
  writeFileSync(
    path.join(outDir, 'visual-report.json'),
    `${JSON.stringify(results, null, 2)}\n`,
    'utf8',
  )
  process.exit(1)
}
