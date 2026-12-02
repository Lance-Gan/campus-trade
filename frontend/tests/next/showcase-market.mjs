// node frontend/tests/next/showcase-market.mjs --out /path/to/raw-media [hero radar ...]
// Public scenes default to the read-only dev catalogue. Select --public test to use the test catalogue.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, rename, rmdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { chromium } from '@playwright/test'
import { bike, origins, photoFile, proof, read, sellerHistory, signIn, subjects, verify } from './showcase-market-fixture.mjs'

const { values, positionals } = parseArgs({ allowPositionals:true, options:{
  out:{type:'string',default:join(tmpdir(),'campustrade-showcase-market')}, public:{type:'string',default:'dev'},
} })
assert(Object.hasOwn(origins,values.public), 'Choose dev or test for public footage')
const publicScenes = ['hero','radar','mobile']
const names = ['hero','radar','studio','bundle','moveout','seller','ops','mobile']
const selected = [...new Set(positionals.length ? positionals : names)]
assert(selected.every(name => names.includes(name)), 'Unknown scene. Choose ' + names.join(', '))
execFileSync('ffprobe',['-version'],{stdio:'ignore'})
const output = resolve(values.out)
await mkdir(output,{ recursive:true, mode:0o700 })
const pause = ms => new Promise(done => setTimeout(done,ms))

async function open(page,path) {
  await page.goto(path,{ waitUntil:'domcontentloaded' })
  await page.locator('main h1').waitFor()
  await page.waitForLoadState('networkidle')
  await page.evaluate(() => document.fonts.ready)
}

async function frame(locator, margin = 90) {
  await locator.evaluate((el,top) => window.scrollTo({ top:scrollY + el.getBoundingClientRect().top - top, behavior:'smooth' }),margin)
  await pause(680)
}

async function readyPhotos(page) {
  await page.waitForFunction(() => [...document.querySelectorAll('main img')].every(img => {
    const box = img.getBoundingClientRect()
    return !box.width || box.top >= innerHeight || box.bottom <= 0 || img.complete && img.naturalWidth > 0
  }))
}

async function browseResult(page, title) {
  const match = page.getByRole('link',{ name:title,exact:true })
  await match.waitFor()
  return match
}

