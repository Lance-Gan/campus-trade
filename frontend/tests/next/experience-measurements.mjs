import assert from 'node:assert/strict'
import { join } from 'node:path'
import { writeFile } from 'node:fs/promises'

function observeVitals() {
  const metrics = window.experienceVitals = { lcp: 0, cls: 0, longTasks: [], events: [] }
  new PerformanceObserver(list => {
    for (const entry of list.getEntries()) metrics.lcp = Math.round(entry.startTime)
  }).observe({ type: 'largest-contentful-paint', buffered: true })
  let first = 0, last = 0, sum = 0
  new PerformanceObserver(list => {
    for (const entry of list.getEntries()) {
      if (entry.hadRecentInput) continue
      if (entry.startTime - last >= 1000 || entry.startTime - first >= 5000) {
        first = entry.startTime
        sum = 0
      }
      last = entry.startTime
      sum += entry.value
      metrics.cls = Math.max(metrics.cls, sum)
    }
  }).observe({ type: 'layout-shift', buffered: true })
  new PerformanceObserver(list => {
    metrics.longTasks.push(...list.getEntries().map(entry => Math.round(entry.duration)))
  }).observe({ type: 'longtask', buffered: true })
  new PerformanceObserver(list => {
    metrics.events.push(...list.getEntries().filter(entry => entry.interactionId).map(entry => entry.duration))
  }).observe({ type: 'event', durationThreshold: 16, buffered: true })
}

export async function firstUse({ browser, contextFor, open, local, evidence }) {
  const context = await contextFor(browser, 'guest', 'mobile', {
    recordVideo: { dir: local, size: { width: 390, height: 844 } },
  })
  const page = await context.newPage()
  const video = page.video()
  const start = performance.now()
  const steps = []
  const mark = action => steps.push({ action, elapsedMs: Math.round(performance.now() - start) })
  const waitUntil = ms => new Promise(resolve => setTimeout(resolve, Math.max(0, ms - (performance.now() - start))))
  try {
    await open(page, '/')
    const title = 'Forest green city bicycle'
    await page.locator('main a[href^="/listings/"]').first().waitFor()
    mark('Public results available')
    await waitUntil(2500)
    await page.getByRole('textbox', { name: 'Search listings' }).fill('bicycle')
    await page.getByRole('button', { name: 'Search', exact: true }).click()
    const bike = page.getByRole('link', { name: title, exact: true })
    await bike.waitFor()
    await bike.scrollIntoViewIfNeeded()
    mark('Search shows the seeded bicycle')
    await waitUntil(6000)
    await bike.click()
    await page.getByRole('heading', { name: title, exact: true, level: 1 }).waitFor()
    mark('Public product detail available')
    await waitUntil(9000)
    const preview = page.locator('main a[href*="/demo-room"]')
    await preview.scrollIntoViewIfNeeded()
    await waitUntil(11500)
    await preview.click()
    await page.getByRole('heading', { name: 'Deal Room preview' }).waitFor()
    mark('Guest sees the read-only Deal Room preview')
    await waitUntil(14500)
    assert(steps.at(-1).elapsedMs <= 20_000, 'Guest journey exceeded the 20 s first-use target')
  } finally { await context.close() }
  await video.saveAs(join(evidence, 'first-use-mobile.webm'))
  await writeFile(join(evidence, 'first-use.json'), JSON.stringify({ viewport: '390×844', steps }, null, 2) + '\n')
  console.log(JSON.stringify(steps))
}

async function coldRun(page) {
  await page.waitForFunction(() => {
    const img = document.querySelector('main article img')
    return img?.complete && img.naturalWidth > 0 && window.experienceVitals.lcp > 0
  })
  const cold = await page.evaluate(() => {
    const resources = performance.getEntriesByType('resource').filter(entry => new URL(entry.name).origin === location.origin)
    const bytes = type => resources.filter(entry => type(entry)).reduce((sum, entry) => sum + entry.encodedBodySize, 0)
    const tasks = window.experienceVitals.longTasks
    return {
      lcpMs: window.experienceVitals.lcp, cls: +window.experienceVitals.cls.toFixed(4),
      longTaskCount: tasks.length, longestTaskMs: Math.max(0, ...tasks),
      requests: resources.length, jsBytes: bytes(entry => new URL(entry.name).pathname.endsWith('.js')),
      cssBytes: bytes(entry => new URL(entry.name).pathname.endsWith('.css')),
      imageBytes: bytes(entry => entry.initiatorType === 'img'), totalResourceBytes: bytes(() => true),
      loadedImages: [...document.querySelectorAll('main article img')].filter(img => img.complete && img.naturalWidth).length,
      resultText: document.querySelector('.listings-section [role=status]')?.textContent,
    }
  })
  await page.evaluate(() => {
    document.addEventListener('pointerdown', () => { window.experienceInputStart = performance.now() }, { once: true, capture: true })
  })
  const result = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname === '/api/v2/listings' && url.searchParams.get('category') === 'electronics' && response.ok()
  })
  await page.getByRole('button', { name: 'Electronics', exact: true }).click()
  const { total } = await (await result).json()
  await page.waitForFunction(count => {
    const text = document.querySelector('.listings-section [role=status]')?.textContent
    return text?.match(/[\d,]+/)?.[0]?.replaceAll(',', '') === String(count)
  }, total)
  const interaction = await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => {
    resolve({ categoryToResultsMs: Math.round(performance.now() - window.experienceInputStart),
      longestObservedEventMs: Math.max(0, ...window.experienceVitals.events) })
  }))))
  return { ...cold, ...interaction }
}

