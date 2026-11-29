// Run with node from the existing frontend installation and a local synthetic Next instance.
import { chromium } from '@playwright/test'

const scope = process.argv[2] ?? 'test'
if (!['dev', 'test'].includes(scope)) throw new Error('Choose dev or test')
const origin = 'http://127.0.0.1:' + (scope === 'dev' ? 15173 : 25173)
const health = await fetch(origin + '/api/v2/health').then(response => response.json())
const session = await fetch(origin + '/api/v2/session').then(response => response.json())
if (health.service !== 'campustrade-next' || !session.demoEnabled) throw new Error('Expected local synthetic Next')

const browser = await chromium.launch()
const summaries = []
try {
  for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 720 }]) {
    const runs = []
    for (let run = 0; run < 5; run++) {
      const context = await browser.newContext({ viewport, reducedMotion: 'reduce' })
      try {
        await context.addInitScript(() => {
          window.browseVitals = { lcpMs: 0, cls: 0 }
          new PerformanceObserver(list => {
            for (const entry of list.getEntries()) window.browseVitals.lcpMs = entry.startTime
          }).observe({ type: 'largest-contentful-paint', buffered: true })
          new PerformanceObserver(list => {
            for (const entry of list.getEntries()) {
              if (!entry.hadRecentInput) window.browseVitals.cls += entry.value
            }
          }).observe({ type: 'layout-shift', buffered: true })
        })
        const page = await context.newPage()
        await page.goto(origin)
        const card = page.locator('main .card-grid').first()
        const link = card.getByRole('link').first()
        await link.waitFor()
        await page.waitForFunction(() => {
          const photo = document.querySelector('main .card-grid img')
          return photo && photo.complete && photo.naturalWidth > 0 && window.browseVitals.lcpMs > 0
        })
        await page.evaluate(() => document.fonts.ready)
        await page.waitForLoadState('networkidle')
        const result = await page.evaluate(() => ({ ...window.browseVitals }))
        await link.click()
        await page.getByRole('heading', { level: 1 }).first().waitFor()
        runs.push(result)
      } finally {
        await context.close()
      }
    }
    summaries.push({ viewport, runs })
  }
} finally {
  await browser.close()
}
console.log(JSON.stringify(summaries, null, 2))
if (summaries.some(view => view.runs.some(run => run.lcpMs > 2500 || run.cls > 0.1))) process.exitCode = 1