const scenes = {
  async hero({page,start,mark,still}) {
    await open(page,'/')
    await page.locator('main article h3 a').first().waitFor()
    await readyPhotos(page)
    await start('Marketplace and local listings')
    await still()
    await pause(2400)
    const furnitureRead = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v2/listings' &&
      new URL(response.url()).searchParams.get('category') === 'furniture' && response.ok())
    await page.getByRole('button',{name:'Furniture',exact:true}).click()
    const furniture = (await (await furnitureRead).json()).items[0]
    assert(furniture?.demo && furniture.categoryId === 'furniture')
    await page.locator('main h3 a[href="/listings/' + furniture.id + '"]').waitFor()
    await mark('Furniture returns ' + furniture.title)
    await pause(2200)
    await page.getByRole('button',{name:'All items',exact:true}).click()
    await frame(page.getByRole('heading',{name:'Local listings'}),150)
    await mark('Full catalogue and prices')
    await pause(2400)
    await page.getByRole('button',{name:'Compact list'}).click()
    await mark('Compact listing layout')
    await pause(1900)
    if (!await page.getByRole('link',{name:bike,exact:true}).count()) {
      await page.getByRole('textbox',{name:'Search listings'}).fill('bicycle')
      await page.getByRole('button',{name:'Search',exact:true}).click()
    }
    await (await browseResult(page,bike)).click()
    await page.getByRole('heading',{name:bike,level:1}).waitFor()
    await readyPhotos(page)
    await mark('Public bicycle detail and pickup area')
    await pause(2700)
    return ['The displayed category result matched the native API record.', 'The bicycle opened under its canonical public listing URL.']
  },

  async radar({page,start,mark,still}) {
    const catalog = await read(page.request,'/listings?scope=explore&q=' + encodeURIComponent(bike))
    const bicycle = catalog.items.find(item => item.title === bike)
    assert(bicycle?.demo && bicycle.pickupZone)
    await open(page,'/?view=radar')
    const region = page.getByRole('region',{name:'Community Radar'})
    await page.locator('.radar-map[data-ready=true]').waitFor()
    await frame(region,120)
    await start('Public pickup areas on Community Radar')
    await pause(2000)
    await region.getByRole('checkbox',{name:'Show listing volume'}).check()
    await mark('Listing volume layer enabled')
    await pause(1800)
    await region.getByRole('button',{name:'Pan east'}).click()
    await pause(650)
    await region.getByRole('button',{name:'Search map view'}).click()
    await page.waitForURL(url => url.searchParams.has('mapBounds'))
    await region.getByRole('button',{name:'Clear map boundary'}).waitFor()
    await mark('Search applied to the actual camera bounds')
    await pause(1850)
    const area = region.locator('aside li').getByRole('button',{name:new RegExp(bicycle.pickupZone.name)})
    // Some catalogues contain a different set of pickup zones inside the newly panned area.
    if (!await area.count()) await region.getByRole('button',{name:'Clear map boundary'}).click()
    await area.click()
    const preview = region.locator('.radar-preview a')
    await preview.waitFor()
    const product = await read(page.request,await preview.getAttribute('href'))
    assert(product.demo && product.pickupZoneId === new URL(page.url()).searchParams.get('area'))
    await readyPhotos(page)
    await mark('Pickup area and its real product preview')
    await still()
    await pause(2600)
    await preview.click()
    await page.getByRole('heading',{name:product.title,level:1}).waitFor()
    await mark('Selected product opened')
    await pause(2300)
    return ['Map bounds appeared in the applied URL.', 'The selected area and preview matched the same backend pickup zone.']
  },

  async studio({page,start,mark,still}) {
    await open(page,'/studio')
    await page.getByRole('button',{name:'Create listing'}).waitFor()
    await start('Listing Studio for a dedicated synthetic seller')
    await pause(1450)
    await page.getByRole('button',{name:'Create listing'}).click()
    await page.getByRole('heading',{name:'New listing',level:1}).waitFor()
    const endpoint = '/studio/listings/' + new URL(page.url()).pathname.split('/').at(-1)
    await mark('New private draft created')
    await pause(950)
    await page.getByLabel('Choose a listing photo').setInputFiles(photoFile('lamp'))
    const crop = page.getByRole('dialog',{name:'Prepare listing photo'})
    await crop.waitFor()
    const zoom = crop.getByRole('slider',{name:'Crop zoom'})
    await zoom.focus()
    for (let i=0;i<5;i++) { await zoom.press('ArrowRight'); await pause(110) }
    await mark('Crop zoom previews the lamp')
    await pause(1550)
    await Promise.all([page.waitForResponse(r => r.url().endsWith(endpoint + '/photos') && r.request().method() === 'POST' && r.ok()),
      crop.getByRole('button',{name:'Crop and upload'}).click()])
    await page.getByRole('list',{name:'Photo order'}).waitFor()
    await mark('Cropped cover stored and displayed in the live preview')
    await pause(850)
    await page.getByRole('button',{name:'Item details',exact:true}).click()
    const title = 'Amber desk lamp'
    await page.getByLabel('Item title').pressSequentially(title,{delay:64})
    await page.getByLabel('Price (AUD)').fill('48')
    await page.waitForFunction(() => document.querySelector('.studio-stage-heading [role=status]')?.textContent === 'Draft saved')
    const stored = await read(page.request,endpoint)
    assert(stored.demo && stored.editorial === 'draft' && stored.title === title && stored.priceMinor === 4800 && stored.photos.length === 1)
    await mark('Title and $48 price saved to the private draft')
    await pause(1550)
    await page.getByRole('button',{name:'Photos',exact:true}).click()
    await frame(page.locator('.studio-grid'),92)
    await readyPhotos(page)
    await still()
    await mark('Saved photo workspace and listing preview')
    await pause(2550)
    return ['Create listing created a fresh server-owned draft.', 'GET of the owned draft confirmed its image, title and AUD 48 price.']
  },

  async bundle({page,data,start,mark,still,afterRecording}) {
    const draft = data.draft
    const path = '/studio/listings/' + draft.id
    await open(page,'/studio/' + draft.id)
    const order = draft.photos.map(photo => photo.id)
    const photos = page.getByRole('list',{name:'Photo order'}).getByRole('listitem')
    const item = draft.representation.items[1]
    const edited = item.defects === 'Light pencil notes on the inside cover.' ? 'Pencil notes on the first page.' : 'Light pencil notes on the inside cover.'
    assert(item.defects)
    const defect = page.getByLabel('Defects for ' + item.name)
    const patched = () => page.waitForResponse(r => r.url().endsWith(path) && r.request().method() === 'PATCH' && r.ok())
    const reordered = () => page.waitForResponse(r => r.url().endsWith(path + '/photos') && r.request().method() === 'PUT' && r.ok())
    afterRecording(async () => {
      const current = await read(page.request,path)
      if (current.representation.items.find(part => part.itemId === item.itemId)?.defects === edited) {
        await page.getByRole('button',{name:'Item details',exact:true}).click()
        await frame(defect,160)
        await Promise.all([patched(),defect.fill(item.defects)])
      }
      if (current.photos.map(p => p.id).join() === [...order].reverse().join()) {
        await page.getByRole('button',{name:'Photos',exact:true}).click()
        await Promise.all([reordered(),page.getByRole('button',{name:'Move photo 1 later',exact:true}).press('Enter')])
      }
      const restored = await read(page.request,path)
      assert.deepEqual(restored.photos.map(p => p.id),order)
      assert.equal(restored.representation.items.find(part => part.itemId === item.itemId).defects,item.defects)
    })
    await frame(page.locator('.studio-grid'),100)
    await start('Two photographed items in Listing Studio')
    await pause(1200)
    await Promise.all([reordered(),photos.nth(1).locator('[draggable=true]').dragTo(photos.first())])
    assert.deepEqual((await read(page.request,path)).photos.map(p => p.id),[...order].reverse())
    await mark('Dragging changes the stored cover order')
    await pause(1700)
    await Promise.all([reordered(),page.getByRole('button',{name:'Move photo 1 later',exact:true}).press('Enter')])
    assert.deepEqual((await read(page.request,path)).photos.map(p => p.id),order)
    await page.getByRole('button',{name:'Item details',exact:true}).click()
    const editor = page.getByRole('region',{name:'Listing contents'})
    await frame(editor,60)
    await mark('Bundle Builder shows both photos and individual disclosures')
    await pause(1850)
    await defect.fill('')
    await defect.pressSequentially(edited,{delay:48})
    await patched()
    const saved = await read(page.request,path)
    const stored = saved.representation.items.find(part => part.itemId === item.itemId)
    assert.equal(stored.defects,edited)
    assert.equal(stored.photoId,item.photoId)
    await mark('Updated book disclosure saved, component photo retained')
    await still()
    await pause(2200)
    await frame(page.locator('#studio-preview'),82)
    const preview = page.getByRole('region',{name:'Bundle contents'})
    await preview.getByText(edited,{exact:true}).waitFor()
    await mark('Buyer preview reflects the saved two-item manifest')
    await pause(2350)
    return ['Server returned the dragged order and its keyboard restoration.', 'Saved component disclosure appeared in the buyer preview.']
  },

  async moveout({page,data,start,mark,still}) {
    const listing = data.moveout
    await open(page,'/?view=move-out&q=' + encodeURIComponent(listing.title))
    const item = page.locator('main h3 a[href="/listings/' + listing.id + '"]')
    await item.waitFor()
    await readyPhotos(page)
    await start('Move-out Market and pickup deadline')
    await pause(2000)
    const deadline = page.waitForResponse(r => { const url = new URL(r.url())
      return url.pathname === '/api/v2/listings' && url.searchParams.has('pickupBy') && r.ok() })
    await page.getByRole('button',{name:'7 days',exact:true}).click()
    assert((await (await deadline).json()).items.some(product => product.id === listing.id))
    assert.equal(await page.getByRole('button',{name:'7 days',exact:true}).getAttribute('aria-pressed'),'true')
    await mark('Seven-day deadline includes the approved bundle')
    await still()
    await pause(2200)
    await item.click()
    await page.getByRole('heading',{name:listing.title,level:1}).waitFor()
    await readyPhotos(page)
    await mark('One bundle price, pickup date and two listing photos')
    await pause(2300)
    await page.getByRole('button',{name:'Show photo 2'}).click()
    await mark('Second product photograph selected')
    await pause(1800)
    const contents = page.getByRole('region',{name:'Items in this bundle'})
    await frame(contents,170)
    assert.equal(await contents.locator('li').count(),2)
    await mark('Both items and their individual disclosures')
    await pause(2500)
    return ['The seven-day API result contained the recorded listing ID.', 'The native detail showed its two component records and photos.']
  },

  async seller({page,data,start,mark,still}) {
    await open(page,'/seller?view=analytics')
    await page.getByRole('heading',{name:'Selling activity'}).waitFor()
    await start('Seller Centre and attributable activity metrics')
    await still()
    await pause(2100)
    await page.getByLabel('Reporting period').selectOption('90')
    await page.waitForURL(url => url.searchParams.get('days') === '90')
    await page.getByRole('list',{name:'Activity metrics'}).waitFor()
    await mark('Reporting window changed to 90 days')
    await pause(1800)
    await page.getByRole('link',{name:/^Completed trades/}).click()
    const records = page.getByRole('list',{name:'Completed trade records'})
    await records.waitFor()
    const entry = records.getByRole('listitem').filter({hasText:data.completed}).getByRole('link',{name:'Trade details',exact:true})
    await entry.waitFor()
    await frame(page.locator('#seller-evidence'),160)
    await mark('One completed trade resolves to the underlying books')
    await pause(2000)
    await page.getByRole('searchbox',{name:'Search loaded records'}).pressSequentially('Design',{delay:100})
    assert.equal(await records.getByRole('listitem').count(),1)
    await mark('Filtering retains the matching owned record')
    await pause(1750)
    await entry.click()
    await page.getByRole('heading',{name:'Trade timeline'}).waitFor()
    await mark('Owned trade timeline opens')
    await pause(2450)
    return ['The isolated seller had two real publications, one accepted reservation, one completion and one recirculated item.',
      'The dashboard drilldown reached the owned books trade.']
  },

  async ops({page,start,mark,still}) {
    await open(page,'/operations?tab=activity')
    const daily = page.getByRole('table',{name:'Daily activity'})
    const rows = daily.locator('tbody tr')
    await rows.first().waitFor()
    await start('Operations Centre and scoped marketplace activity')
    await pause(1750)
    await page.getByRole('button',{name:/^Published listings/}).click()
    const chart = page.getByRole('figure',{name:'Published listings by UTC date'})
    await frame(chart,125)
    const counts = await rows.evaluateAll(items => items.map(row => Number(row.querySelector('td').textContent.trim().replaceAll(',',''))))
    const peak = counts.indexOf(Math.max(...counts))
    const slider = chart.getByRole('slider')
    await slider.focus()
    await slider.press('Home')
    await mark('Published listings displayed by UTC day')
    for (let i=0;i<peak;i++) { await slider.press('ArrowRight'); await pause(300) }
    await mark('Daily cursor selects the highest publication count')
    await still()
    await pause(2350)
    await chart.getByRole('button',{name:'View hourly detail'}).click()
    const hours = page.getByRole('table',{name:'Hourly activity'})
    await hours.waitFor()
    assert.equal(await hours.locator('tbody tr').count(),24)
    const sum = await hours.locator('tbody tr td:first-of-type').evaluateAll(cells => cells.reduce((n,c) => n + Number(c.textContent.trim().replaceAll(',','')),0))
    assert.equal(sum,counts[peak])
    await frame(page.locator('.ops-hourly'),88)
    await mark('Twenty-four hourly rows reconcile to the selected day')
    await pause(2650)
    return ['Real hourly published-listing rows aggregate to the selected daily total.', 'The screen displays public-marketplace scope and UTC dates.']
  },

  async mobile({page,start,mark,still}) {
    await open(page,'/')
    await page.locator('main article h3 a').first().waitFor()
    await readyPhotos(page)
    await start('Phone storefront and public marketplace search')
    await pause(2000)
    await page.getByRole('textbox',{name:'Search listings'}).pressSequentially('bicycle',{delay:105})
    await page.getByRole('button',{name:'Search',exact:true}).click()
    const item = await browseResult(page,bike)
    await frame(item.locator('xpath=ancestor::article'),155)
    await mark('Bicycle search result, price and pickup context')
    await pause(2050)
    await item.click()
    await page.getByRole('heading',{name:bike,level:1}).waitFor()
    await readyPhotos(page)
    await mark('Mobile listing detail')
    await still()
    await pause(2050)
    const preview = page.getByRole('link',{name:'Preview Deal Room'})
    await frame(preview,235)
    await mark('Guest can inspect the public Deal Room preview')
    await pause(1400)
    await preview.click()
    await page.getByRole('heading',{name:'Deal Room preview',level:1}).waitFor()
    await mark('Read-only Deal Room preview opened')
    await pause(2350)
    return ['The phone used the actual public search, listing URL and read-only Deal Room preview.']
  },
}

