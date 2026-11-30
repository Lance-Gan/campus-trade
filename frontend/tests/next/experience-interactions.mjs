import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fixture } from './experience-fixture.mjs'

const show = ms => new Promise(resolve => setTimeout(resolve, ms))

export async function recordings({ browser, contextFor, get, open, local, evidence }) {
  const f = await fixture()
  const results = {}
  async function film(name, role, action) {
    const context = await contextFor(browser, role, 'laptop', {recordVideo:{ dir:local, size:{width:1024,height:576} }})
    const page = await context.newPage()
    const video = page.video()
    try { results[name] = await action(page) }
    finally { await context.close() }
    await video.saveAs(join(evidence,name + '.webm'))
    console.log(name + ' ' + JSON.stringify(results[name]))
  }
  await film('radar-interaction','guest',async page => {
    await open(page,'/?view=radar')
    await page.locator('.radar-map[data-ready=true]').waitFor()
    const region = page.getByRole('region',{name:'Community Radar'})
    await region.scrollIntoViewIfNeeded()
    await show(900)
    const layer = region.getByRole('checkbox',{name:'Show listing volume'})
    const previous = await layer.isChecked()
    await layer.click()
    assert.equal(await layer.isChecked(), !previous)
    await show(800)
    await region.getByRole('button',{name:'Pan east'}).click()
    await region.getByRole('button',{name:'Search map view'}).click()
    await page.waitForURL(url => url.searchParams.has('mapBounds'))
    await region.getByRole('button',{name:'Clear map boundary'}).waitFor()
    const initialExtent = new URL(page.url()).searchParams.get('mapBounds')
    await page.waitForFunction(() => document.querySelector('.map-search-tools button')?.disabled)
    await region.getByRole('button',{name:'Pan west'}).click()
    await region.getByRole('button',{name:'Search map view'}).click()
    await page.waitForURL(url => url.searchParams.has('mapBounds') && url.searchParams.get('mapBounds') !== initialExtent)
    await page.goBack()
    await page.waitForURL(url => url.searchParams.get('mapBounds') === initialExtent)
    // The button disables only when the actual rendered camera matches the active URL boundary.
    await page.waitForFunction(() => document.querySelector('.map-search-tools button')?.disabled)
    await show(900)
    const area = region.locator('li button').first()
    await area.focus()
    await page.keyboard.press('Enter')
    const preview = region.locator('.radar-preview a')
    await preview.waitFor()
    const areaId = new URL(page.url()).searchParams.get('area')
    const listingPath = await preview.getAttribute('href')
    assert.equal((await get(page.request,listingPath)).pickupZoneId,areaId)
    await show(1200)
    await preview.click()
    await page.getByRole('heading',{name:'About this item'}).waitFor()
    await show(700)
    await page.goBack()
    await page.waitForFunction(() => !!document.activeElement?.closest('.radar-preview'))
    await show(900)
    return { volumeLayerToggled:true, realMapBoundaryApplied:true, backRestoredEarlierMapCamera:true,
      previewMatchedSelectedPublicZone:true, backRestoredPreviewFocus:true }
  })
  await film('studio-interaction','seller',async page => {
    const endpoint = '/studio/listings/' + f.draft
    const ids = async () => (await get(page.request,endpoint)).photos.map(photo => photo.id)
    const original = await ids()
    assert.equal(original.length,2)
    await open(page,'/studio/' + f.draft)
    const items = page.getByRole('list',{name:'Photo order'}).getByRole('listitem')
    await items.first().scrollIntoViewIfNeeded()
    await show(950)
    const saved = () => page.waitForResponse(r => new URL(r.url()).pathname === '/api/v2' + endpoint + '/photos' &&
      r.request().method() === 'PUT' && r.ok(), { timeout:8000 })
    await Promise.all([saved(),items.nth(1).locator('[draggable=true]').dragTo(items.first())])
    assert.deepEqual(await ids(),original.toReversed())
    await show(900)
    await open(page,'/studio/' + f.draft)
    assert.deepEqual(await ids(),original.toReversed())
    const restore = page.getByRole('button',{name:'Move photo 1 later',exact:true})
    await restore.focus()
    await Promise.all([saved(),page.keyboard.press('Enter')])
    assert.deepEqual(await ids(),original)
    await show(850)
    await page.getByRole('button',{name:'Item details',exact:true}).click()
    await page.getByRole('region',{name:'Listing contents'}).scrollIntoViewIfNeeded()
    await page.getByRole('heading',{name:'Bundle Builder'}).waitFor()
    await show(1300)
    return { photos:original.length, dragPersistedAfterReload:true, keyboardRestoredOriginal:true, ownedBundleItems:2 }
  })
  await film('operations-interaction','moderator',async page => {
    await open(page,'/operations?tab=activity')
    const slider = page.getByRole('slider')
    await slider.scrollIntoViewIfNeeded()
    const first = await slider.getAttribute('aria-valuetext')
    await show(1050)
    await slider.focus()
    await page.keyboard.press('Home')
    await page.keyboard.press('ArrowRight')
    const chosen = await slider.getAttribute('aria-valuetext')
    assert(chosen && chosen !== first)
    await show(800)
    await page.getByRole('button',{name:/View hourly detail/}).click()
    const table = page.getByRole('table',{name:'Hourly activity'})
    await table.waitFor()
    await table.scrollIntoViewIfNeeded()
    assert.equal(await table.locator('tbody tr').count(),24)
    await show(1450)
    return { keyboardChangedSelectedDate:true, scopedHourlyRows:24 }
  })
  await writeFile(join(evidence,'interactions.json'),JSON.stringify(results,null,2) + '\n')
}
