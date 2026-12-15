// 懒加载验证脚本：用 Playwright 直接驱动编辑器，测量 katex / 代码高亮的按需加载行为。
// 运行：node scripts/rte-lazy-load-verify.mjs
import { chromium } from 'playwright-core'
import { readFileSync, writeFileSync } from 'node:fs'

const BASE = 'http://localhost:5173'
const API = 'http://localhost:3000'
const token = readFileSync('/tmp/tok-lazy.txt', 'utf8').trim()
const PROJECT_ID = '3f030ea3-61a5-4156-9b77-a9ca1d29d107'

const log = (...args) => console.log(...args)

async function api(path, method = 'GET', body) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
  return res.json()
}

/** 造两个文档：① 纯文字 ② 带 JavaScript 代码块 */
async function makeDocs() {
  const plain = await api('/documents', 'POST', {
    title: '懒加载验证-纯文字',
    projectId: PROJECT_ID,
    data: { type: 'doc', html: '<p>懒加载验证正文</p>', schemaVersion: 1 },
  })
  const withCode = await api('/documents', 'POST', {
    title: '懒加载验证-代码块',
    projectId: PROJECT_ID,
    data: {
      type: 'doc',
      html:
        '<p>代码块文档</p><pre><code class="language-javascript">const total = 1 + 2\nfunction greet(name) { return `hi ${name}` }</code></pre>',
      schemaVersion: 1,
    },
  })
  return { plain, withCode }
}