const run = randomUUID()
const needsTest = selected.some(name => !publicScenes.includes(name)) || values.public === 'test'
const marker = needsTest ? proof('create',run) : null
const sessions = new Map()
let browser

async function contextFor(realm, role, viewport) {
  const touch = viewport.width < 500
  const cached = sessions.get(role)
  const context = await browser.newContext({ baseURL:origins[realm], viewport, deviceScaleFactor:1,
    isMobile:touch, hasTouch:touch, locale:'en-AU', timezoneId:'Australia/Melbourne', storageState:cached?.state })
  context.setDefaultTimeout(10_000)
  try {
    if (!cached) {
      const session = await verify(context,realm,marker)
      if (role !== 'guest') {
        assert.equal(realm,'test')
        sessions.set(role,await signIn(context,session,role))
      }
    } else {
      assert.equal(realm,'test')
      const current = await read(context.request,'/session')
      assert(current.demoEnabled && current.viewer?.demo && current.viewer.id === cached.id)
    }
    if (realm === 'dev') await context.route('**/*',route => {
      const { origin, protocol } = new URL(route.request().url())
      const allowed = ['blob:','data:'].includes(protocol) || (origin === origins.dev && ['GET','HEAD'].includes(route.request().method()))
      return allowed ? route.continue() : route.abort()
    })
    return context
  } catch (error) { await context.close(); throw error }
}

