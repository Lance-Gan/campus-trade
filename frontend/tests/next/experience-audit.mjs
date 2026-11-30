// A real, isolated Next-edge audit. Run from any directory with Node and the locked frontend install.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { cp, mkdir, mkdtemp, readFile, readdir, rename, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'
import { firstUse, stress, vitals } from './experience-measurements.mjs'
import { prepare } from './experience-fixture.mjs'
import { routes } from './experience-surfaces.mjs'
import { states } from './experience-states.mjs'
import { accessibility } from './experience-accessibility.mjs'
import { recordings } from './experience-interactions.mjs'

const [phase, ...requested] = process.argv.slice(2)
assert(['before', 'candidate', 'after', 'final'].includes(phase), 'Choose before, candidate, after or final')
const origin = 'http://127.0.0.1:25173'
const local = await mkdtemp(join(tmpdir(), 'ctnext-experience-' + phase + '-'))
const evidenceRoot = fileURLToPath(new URL('../../../docs/evidence/t12-5/', import.meta.url))
const evidence = phase === 'candidate' ? local : phase === 'final' ? join(local, 'reviewed') : join(evidenceRoot,phase)
const controlScript = fileURLToPath(new URL('./run-proof-control.py', import.meta.url))
const runId = randomUUID()
const authenticated = new Map()
const sizes = {
  desktop: { width: 1440, height: 900 },
  laptop: { width: 1280, height: 720 },
  tablet: { width: 768, height: 1024 },
  mobile: { width: 390, height: 844 },
  narrow: { width: 320, height: 740 },
}

function runProof(operation) {
  return JSON.parse(execFileSync('python3', ['-B', controlScript, operation, runId], { encoding: 'utf8', timeout: 30_000 }))
}

async function get(request, pathname) {
  const response = await request.get('/api/v2' + pathname, { maxRedirects: 0, timeout: 10_000 })
  assert(response.ok(), pathname + ' returned HTTP ' + response.status())
  return response.json()
}

async function fingerprint() {
  const html = await fetch(origin, { redirect: 'error' }).then(r => r.text())
  const sources = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+\.(?:js|css))"/g)].map(m => m[1]).sort()
  assert(sources.length > 0, 'Expected a compiled Next edge')
  const hash = createHash('sha256')
  for (const source of sources) {
    const response = await fetch(origin + source, { redirect: 'error' })
    assert(response.ok)
    hash.update(source).update(new Uint8Array(await response.arrayBuffer()))
  }
  return { assets: sources, sha256: hash.digest('hex') }
}

async function authenticate(context, role) {
  const session = await get(context.request, '/session')
  assert(session.demoEnabled && session.viewer === null)
  if (role === 'guest') return
  const response = await context.request.post('/api/v2/session/demo', {
    headers: { Origin: origin, 'X-CSRF-Token': session.csrfToken }, data: { role }, maxRedirects: 0,
  })
  assert(response.ok(), 'Demo login for ' + role + ' returned HTTP ' + response.status())
  const { viewer } = await get(context.request, '/session')
  assert(viewer?.demo && !!viewer.staff === (role === 'moderator'))
}

async function contextFor(browser, role, size, extra = {}) {
  const touch = ['mobile', 'narrow', 'tablet'].includes(size)
  const cached = authenticated.get(role)
  const context = await browser.newContext({
    baseURL: origin, viewport: sizes[size], locale: 'en-AU', timezoneId: 'Australia/Melbourne',
    isMobile: touch, hasTouch: touch, deviceScaleFactor: 1, storageState:cached?.state, ...extra,
  })
  context.setDefaultTimeout(8000)
  try {
    if (cached) {
      const session = await get(context.request, '/session')
      assert(session.demoEnabled && session.viewer?.demo && session.viewer.id === cached.id,
        'Cached synthetic role is no longer authorised')
    } else {
      await authenticate(context, role)
      if (role !== 'guest') authenticated.set(role, {
        id:(await get(context.request, '/session')).viewer.id, state:await context.storageState(),
      })
    }
    return context
  } catch (error) { await context.close(); throw error }
}

async function open(page, path) {
  await page.goto(path, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => {
    const head = document.querySelector('main h1')
    return head && !/Opening CampusTrade|Refreshing access/.test(head.textContent)
  })
  await page.waitForLoadState('networkidle')
  await page.evaluate(() => document.fonts.ready)
}

async function capture(page, name, directory = evidence) {
  const path = join(directory, name + '.jpg')
  await page.screenshot({ path, type: 'jpeg', quality: 80, animations: 'disabled' })
  return path
}