async function main() {
  const browser = await chromium.launch({
    headless: true,
    executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  })
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 960 } })
  const page = await ctx.newPage()

  const errors = []
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))

  await page.addInitScript((t) => {
    window.localStorage.setItem('metamatrix:auth:token', t)
    window.localStorage.setItem('metamatrix:launch-skip', '1')
  }, token)

  const docs = await makeDocs()
  log('文档已创建:', JSON.stringify({ plain: docs.plain?.id, withCode: docs.withCode?.id }))

  const resources = () =>
    page.evaluate(() =>
      performance
        .getEntriesByType('resource')
        .map((e) => e.name)
        .filter((n) => /katex|highlight\.js|languages/.test(n)),
    )

  const openDoc = async (id) => {
    await page.goto(`${BASE}/projects/${PROJECT_ID}/knowledge/docs/${id}`, { waitUntil: 'networkidle' })
    await page.waitForSelector('.ProseMirror', { timeout: 20000 })
    await page.waitForTimeout(2500)
  }

  // ---------- 任务 1：纯文字文档，不该下载 katex ----------
  const plainId = docs.plain?.id
  log('\n=== 任务 1：打开纯文字文档 ===')
  await openDoc(plainId)
  const res1 = await resources()
  log('katex / highlight.js 资源:', JSON.stringify(res1, null, 1))
  log('结论 katex 未下载:', !res1.some((n) => /katex/.test(n)))
  log('结论 无语言包下载:', !res1.some((n) => /languages/.test(n)))
  await page.screenshot({ path: '/tmp/lazy-1-plain.png' })

  // ---------- 任务 2：插入公式 ----------
  log('\n=== 任务 2：插入公式 ===')
  const editor = await page.$('.ProseMirror')
  await editor.click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('/')
  await page.waitForTimeout(700)
  await page.keyboard.type('公式')
  await page.waitForTimeout(900)
  await page.screenshot({ path: '/tmp/lazy-2-slash.png' })
  await page.keyboard.press('Enter')
  await page.waitForTimeout(1500)
  await page.screenshot({ path: '/tmp/lazy-3-dialog.png' })

  const texBox = await page.$('.rte-formula-tex')
  log('找到公式输入框:', !!texBox)
  if (texBox) {
    await texBox.fill('E=mc^2')
    await page.waitForTimeout(2500)
    const preview = await page.evaluate(() => {
      const el = document.querySelector('.rte-formula-preview')
      if (!el) return null
      return {
        hasKatexClass: !!el.querySelector('.katex'),
        rect: el.getBoundingClientRect().toJSON(),
        htmlHead: el.innerHTML.slice(0, 160),
      }
    })
    log('公式面板预览:', JSON.stringify(preview, null, 1))
    await page.screenshot({ path: '/tmp/lazy-4-preview.png' })

    // 点「插入」确认
    const btns = await page.$$('.rte-formula-dialog button')
    let inserted = false
    for (const b of btns) {
      const t = (await b.innerText().catch(() => '')).trim()
      if (t === '插入' || t === '确定' || t === '确认') {
        await b.click()
        inserted = true
        break
      }
    }
    log('点了确认按钮:', inserted)
    await page.waitForTimeout(2500)
  }
  await page.screenshot({ path: '/tmp/lazy-5-inserted.png' })

  const res2 = await resources()
  log('插入公式后 katex 资源:', JSON.stringify(res2.filter((n) => /katex/.test(n)), null, 1))
  log('结论 katex 已按需下载:', res2.some((n) => /katex/.test(n)))

  const mathInfo = await page.evaluate(() => {
    const els = [...document.querySelectorAll('.rte-math')]
    return els.map((el) => ({
      type: el.getAttribute('data-type'),
      hasKatexClass: !!el.querySelector('.katex'),
      text: (el.textContent || '').slice(0, 40),
      rect: el.getBoundingClientRect().toJSON(),
    }))
  })
  log('正文公式节点:', JSON.stringify(mathInfo, null, 1))

  // ---------- 任务 3：带代码块的文档 ----------
  log('\n=== 任务 3：打开带 JavaScript 代码块的文档 ===')
  const codeId = docs.withCode?.id
  await openDoc(codeId)
  const res3 = await resources()
  log('语言包资源:', JSON.stringify(res3.filter((n) => /languages|highlight/.test(n)), null, 1))
  log('结论 代码块文档下载了语言包:', res3.some((n) => /languages/.test(n)))

  const hljs = await page.evaluate(() => {
    const hits = [...document.querySelectorAll('[class*="hljs-"]')]
    return {
      count: hits.length,
      sample: hits.slice(0, 6).map((e) => ({ cls: e.className, text: (e.textContent || '').slice(0, 30) })),
      codeText: (document.querySelector('pre code')?.textContent || '').slice(0, 120),
    }
  })
  log('高亮命中:', JSON.stringify(hljs, null, 1))
  await page.screenshot({ path: '/tmp/lazy-6-code.png' })

  // ---------- 任务 4：纯文字文档二次确认 ----------
  log('\n=== 任务 4：新开页面打开纯文字文档，确认无语言包 ===')
  const page2 = await ctx.newPage()
  await page2.addInitScript((t) => {
    window.localStorage.setItem('metamatrix:auth:token', t)
    window.localStorage.setItem('metamatrix:launch-skip', '1')
  }, token)
  await page2.goto(`${BASE}/projects/${PROJECT_ID}/knowledge/docs/${plainId}`, { waitUntil: 'networkidle' })
  await page2.waitForSelector('.ProseMirror', { timeout: 20000 })
  await page2.waitForTimeout(2500)
  const res4 = await page2.evaluate(() =>
    performance
      .getEntriesByType('resource')
      .map((e) => e.name)
      .filter((n) => /katex|highlight\.js|languages/.test(n)),
  )
  log('纯文字文档资源:', JSON.stringify(res4, null, 1))
  log('结论 无语言包:', !res4.some((n) => /languages/.test(n)))

  log('\n=== 控制台错误 ===')
  log(errors.length ? errors.slice(0, 10).join('\n') : '（无）')

  writeFileSync('/tmp/lazy-verify-result.json', JSON.stringify({ res1, res2, res3, res4, mathInfo, hljs, errors }, null, 2))
  await browser.close()
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