async function record(name, data) {
  const realm = publicScenes.includes(name) ? values.public : 'test'
  const role = { studio:'creator',bundle:'seller',seller:'creator',ops:'moderator' }[name] ?? 'guest'
  const viewport = name === 'mobile' ? {width:390,height:844} : {width:1440,height:900}
  const context = await contextFor(realm,role,viewport)
  let started, restore, recording = false
  const events = []
  const stage = await mkdtemp(join(output,'.' + name + '-'))
  const file = name + '.webm', screenshot = name + '.png'
  const page = await context.newPage()
  async function start(label) {
    await page.evaluate(() => document.fonts.ready)
    await page.screencast.start({ path:join(stage,file), size:viewport, quality:94 })
    started = performance.now()
    recording = true
    events.push({ at:0,label })
  }
  async function mark(label) {
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
    events.push({ at:+((performance.now()-started)/1000).toFixed(2),label })
  }
  async function still() {
    await readyPhotos(page)
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Document overflow in ' + name)
    await page.screenshot({ path:join(stage,screenshot), animations:'disabled' })
  }
  try {
    const outcome = await scenes[name]({ page,start,mark,still,data,afterRecording:action => { restore = action } })
    assert(started && events.length > 1)
    const elapsed = (performance.now()-started)/1000
    if (elapsed < 13.5) await pause((13.5-elapsed)*1000)
    await page.screencast.stop()
    recording = false
    if (restore) { await restore(); restore = null }
    const probe = JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_entries',
      'stream=width,height,codec_name:format=duration','-of','json',join(stage,file)],{encoding:'utf8'}))
    const duration = Number(probe.format.duration)
    assert(probe.streams[0].width === viewport.width && probe.streams[0].height === viewport.height && duration >= 12)
    const result = { scene:name,file,still:screenshot,viewport,realm,durationSeconds:duration,
      usable:{ start:0.15, end:+(duration-.12).toFixed(2) },events,verified:outcome.verified ?? outcome }
    await writeFile(join(stage,name + '.json'),JSON.stringify(result,null,2) + '\n')
    for (const artifact of [file,screenshot,name + '.json']) await rename(join(stage,artifact),join(output,artifact))
    await rmdir(stage)
    console.log(JSON.stringify(result))
  } catch (error) {
    await page.screenshot({path:join(stage,'diagnostic.png')}).catch(() => {})
    console.error(name + ' failed; private diagnostic in ' + stage)
    throw error
  } finally {
    try {
      if (recording) await page.screencast.stop()
      if (restore) await restore()
    } finally { await context.close() }
  }
}

try {
  browser = await chromium.launch()
  const data = {}
  for (const name of selected) {
    if (['bundle','moveout'].includes(name)) {
      const editor = await contextFor('test','seller',{width:1440,height:900})
      try { Object.assign(data,await subjects(editor,name,() => contextFor('test','moderator',{width:1440,height:900}))) }
      finally { await editor.close() }
    }
    if (name === 'seller') {
      const roles = []
      try {
        for (const role of ['creator','customer','moderator']) roles.push(await contextFor('test',role,{width:1440,height:900}))
        data.completed = await sellerHistory(...roles)
      } finally { await Promise.all(roles.map(context => context.close())) }
    }
    await record(name,data)
  }
} finally {
  try { await browser?.close() } finally { if (marker) proof('delete',run) }
}