async function overview(browser) {
  const observations = []
  for (const size of ['desktop', 'mobile', 'laptop', 'tablet', 'narrow']) {
    const context = await contextFor(browser, 'guest', size)
    try {
      const page = await context.newPage()
      await open(page, '/')
      await page.locator('main a[href^="/listings/"]').first().waitFor()
      const report = await page.evaluate(() => {
        const cards = [...document.querySelectorAll('main article')].map(card => ({
          title: card.querySelector('h2,h3')?.textContent,
          top: Math.round(card.getBoundingClientRect().top),
          titleTop: Math.round(card.querySelector('h2,h3')?.getBoundingClientRect().top ?? -1),
        }))
        return { title: document.title, overflow: document.documentElement.scrollWidth > innerWidth,
          h1: document.querySelector('main h1').textContent, cards,
          buttons: document.querySelectorAll('main button').length,
          resultCount: document.querySelector('.listings-section [role=status]')?.textContent }
      })
      const path = await capture(page, 'explore-' + size, evidence)
      console.log(JSON.stringify({ size, path, ...report, cards: report.cards.slice(0, 2) }))
      observations.push({ size, ...sizes[size], heading:report.h1, resultCount:report.resultCount, overflow:report.overflow,
        firstCardTop:report.cards[0]?.top, firstTitleTop:report.cards[0]?.titleTop, mainButtons:report.buttons })
    } finally { await context.close() }
  }
  await writeFile(join(evidence,'overview.json'), JSON.stringify(observations,null,2) + '\n')
}

const checks = { overview, journey: browser => firstUse({ browser, contextFor, open, local, evidence }),
  vitals: browser => vitals({ browser, contextFor, open, evidence }),
  stress: browser => stress({ browser, contextFor, open, evidence }),
  routes: browser => routes({ browser, contextFor, open, capture, local, evidence }),
  states: browser => states({ browser, contextFor, open, capture, local, evidence }),
  axe: browser => accessibility({ browser, contextFor, open, local, evidence }),
  'radar-semantics': browser => accessibility({ browser, contextFor, open, local, evidence, onlyRadar:true }),
  recordings: browser => recordings({ browser, contextFor, get, open, local, evidence }),
  prepare: browser => prepare({ browser, contextFor, get, origin }) }
const finalSuite = ['vitals','stress','overview','journey','axe','routes','states','recordings']
assert(phase !== 'final' || !requested.length, 'The final publication runs the complete audit')
const selected = phase === 'final' ? finalSuite : requested.length ? requested : ['overview']
for (const check of selected) assert(Object.hasOwn(checks, check), 'Unknown audit check ' + check)
await mkdir(evidence, { recursive: true })
console.log('Full local artifacts: ' + local)
const proof = runProof('create')
let browser
try {
  browser = await chromium.launch()
  const verification = await contextFor(browser, 'guest', 'desktop')
  try {
    const [health, communities] = await Promise.all([get(verification.request, '/health'), get(verification.request, '/communities')])
    assert.equal(health.service, 'campustrade-next')
    assert.equal(health.status, 'ready')
    assert(communities.some(row => row.id === proof.id && row.kind === 'local_association' && row.demo && row.name === proof.name))
  } finally { await verification.close() }
  const build = await fingerprint()
  const buildPath = join(evidence, 'build.json')
  const current = await readFile(buildPath, 'utf8').catch(error => error.code === 'ENOENT' ? null : Promise.reject(error))
  const metadata = { ...build, chromium: browser.version() }
  if (current) assert.deepEqual(JSON.parse(current), metadata, 'Compiled edge or Chromium differs from this capture')
  else await writeFile(buildPath, JSON.stringify(metadata, null, 2) + '\n', { flag: 'wx' })
  for (const check of selected) {
    try { await checks[check](browser) }
    catch (error) { console.error(check + ' failed:', error); process.exitCode = 1 }
    assert.deepEqual(await fingerprint(), build, 'The edge changed during ' + check)
  }
  if (phase === 'final' && !process.exitCode) {
    const matrix = JSON.parse(await readFile(join(evidence,'routes.json'),'utf8'))
    assert(matrix.every(row => !row.error && row.overflowPx <= 1), 'Inspect remaining document overflow before publication')
    const result = JSON.parse(await readFile(join(evidence,'states.json'),'utf8'))
    assert(Object.values(result.keyboard).every(row => row.filterFocusRestored && row.menuFocusRestored !== false))
    assert(Object.values(result.contrastAndTargets).every(row => !row.lowContrast.length))
    const destination = join(evidenceRoot,'after')
    const stage = await mkdtemp(join(evidenceRoot,'.after-reviewed-'))
    // Preserve other evidence owners' files and replace reviewed outputs as one directory.
    const previous = await readdir(destination).catch(e => e.code === 'ENOENT' ? null : Promise.reject(e))
    if (previous) await cp(destination,stage,{recursive:true})
    await cp(evidence,stage,{recursive:true})
    const backup = join(evidenceRoot,'.after-previous-' + runId)
    if (previous) await rename(destination,backup)
    try { await rename(stage,destination) }
    catch (error) { if (previous) await rename(backup,destination); throw error }
    if (previous) {
      try { await rename(backup,join(local,'previous-after')) }
      catch (error) {
        if (error.code !== 'EXDEV') throw error
        console.log('Prior reviewed files retained on their original filesystem: ' + backup)
      }
    }
  }
} finally {
  try { await browser?.close() } finally { runProof('delete') }
}
