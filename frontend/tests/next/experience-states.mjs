import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fixture } from './experience-fixture.mjs'

// Sample directly rendered opaque text on solid backgrounds. Exclude images, gradients,
// disabled controls and ancestor opacity, which require separate visual inspection.
function renderedText() {
  const rgb = value => {
    if (!value.startsWith('rgb')) return null
    const channels = value.match(/[\d.]+/g)?.map(Number)
    return channels?.length >= 3 ? channels : null
  }
  const lum = color => {
    const linear = color.slice(0, 3).map(part => {
      const v = part / 255
      return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4
    })
    return .2126 * linear[0] + .7152 * linear[1] + .0722 * linear[2]
  }
  const visible = element => {
    const rect = element.getBoundingClientRect()
    return rect.width && rect.height && rect.top < innerHeight && rect.bottom > 0 && rect.left < innerWidth && rect.right > 0 &&
      getComputedStyle(element).visibility === 'visible' && !element.closest('[aria-hidden=true],[hidden],:disabled')
  }
  const samples = []
  let skipped = 0
  for (const element of document.querySelectorAll('header *,main *,dialog[open] *')) {
    const content = [...element.childNodes].filter(n => n.nodeType === Node.TEXT_NODE).map(n => n.textContent.trim()).filter(Boolean).join(' ')
    if (!content || !visible(element) || element.closest('svg,style,.sr-only')) continue
    const style = getComputedStyle(element)
    const fg = rgb(style.color)
    if (!fg || (fg[3] ?? 1) !== 1) { skipped++; continue }
    let bg = null, excluded = false
    for (let ancestor = element; ancestor; ancestor = ancestor.parentElement) {
      const ancestorStyle = getComputedStyle(ancestor)
      if (ancestorStyle.opacity !== '1' || (!bg && ancestorStyle.backgroundImage !== 'none')) { excluded = true; break }
      if (bg) continue
      const fill = rgb(ancestorStyle.backgroundColor)
      if (!fill || (fill[3] ?? 1) === 0) continue
      if ((fill[3] ?? 1) !== 1) { excluded = true; break }
      bg = fill
    }
    if (excluded) { skipped++; continue }
    const pair = [lum(fg), lum(bg ?? [255,255,255])].sort((a,b) => a-b)
    const ratio = (pair[1] + .05) / (pair[0] + .05)
    const px = parseFloat(style.fontSize)
    const required = px >= 24 || (px >= 18.667 && Number(style.fontWeight) >= 700) ? 3 : 4.5
    samples.push({ text: content.slice(0, 55), ratio: +ratio.toFixed(2), fail: ratio < required })
  }
  const targets = [...document.querySelectorAll('a[href],button,select,input:not([type=hidden]),textarea,summary')].filter(visible)
    .map(el => ({ label: (el.getAttribute('aria-label') || el.textContent || el.getAttribute('name') || el.tagName).trim().slice(0, 45),
      width: Math.round(el.getBoundingClientRect().width), height: Math.round(el.getBoundingClientRect().height) }))
  return { checkedText: samples.length, skippedText: skipped, minimumContrast: Math.min(...samples.map(s => s.ratio)),
    lowContrast: samples.filter(s => s.fail).slice(0, 15), targets: targets.length, below24: targets.filter(t => t.width < 24 || t.height < 24),
    below44Count: targets.filter(t => t.width < 44 || t.height < 44).length }
}

async function keyboard(page, size, open) {
  await open(page, '/')
  await page.keyboard.press('Tab')
  const firstFocus = await page.evaluate(() => document.activeElement.textContent.trim())
  assert.match(firstFocus, /skip/i)
  await page.keyboard.press('Enter')
  assert(await page.locator('main').evaluate(el => el === document.activeElement))
  const filter = page.getByRole('button', { name: /^Filters/ })
  await filter.focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog')
  const dialogName = (await dialog.ariaSnapshot()).split('\n')[0]
  assert(await dialog.evaluate(el => el.contains(document.activeElement)))
  for (let i = 0; i < 4; i++) await page.keyboard.press('Tab')
  assert(await dialog.evaluate(el => el.contains(document.activeElement)))
  await page.keyboard.press('Escape')
  await dialog.waitFor({state:'hidden'})
  const restored = await filter.evaluate(el => el === document.activeElement)
  let menuRestored
  if (size === 'mobile') {
    const menu = page.getByRole('button', { name: /Menu/ }).first()
    await menu.focus()
    await page.keyboard.press('Enter')
    assert.equal(await menu.getAttribute('aria-expanded'), 'true')
    await page.keyboard.press('Tab')
    await page.keyboard.press('Escape')
    menuRestored = (await menu.getAttribute('aria-expanded')) === 'false' && await menu.evaluate(el => el === document.activeElement)
  }
  return { firstFocus, dialogName, focusEnteredDialog: true, filterFocusRestored: restored, menuFocusRestored: menuRestored,
    reducedMotion: await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches) }
}

