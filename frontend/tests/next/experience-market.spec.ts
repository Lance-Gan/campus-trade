import { expect, test } from '@playwright/test'
import { verifyRunProof } from './run-proof'

test.beforeEach(async ({ request }) => { await verifyRunProof(request) })

test('guests change workspace, result density and pickup deadlines using real discovery data', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  const selector = page.getByLabel('Switch workspace')
  await selector.focus()
  await page.keyboard.press('Enter')
  const spaces = page.getByRole('navigation', { name: 'Workspaces' })
  await expect(spaces.getByRole('link', { name: 'Want Board' })).toBeVisible()
  await expect(spaces.getByText('Operations Centre')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(selector).toBeFocused()
  const cards = page.locator('.listing-card h3 a')
  await expect(cards.first()).toBeVisible()
  const titles = await cards.allTextContents()
  await page.getByRole('button', { name: 'Compact list' }).click()
  await expect(page.locator('.card-grid')).toHaveClass(/compact-results/)
  expect(await cards.allTextContents()).toEqual(titles)
  await page.getByRole('button', { name: 'Move-out Market' }).click()
  const window = page.getByRole('group', { name: 'Pickup deadline window' })
  const response = page.waitForResponse(r => {
    const url = new URL(r.url())
    const cutoff = url.searchParams.get('pickupBy')
    return url.pathname === '/api/v2/listings' && !!cutoff && Date.parse(cutoff) - Date.now() < 8 * 86_400_000
  })
  await window.getByRole('button', { name: '7 days' }).click()
  const results = await (await response).json()
  const cutoff = new URL(page.url()).searchParams.get('pickupBy')!
  expect(results.items.every((row: {availableUntil: string}) => Date.parse(row.availableUntil) <= Date.parse(cutoff))).toBe(true)
  await expect(page.locator('.results-heading [role=status]')).toHaveText(results.total + (results.total === 1 ? ' item' : ' items'))
  await window.getByRole('button', { name: '30 days' }).click()
  await expect(window.getByRole('button', { name: '30 days' })).toHaveAttribute('aria-pressed', 'true')
  expect(new URL(page.url()).searchParams.has('pickupBy')).toBe(false)
})

type Zone = { id: string; latitude: number; longitude: number }
type Count = { id: string; count: number }

test('map boundaries filter actual public pickup points, results and counts together', async ({ page, request }) => {
  const [catalog, options] = await Promise.all([
    request.get('/api/v2/listings?scope=explore&limit=12').then(r => r.json()),
    request.get('/api/v2/catalog/options').then(r => r.json()),
  ])
  const zones: Zone[] = options.zones
  const totals: Count[] = catalog.radarZones
  const point = zones.find(z => totals.some(c => c.id === z.id))!
  const extent = [point.longitude - 0.0001, point.latitude - 0.0001, point.longitude + 0.0001, point.latitude + 0.0001]
  const inside = (box: number[]) => totals.filter(c => zones.some(z => z.id === c.id && z.longitude >= box[0] && z.longitude <= box[2] && z.latitude >= box[1] && z.latitude <= box[3]))
  const bounded = await (await request.get('/api/v2/listings', {params: {scope: 'explore', mapBounds: extent.join(',')}})).json()
  expect(bounded.total).toBe(inside(extent).reduce((sum,c) => sum + c.count, 0))
  expect(bounded.total).toBeGreaterThan(0)
  expect(bounded.total).toBeLessThan(catalog.total)
  expect(bounded.items.every((row: {pickupZoneId:string}) => inside(extent).some(z => z.id === row.pickupZoneId))).toBe(true)
  for (const invalid of ['0,0,0,1', 'NaN,0,5,1', '0,-91,5,1']) {
    expect((await request.get('/api/v2/listings', {params: {mapBounds: invalid}})).status()).toBe(422)
  }
  await page.goto('/?view=radar')
  const radar = page.getByRole('region', {name:'Community Radar'})
  await expect(radar.locator('.radar-map')).toHaveAttribute('data-ready','true')
  await radar.getByRole('checkbox', { name: 'Show listing volume' }).check()
  await expect(radar).toHaveClass(/radar-volume/)
  await radar.getByRole('button', {name:'Zoom in'}).click()
  await radar.getByRole('button', {name:'Pan east'}).click()
  await radar.getByRole('button', {name:'Search map view'}).click()
  await expect(page).toHaveURL(/mapBounds=/)
  const queried = new URL(page.url()).searchParams.get('mapBounds')!.split(',').map(Number)
  const matches = inside(queried).reduce((sum,c) => sum + c.count, 0)
  await expect(page.locator('.results-heading [role=status]')).toHaveText(matches + (matches === 1 ? ' item' : ' items'))
  const firstView = page.url()
  const searchView = radar.getByRole('button', {name:'Search map view'})
  await radar.getByRole('button', {name:'Pan east'}).click()
  await searchView.click()
  await expect(page).not.toHaveURL(firstView)
  const secondView = page.url()
  await page.goBack()
  await expect(page).toHaveURL(firstView)
  await expect(searchView).toBeDisabled()
  await page.goForward()
  await expect(page).toHaveURL(secondView)
  await expect(searchView).toBeDisabled()
  await radar.getByRole('button', {name:'Clear map boundary'}).click()
  await expect(radar.locator('li button').first()).toBeVisible()
  const area = radar.locator('li button').first()
  await area.click()
  await expect(area).toHaveAttribute('aria-pressed', 'true')
  const preview = radar.locator('.radar-preview a')
  await expect(preview).toBeVisible()
  const title = await preview.innerText()
  await preview.click()
  await expect(page.getByRole('heading', {level:1,name:title})).toBeVisible()
  await page.goBack()
  await expect(preview).toBeFocused()
})
