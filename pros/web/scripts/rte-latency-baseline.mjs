// 探针自身的开销基线：同样的探针挂在普通 textarea 上，
// 测出「与编辑器无关」的那部分延迟，报告时必须扣掉。
import { chromium } from 'playwright-core'

const browser = await chromium.launch({
  headless: true,
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
})
const page = await browser.newPage()
await page.setContent('<textarea id="t" style="width:600px;height:300px"></textarea>')
await page.evaluate(() => {
  window.__rteProbe = { samples: [], recording: false }
  let pending = null
  function settle(start) {
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        setTimeout(() => {
          const dt = performance.now() - start
          if (window.__rteProbe.recording) window.__rteProbe.samples.push(dt)
          pending = null
        }, 0)
      }),
    )
  }
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key.length !== 1) return
      if (pending !== null) return
      pending = true
      settle(performance.now())
    },
    true,
  )
  document.getElementById('t').focus()
})
await page.evaluate(() => {
  window.__rteProbe.recording = true
})
for (let i = 0; i < 40; i += 1) await page.keyboard.type('abcdefghij', { delay: 60 })
await page.waitForTimeout(1000)
const s = await page.evaluate(() => window.__rteProbe.samples.slice())
s.sort((a, b) => a - b)
const pct = (p) => s[Math.min(s.length - 1, Math.floor(s.length * p))]
console.log('探针开销基线（普通 textarea）：')
console.log(`  样本数 ${s.length}  平均 ${(s.reduce((a, b) => a + b, 0) / s.length).toFixed(1)} ms  P50 ${pct(0.5).toFixed(1)}  P95 ${pct(0.95).toFixed(1)}  最大 ${s[s.length - 1].toFixed(1)}`)
await browser.close()