async function networkStates(page, capture, local) {
  let release
  const held = new Promise(resolve => { release = resolve })
  await page.route('**/api/v2/listings?*', async route => {
    await held
    await route.fulfill({ status: 503, contentType: 'application/problem+json', body: JSON.stringify({ detail: 'Synthetic temporary catalogue outage.' }) })
  })
  await page.goto('/', {waitUntil:'domcontentloaded'})
  await page.getByText('Loading listings', {exact:true}).waitFor()
  await capture(page, 'controlled-loading', local)
  release()
  await page.getByText('Synthetic temporary catalogue outage.').waitFor()
  await capture(page, 'controlled-error', local)
  await page.unroute('**/api/v2/listings?*')
  await page.getByRole('button', {name:'Try again'}).click()
  await page.locator('main article a[href^="/listings/"]').first().waitFor()
  const search = page.getByRole('textbox', {name:'Search listings'})
  await search.fill('t125emptyresult836174')
  await search.press('Enter')
  await page.getByRole('heading', { name: 'No listings match these filters' }).waitFor()
  await capture(page, 'empty-results', local)
  await page.getByRole('button', { name: 'Clear filters' }).click()
  const card = page.locator('main article h3 a[href^="/listings/"]')
  await card.first().waitFor()
  const firstPage = await card.evaluateAll(links => links.map(link => link.getAttribute('href')))
  await page.getByRole('button', { name:'Next page' }).click()
  await page.waitForFunction(href => {
    const current = document.querySelector('main article h3 a[href^="/listings/"]')
    return current && current.getAttribute('href') !== href
  }, firstPage[0])
  const secondPage = await card.evaluateAll(links => links.map(link => link.getAttribute('href')))
  assert(firstPage.length === 12 && secondPage.length === 12 && !secondPage.some(link => firstPage.includes(link)))
  return { heldReadShowsLoading: true, injectedHttpStatus: 503, retryRecoveredRealRows: true,
    realEmptyAndClear: true, distinctRowsAcrossPages: firstPage.length + secondPage.length }
}