async function heap(page, context) {
  const client = await context.newCDPSession(page)
  try {
    const sample = async () => {
      await client.send('HeapProfiler.collectGarbage')
      const [heap, dom] = await Promise.all([client.send('Runtime.getHeapUsage'), client.send('Memory.getDOMCounters')])
      return { usedBytes: heap.usedSize, domNodes: dom.nodes, listeners: dom.jsEventListeners }
    }
    const all = page.getByRole('button', { name: 'All items', exact: true })
    const category = page.getByRole('button', { name: 'Electronics', exact: true })
    const settled = () => page.waitForFunction(() => !!document.querySelector('main article a[href^="/listings/"]') &&
      !document.querySelector('main [aria-busy="true"]'))
    const cycle = async () => {
      await category.click()
      await settled()
      await all.click()
      await settled()
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
    }
    await all.click()
    await cycle()
    const start = await sample()
    for (let i = 0; i < 10; i++) await cycle()
    return { cycles: 10, afterWarmup: start, afterCycles: await sample() }
  } finally { await client.detach() }
}

export async function vitals({ browser, contextFor, open, evidence }) {
  const result = {}
  for (const size of ['desktop', 'mobile']) {
    const runs = []
    let retention
    for (let i = 0; i < 5; i++) {
      const context = await contextFor(browser, 'guest', size)
      try {
        await context.addInitScript(observeVitals)
        const page = await context.newPage()
        await open(page, '/')
        runs.push(await coldRun(page))
        if (i === 4) retention = await heap(page, context)
      } finally { await context.close() }
    }
    result[size] = { runs, retainedHeap: retention }
    console.log(size + ' ' + JSON.stringify({ lcp: runs.map(r => r.lcpMs), cls: runs.map(r => r.cls),
      interaction: runs.map(r => r.categoryToResultsMs), retainedHeap: retention }))
  }
  await writeFile(join(evidence, 'vitals.json'), JSON.stringify(result, null, 2) + '\n')
}

export async function stress({ browser, contextFor, open, evidence }) {
  const context = await contextFor(browser, 'guest', 'mobile')
  try {
    await context.addInitScript(observeVitals)
    const page = await context.newPage()
    const devtools = await context.newCDPSession(page)
    await devtools.send('Network.enable')
    await devtools.send('Network.emulateNetworkConditions', { offline: false, latency: 150,
      downloadThroughput: 187_500, uploadThroughput: 93_750, connectionType: 'cellular4g' })
    await devtools.send('Emulation.setCPUThrottlingRate', { rate: 4 })
    const title = 'Forest green city bicycle'
    await open(page, '/?q=' + encodeURIComponent(title))
    await page.getByRole('link', { name: title, exact: true }).waitFor()
    await page.waitForFunction(() => window.experienceVitals.lcp > 0 && [...document.querySelectorAll('main article img')]
      .some(img => img.complete && img.naturalWidth))
    const cold = await page.evaluate(() => ({ lcpMs: window.experienceVitals.lcp, cls: window.experienceVitals.cls,
      longTasksMs: [...window.experienceVitals.longTasks], cards: document.querySelectorAll('main article').length }))
    const radar = page.getByRole('button', { name: 'Community Radar', exact: true })
    await radar.scrollIntoViewIfNeeded()
    await page.evaluate(() => document.addEventListener('pointerdown', () => { window.experienceMapStart = performance.now() },
      { capture: true, once: true }))
    await radar.click()
    await page.locator('.radar-map[data-ready=true]').waitFor({ timeout: 45_000 })
    const map = await page.evaluate(() => ({
      clickToMapReadyMs: Math.round(performance.now() - window.experienceMapStart),
      totalLongTasksMs: [...window.experienceVitals.longTasks],
      mapPins: document.querySelectorAll('.radar-pin').length,
    }))
    const area = page.getByRole('region', { name:'Community Radar' }).locator('li button').first()
    await area.focus()
    await page.keyboard.press('Enter')
    await page.waitForURL(url => url.searchParams.has('area'))
    const scope = (await area.getAttribute('aria-pressed')) === 'true'
    assert(scope, 'Keyboard selection must reach the area list')
    const result = { network:{ latencyMs:150, downloadBytesPerSec:187500, uploadBytesPerSec:93750 }, cpuSlowdown:4,
      query:title, cold, map:{ ...map, areaKeyboardSelected:scope } }
    await writeFile(join(evidence, 'throttled.json'), JSON.stringify(result, null, 2) + '\n')
    console.log(JSON.stringify(result))
  } finally { await context.close() }
}
