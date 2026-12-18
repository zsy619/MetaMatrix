/**
 * PDF 表格分页 e2e：验证导出 PDF 时表格行不会被页边界拦腰切开。
 *
 * 前置：vite dev 跑在 RTE_WEB_URL（默认 http://127.0.0.1:5173）。
 * 断言：真实布局下量出的表格行区间 + 真实分页规划，
 * 每个页边界都不落在任何一行数据内部。
 */
import pw from 'playwright-core'

const { chromium } = pw
const chrome =
  process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const web = process.env.RTE_WEB_URL || 'http://127.0.0.1:5173'

const browser = await chromium.launch({
  executablePath: chrome,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
})
const page = await browser.newPage({ viewport: { width: 1200, height: 900 } })
const errors = []
page.on('pageerror', (err) => errors.push(String(err)))

await page.goto(`${web}/pdf-table-preview.html`, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => window.__RTE_PREVIEW_READY__ === true, null, { timeout: 60000 })
const result = await page.evaluate(() => window.__PDF_TABLE_RESULT__)

let ok = true
const fail = (msg) => {
  ok = false
  console.log(`FAIL ${msg}`)
}
const pass = (msg) => console.log(`PASS ${msg}`)

if (!result || result.rowCount < 3) fail(`表格行区间数量异常：${result?.rowCount}`)
else pass(`量出表格数据行 ${result.rowCount} 行`)

if (!result || result.splitRows.length > 0) {
  fail(`有 ${result?.splitRows?.length} 个页边界落在表格行内部：${result?.splitRows?.join(',')}`)
} else {
  pass(`页边界 ${result.boundaries.length - 2} 个内部边界，均未切断表格行`)
}

if (!result || !result.controlSplitRows || result.controlSplitRows.length === 0) {
  fail('对照组：修复前也切不断行，说明这个用例没覆盖到切行场景')
} else {
  pass(`对照组（未避让表格行）有 ${result.controlSplitRows.length} 个边界切断表格行，场景有效`)
}

if (errors.length) fail(`页面报错：${errors.join(' | ')}`)

await browser.close()
process.exit(ok ? 0 : 1)
