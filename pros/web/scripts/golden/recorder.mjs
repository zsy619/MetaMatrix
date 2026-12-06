/**
 * 黄金用例录制器（清单 v6 #91）。
 *
 * 在真实页面上操作一遍，把「点了什么 / 输了什么 / 按了什么键」记成场景 JSON，
 * 再手工补上 assertions，就得到一条可重复执行的回归用例。
 *
 * 用法：
 *   RTE_TOKEN_FILE=/tmp/tok_rte.txt node scripts/golden/recorder.mjs <url> > my.json
 *   # 录完在终端按 Ctrl+C 结束，或等 GOLDEN_RECORD_MS（默认 60s）自动收尾
 */
import pw from 'playwright-core'
import { readFileSync } from 'node:fs'

const { chromium } = pw
const web = process.env.RTE_WEB_URL || 'http://127.0.0.1:5173'
const tokenFile = process.env.RTE_TOKEN_FILE || '/tmp/tok_rte.txt'
let token = ''
try {
  token = readFileSync(tokenFile, 'utf8').trim()
} catch {
  token = ''
}
const target = process.argv[2]
if (!target) {
  console.error('用法：node scripts/golden/recorder.mjs <url>')
  process.exit(2)
}
const recordMs = Number(process.env.GOLDEN_RECORD_MS || 60000)

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || chromium.executablePath(),
  headless: false,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
})
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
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
await page.goto(target, { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(1500)

// 页面内埋点：点击 / 输入 / 按键
await page.evaluate(() => {
  const w = window
  w.__golden = { steps: [], typing: '', typingTimer: null }
  const selectorOf = (el) => {
    if (!el || el.nodeType !== 1) return null
    if (el.id) return `#${CSS.escape(el.id)}`
    const testid = el.getAttribute('data-testid')
    if (testid) return `[data-testid="${testid}"]`
    const tag = el.tagName.toLowerCase()
    const cls = (el.className && typeof el.className === 'string' ? el.className : '')
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((c) => `.${CSS.escape(c)}`)
      .join('')
    return `${tag}${cls}`
  }
  const flushTyping = () => {
    if (!w.__golden.typing) return
    w.__golden.steps.push({ action: 'type', text: w.__golden.typing })
    w.__golden.typing = ''
  }
  document.addEventListener(
    'click',
    (ev) => {
      flushTyping()
      const sel = selectorOf(ev.target)
      if (sel) w.__golden.steps.push({ action: 'click', selector: sel })
    },
    true,
  )
  document.addEventListener(
    'input',
    (ev) => {
      const el = ev.target
      if (!el) return
      const editable = el.isContentEditable || ['INPUT', 'TEXTAREA'].includes(el.tagName)
      if (!editable) return
      const text = el.isContentEditable ? el.textContent || '' : el.value || ''
      w.__golden.typing += el.isContentEditable ? text.slice(-1) : text
      clearTimeout(w.__golden.typingTimer)
      w.__golden.typingTimer = setTimeout(flushTyping, 900)
    },
    true,
  )
  document.addEventListener(
    'keydown',
    (ev) => {
      if (['Meta', 'Control', 'Alt', 'Shift'].includes(ev.key)) return
      const printable = ev.key.length === 1
      if (printable) return
      flushTyping()
      const mod = ev.metaKey ? 'Meta+' : ev.ctrlKey ? 'Control+' : ''
      const shift = ev.shiftKey ? 'Shift+' : ''
      w.__golden.steps.push({ action: 'press', key: `${mod}${shift}${ev.key}` })
    },
    true,
  )
})

console.error(`录制中（${Math.round(recordMs / 1000)}s），在浏览器窗口里操作；到时间自动收尾。`)
await page.waitForTimeout(recordMs)
const steps = await page.evaluate(() => window.__golden.steps)
const scenario = {
  name: process.env.GOLDEN_NAME || '新录制用例',
  url: target.startsWith('http') ? target.replace(/^https?:\/\/[^/]+/, '') : target,
  viewport: { width: 1440, height: 900 },
  setup: ['dismissSplash'],
  steps,
  assertions: [
    // 录制器不知道「什么是对的」，先留一条占位断言，请按用例补齐。
    { type: 'exists', selector: '.ProseMirror' },
  ],
}
process.stdout.write(`${JSON.stringify(scenario, null, 2)}\n`)
await browser.close()
