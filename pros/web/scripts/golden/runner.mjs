/**
 * 编辑器黄金回归用例（清单 v6 #91）。
 *
 * 目标：把「操作一遍 + 断言 DOM」这件事变成可重复执行的用例，
 * 而不是每次靠人肉点一遍、肉眼比一遍。
 *
 * 用例是 JSON（scripts/golden/scenarios/*.json），步骤与断言分离：
 *  - steps：click / clickText / type / press / wait / waitFor / hover / fill / scroll
 *  - assertions：exists / notExists / count / textContains / textEquals / attr / css / inViewport
 *
 * 用法：
 *   RTE_TOKEN_FILE=/tmp/tok_rte.txt node scripts/golden/runner.mjs            # 跑全部
 *   RTE_TOKEN_FILE=/tmp/tok_rte.txt node scripts/golden/runner.mjs rte-basic  # 跑指定用例
 *   node scripts/golden/recorder.mjs <url> > scripts/golden/scenarios/my.json # 录制骨架
 *
 * 约定：
 *  - 用例默认在**临时文档**里跑（setup 里的 createTempDoc），跑完自动删，不污染真实文档；
 *  - url 里的 {documentId} / {projectId} 由环境变量或临时文档替换。
 */
import pw from 'playwright-core'
import { mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const { chromium } = pw
const here = path.dirname(fileURLToPath(import.meta.url))
const scenariosDir = path.join(here, 'scenarios')
const outDir = process.env.GOLDEN_SHOT_DIR || '/tmp/golden'
mkdirSync(outDir, { recursive: true })

const web = process.env.RTE_WEB_URL || 'http://127.0.0.1:5173'
const api = process.env.RTE_API_URL || 'http://127.0.0.1:3000'
const tokenFile = process.env.RTE_TOKEN_FILE || '/tmp/tok_rte.txt'
const token = process.env.RTE_TOKEN || readToken(tokenFile)
const projectId = process.env.RTE_PROJECT_ID || 'dc81685b-08e1-43a6-babc-04194025c1fd'
const spaceId = process.env.RTE_SPACE_ID || 'f91e7a4c-756d-41d1-bdf0-0c0231527b4a'

function readToken(file) {
  try {
    return readFileSync(file, 'utf8').trim()
  } catch {
    return ''
  }
}

if (!token) {
  console.error('缺少 token：请设置 RTE_TOKEN 或 RTE_TOKEN_FILE')
  process.exit(2)
}

const failures = []
const passes = []

function log(level, name, detail) {
  const line = `${level} ${name}${detail ? ` — ${detail}` : ''}`
  console.log(line)
  if (level === 'PASS') passes.push(name)
  else failures.push({ name, detail })
}

/** 建临时文档，返回 { nodeId, documentId }。 */
async function createTempDoc(title) {
  const res = await fetch(`${api}/projects/${projectId}/knowledge/nodes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ title, spaceId, createDoc: true }),
  })
  if (!res.ok) throw new Error(`建临时文档失败：${res.status} ${await res.text()}`)
  const data = await res.json()
  return { nodeId: data.id, documentId: data.documentId }
}

async function deleteTempDoc(nodeId, documentId) {
  for (const url of [
    `${api}/projects/${projectId}/knowledge/nodes/${nodeId}`,
    `${api}/documents/${documentId}`,
  ]) {
    try {
      await fetch(url, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } })
    } catch {
      /* 清理失败不影响用例结论 */
    }
  }
}

/** 跑一步动作。 */
async function runStep(page, step) {
  switch (step.action) {
    case 'click':
      await page.click(step.selector, { timeout: step.timeout ?? 8000 })
      return
    case 'clickText':
      await page.getByText(step.text, { exact: step.exact ?? false }).first().click({ timeout: step.timeout ?? 8000 })
      return
    case 'type':
      await page.keyboard.type(step.text, { delay: step.delay ?? 20 })
      return
    case 'fill':
      await page.fill(step.selector, step.text ?? '', { timeout: step.timeout ?? 8000 })
      return
    case 'press':
      await page.keyboard.press(step.key)
      return
    case 'hover':
      await page.hover(step.selector, { timeout: step.timeout ?? 8000 })
      return
    case 'wait':
      await page.waitForTimeout(step.ms ?? 200)
      return
    case 'waitFor':
      await page.waitForSelector(step.selector, { timeout: step.timeout ?? 8000, state: step.state ?? 'visible' })
      return
    case 'scroll':
      await page.evaluate((sel) => {
        document.querySelector(sel)?.scrollIntoView({ block: 'center' })
      }, step.selector)
      return
    default:
      throw new Error(`未知动作：${step.action}`)
  }
}

/** 执行一条断言，返回 { ok, detail }。 */
async function runAssertion(page, assertion) {
  switch (assertion.type) {
    case 'exists': {
      const count = await page.locator(assertion.selector).count()
      return { ok: count > 0, detail: `count=${count}` }
    }
    case 'notExists': {
      const count = await page.locator(assertion.selector).count()
      return { ok: count === 0, detail: `count=${count}` }
    }
    case 'count': {
      const count = await page.locator(assertion.selector).count()
      return { ok: count === assertion.equals, detail: `count=${count} 期望=${assertion.equals}` }
    }
    case 'textContains': {
      const text = (await page.locator(assertion.selector).first().innerText().catch(() => '')) ?? ''
      return { ok: text.includes(assertion.text), detail: `实际="${text.slice(0, 80)}"` }
    }
    case 'textEquals': {
      const text = ((await page.locator(assertion.selector).first().innerText().catch(() => '')) ?? '').trim()
      return { ok: text === assertion.text, detail: `实际="${text.slice(0, 80)}"` }
    }
    case 'attr': {
      const value = await page.locator(assertion.selector).first().getAttribute(assertion.name)
      return { ok: value === assertion.equals, detail: `${assertion.name}=${value}` }
    }
    case 'css': {
      const value = await page
        .locator(assertion.selector)
        .first()
        .evaluate((el, prop) => getComputedStyle(el).getPropertyValue(prop), assertion.property)
        .catch(() => '')
      return { ok: String(value).includes(assertion.includes), detail: `${assertion.property}=${value}` }
    }
    case 'inViewport': {
      const box = await page.locator(assertion.selector).first().boundingBox()
      const vp = page.viewportSize()
      const ok = !!box && box.x >= -1 && box.y >= -1 && box.x + box.width <= vp.width + 1 && box.y + box.height <= vp.height + 1
      return { ok, detail: JSON.stringify(box) }
    }
    default:
      return { ok: false, detail: `未知断言：${assertion.type}` }
  }
}

async function dismissSplash(page) {
  const skip = page.locator('.splash .skip, .splash button.go').first()
  if (await skip.isVisible().catch(() => false)) {
    await skip.click().catch(() => {})
    await page.waitForTimeout(400)
  }
}

async function runScenario(browser, scenario) {
  const viewport = scenario.viewport ?? { width: 1440, height: 900 }
  const ctx = await browser.newContext({ viewport })
  await ctx.addInitScript(
    ([tok, uid]) => {
      localStorage.setItem('metamatrix:auth:token', tok)
      localStorage.setItem(
        'metamatrix:auth:user',
        JSON.stringify({ id: uid, email: 'golden@example.com', name: 'golden' }),
      )
    },
    [token, '8271bb9f-afb3-415d-8b71-c2a9eb4b4861'],
  )
  const page = await ctx.newPage()
  const pageErrors = []
  page.on('pageerror', (err) => pageErrors.push(String(err)))

  let temp = null
  try {
    const setup = scenario.setup ?? []
    if (setup.includes('createTempDoc')) {
      temp = await createTempDoc(scenario.tempTitle || `ZZ黄金用例-${Date.now()}`)
    }
    const url = (scenario.url ?? '/')
      .replace('{documentId}', temp?.documentId ?? '')
      .replace('{nodeId}', temp?.nodeId ?? '')
      .replace('{projectId}', projectId)
    await page.goto(new URL(url, web).toString(), { waitUntil: 'domcontentloaded' })
    await page.waitForTimeout(1500)
    if (setup.includes('dismissSplash')) await dismissSplash(page)

    for (const step of scenario.steps ?? []) {
      await runStep(page, step)
    }
    for (const assertion of scenario.assertions ?? []) {
      const result = await runAssertion(page, assertion)
      const label = `${scenario.name} · ${assertion.type} ${assertion.selector ?? assertion.text ?? ''}`
      if (result.ok) log('PASS', label, result.detail)
      else log('FAIL', label, result.detail)
    }
    if (pageErrors.length) log('FAIL', `${scenario.name} · 页面异常`, pageErrors[0].slice(0, 160))
    const shot = path.join(outDir, `${scenario.name.replace(/[^\w一-龥-]+/g, '_')}.png`)
    await page.screenshot({ path: shot })
    console.log(`SHOT ${shot}`)
  } catch (err) {
    log('FAIL', `${scenario.name} · 执行`, String(err && err.message ? err.message : err).slice(0, 200))
  } finally {
    if (temp) await deleteTempDoc(temp.nodeId, temp.documentId)
    await ctx.close()
  }
}

const only = process.argv[2]
const files = readdirSync(scenariosDir).filter((f) => f.endsWith('.json'))
const picked = only ? files.filter((f) => f.includes(only)) : files
if (!picked.length) {
  console.error(`没有匹配的用例：${only}`)
  process.exit(2)
}

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || chromium.executablePath(),
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
})

for (const file of picked) {
  const scenario = JSON.parse(readFileSync(path.join(scenariosDir, file), 'utf8'))
  await runScenario(browser, scenario)
}

await browser.close()

console.log(`\n通过 ${passes.length}，失败 ${failures.length}`)
if (failures.length) {
  for (const item of failures) console.log(` - ${item.name}：${item.detail}`)
  process.exit(1)
}