async function rapidFilters(page, open) {
  await open(page, '/')
  let release, signal
  const held = new Promise(resolve => { release = resolve })
  const started = new Promise(resolve => { signal = resolve })
  const pattern = /\/api\/v2\/listings\?[^#]*category=textbooks/
  await page.route(pattern, async route => { signal(); await held; await route.continue().catch(() => {}) })
  try {
    await page.getByRole('button', {name:'Textbooks',exact:true}).click()
    await started
    const finalRead = page.waitForResponse(r => new URL(r.url()).pathname === '/api/v2/listings' &&
      new URL(r.url()).searchParams.get('category') === 'electronics' && r.ok())
    await page.getByRole('button', {name:'Electronics',exact:true}).click()
    const { items } = await (await finalRead).json()
    release()
    await page.waitForLoadState('networkidle')
    const visible = await page.locator('main article h3 a[href^="/listings/"]').evaluateAll(links => links.map(l => l.pathname.split('/').at(-1)))
    assert.deepEqual(visible, items.map(i => i.id))
    assert.equal(new URL(page.url()).searchParams.get('category'), 'electronics')
    return { finalCategory:'electronics', rowsMatchLatestApi: visible.length }
  } finally { release(); await page.unroute(pattern) }
}

async function stableRefresh(page, open) {
  const query = 'Forest green city bicycle'
  await open(page, '/?q=' + encodeURIComponent(query))
  const listing = page.getByRole('link', {name:query, exact:true})
  await listing.waitFor()
  const before = await page.evaluateHandle(() => ({
    article:document.querySelector('main article'),
    photo:document.querySelector('main article img'),
    link:document.querySelector('main article h3 a'),
  }))
  try {
    const response = await page.waitForResponse(result => {
      const url = new URL(result.url())
      return url.pathname === '/api/v2/listings' && url.searchParams.get('q') === query && result.ok()
    }, { timeout:15_000 })
    const { items } = await response.json()
    assert.equal(items.length,1)
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
    const matches = await page.evaluate(original => ({
      sameArticle:original.article?.isConnected && original.article === document.querySelector('main article'),
      samePhoto:original.photo?.isConnected && original.photo === document.querySelector('main article img'),
      sameLink:original.link?.isConnected && original.link === document.querySelector('main article h3 a'),
    }), before)
    assert(Object.values(matches).every(value => value === true), 'Unchanged catalogue poll replaced a visible product node')
    return { unchangedItems:items.length, ...matches }
  } finally { await before.dispose() }
}

export async function states({ browser, contextFor, open, capture, local, evidence }) {
  const f = await fixture()
  const result = { keyboard: {}, contrastAndTargets: {} }
  for (const size of ['desktop','mobile']) {
    const context = await contextFor(browser, 'guest', size, { reducedMotion:'reduce' })
    try {
      const page = await context.newPage()
      result.keyboard[size] = await keyboard(page, size, open)
      if (size === 'desktop') {
        result.network = await networkStates(page, capture, local)
        result.rapid = await rapidFilters(page, open)
        result.backgroundRefresh = await stableRefresh(page, open)
      }
      for (const [name, path] of [['explore','/'],['listing','/listings/' + f.listing],['trust','/profiles/' + f.profile],
        ['radar','/?view=radar'],['signin','/sign-in']]) {
        await open(page, path)
        if (name === 'radar') {
          await page.locator('.radar-map[data-ready=true], .radar-fallback').first().waitFor()
          await page.getByRole('region',{name:'Community Radar'}).scrollIntoViewIfNeeded()
        }
        result.contrastAndTargets[name + '-' + size] = await page.evaluate(renderedText)
      }
    } finally { await context.close() }
  }
  for (const [name, role, path] of [['room','buyer','/rooms/' + f.room],['studio','seller','/studio/' + f.draft],
    ['seller','seller','/seller?view=analytics'],['operations','moderator','/operations'],['want','buyer','/want-board']]) {
    const context = await contextFor(browser, role, 'mobile', { reducedMotion:'reduce' })
    try {
      const page = await context.newPage()
      await open(page, path)
      result.contrastAndTargets[name + '-mobile'] = await page.evaluate(renderedText)
      if (name === 'room') {
        const history = page.getByRole('list', {name:'Messages in chronological order'})
        const count = await history.locator(':scope > li').count()
        const older = page.getByRole('button', {name:'Load older messages'})
        await older.click()
        await page.getByText(/^Sample 1 ·/).waitFor()
        const expanded = await history.locator(':scope > li').count()
        assert.equal(count,30); assert.equal(expanded,34)
        result.longRoom = { initial:count, expanded, messagesTopAtEntry: Math.round(await page.getByRole('heading',{name:'Messages',exact:true})
          .evaluate(el => el.getBoundingClientRect().top + scrollY)) }
      }
      if (name === 'studio') {
        await context.setOffline(true)
        await page.getByRole('heading',{name:'Refreshing access'}).waitFor()
        assert.equal(await page.getByLabel('Choose a listing photo').count(),0)
        await context.setOffline(false)
        await page.getByLabel('Choose a listing photo').waitFor({state:'attached'})
        result.interruptedStudio = { privateEditorCoveredOffline:true, sameDraftRestoredAfterNetwork:true }
      }
    } finally { await context.close() }
  }
  await writeFile(join(evidence,'states.json'),JSON.stringify(result,null,2) + '\n')
  console.log(JSON.stringify({ keyboard:result.keyboard, network:result.network, rapid:result.rapid,
    longRoom:result.longRoom, interruptedStudio:result.interruptedStudio,
    contrastTextSamples:Object.values(result.contrastAndTargets).reduce((sum,row) => sum+row.checkedText,0),
    lowContrast:Object.entries(result.contrastAndTargets).filter(([,row]) => row.lowContrast.length).map(([page,row]) => [page,row.lowContrast]) }))
}
