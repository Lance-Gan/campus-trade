import { expect, test } from '@playwright/test'
import type { BrowserContext, Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import type { CatalogOptions, Listing } from '../../next/catalogue'
import type { SellerReport } from '../../next/seller-wire.generated'
import { nextTestOrigin as origin, verifyRunProof } from './run-proof'

async function read<T>(context: BrowserContext, path: string): Promise<T> {
  const result = await context.request.get('/api/v2' + path)
  expect(result.ok(), 'GET ' + path + ' returned ' + result.status()).toBeTruthy()
  return result.json()
}

async function post<T>(context: BrowserContext, path: string, payload: object, revision?: number): Promise<T> {
  const { csrfToken } = await read<{ csrfToken: string }>(context, '/session')
  const result = await context.request.post('/api/v2' + path, {
    ...payload,
    headers: { Origin: origin, 'X-CSRF-Token': csrfToken, 'Idempotency-Key': randomUUID(),
      ...(revision === undefined ? {} : { 'If-Match': '"' + revision + '"' }) },
  })
  expect(result.ok(), 'POST ' + path + ' returned ' + result.status()).toBeTruthy()
  return result.json()
}

async function register(context: BrowserContext) {
  await verifyRunProof(context.request)
  return post(context, '/session/register', { data: {
    email: 'experience-editor-' + randomUUID() + '@demo.invalid', password: randomUUID(), displayName: 'Experience Editor Test',
  } })
}

async function asset(name: string) {
  return readFile(new URL('../../../deploy/next/fixtures/' + name + '.jpg', import.meta.url))
}

async function upload(context: BrowserContext, draft: Listing, name: string) {
  return post<Listing>(context, '/studio/listings/' + draft.id + '/photos', {
    multipart: { file: { name: name + '.jpg', mimeType: 'image/jpeg', buffer: await asset(name) } },
  }, draft.revision)
}

async function addBundleItem(page: Page, name: string, photoId: string, defects: string) {
  await page.getByLabel('New inventory item name').fill(name)
  await page.getByRole('button', { name: 'Save item and add' }).click()
  await page.getByLabel('Photo for ' + name).selectOption(photoId)
  await page.getByLabel('Defects for ' + name).fill(defects)
}

test('Studio drops a file, reconciles a committed photo drag, and previews the saved bundle terms', async ({ browser }, testInfo) => {
  const context = await browser.newContext({ baseURL: origin, viewport: { width: 1280, height: 860 } })
  try {
    await register(context)
    const { zones } = await read<CatalogOptions>(context, '/catalog/options')
    const title = 'Study set ' + randomUUID().slice(0, 8)
    const zone = zones.find((entry) => !entry.communityId)!
    const draft = await post<Listing>(context, '/studio/listings', { data: {
      title, description: 'Synthetic lamp and chair for a study nook.',
      priceMinor: 4900, condition: 'good', categoryId: 'home', defects: 'See the individual disclosures.',
      pickupZoneId: zone.id, pickupPreference: 'weekend', availableUntil: new Date(Date.now() + 4 * 3_600_000).toISOString(),
    } })
    await upload(context, draft, 'lamp')
    const path = '/studio/listings/' + draft.id
    const apiPhotos = '/api/v2' + path + '/photos'
    const page = await context.newPage()
    await page.goto('/studio/' + draft.id)
    const dropZone = page.locator('.studio-upload')
    const bytes = [...await asset('chair')]
    const dropped = await page.evaluateHandle((photo) => {
      const files = new DataTransfer()
      files.items.add(new File([Uint8Array.from(photo)], 'chair.jpg', { type: 'image/jpeg' }))
      return files
    }, bytes)
    await dropZone.dispatchEvent('dragover', { dataTransfer: dropped })
    await expect(dropZone).toHaveAttribute('data-dropping', 'true')
    await dropZone.dispatchEvent('drop', { dataTransfer: dropped })
    await dropped.dispose()
    const photoDialog = page.getByRole('dialog', { name: 'Prepare listing photo' })
    await photoDialog.getByRole('button', { name: 'Upload original' }).click()
    await expect(page.getByText('Photo uploaded.', { exact: true })).toBeVisible()
    const before = await read<Listing>(context, path)
    expect(before.photos).toHaveLength(2)

    const intercept = (url: URL) => url.pathname === apiPhotos
    let committed = false
    await page.route(intercept, async (route) => {
      if (route.request().method() !== 'PUT') { await route.continue(); return }
      const response = await route.fetch()
      committed = response.ok()
      await route.abort('connectionreset')
    }, { times: 1 })
    const order = page.getByRole('list', { name: 'Photo order' })
    await order.getByText('Photo 2', { exact: true }).dragTo(order.getByText('Photo 1 · Cover', { exact: true }))
    await expect(page.getByText('Photo order could not be confirmed')).toBeVisible()
    expect(committed).toBeTruthy()
    const saved = await read<Listing>(context, path)
    expect(saved.photos.map(({ id }) => id)).toEqual([before.photos[1].id, before.photos[0].id])
    await context.setOffline(true)
    await expect(page.getByRole('heading', { name: 'Refreshing access' })).toBeVisible()
    await context.setOffline(false)
    await expect(page.getByRole('button', { name: 'Retry photo order' })).toBeVisible()
    await page.getByRole('button', { name: 'Retry photo order' }).click()
    await expect(page.getByText('Photo order saved.')).toBeVisible()
    expect((await read<Listing>(context, path)).revision).toBe(saved.revision)
    await page.reload()
    const preview = page.getByRole('complementary', { name: 'Listing preview' })
    await expect(preview.getByRole('img', { name: title + ' · preview photo 1' })).toHaveAttribute('src', saved.photos[0].thumbnailUrl ?? saved.photos[0].url)

    await order.getByRole('button', { name: 'Move photo 2 earlier' }).press('Enter')
    await expect(page.getByText('Photo order saved.')).toBeVisible()
    await expect(order.getByRole('button', { name: 'Move photo 1 earlier' })).toBeFocused()
    expect((await read<Listing>(context, path)).photos.map(({ id }) => id)).toEqual(before.photos.map(({ id }) => id))
    await page.screenshot({ path: testInfo.outputPath('studio-photos-desktop.png'), animations: 'disabled' })

    await page.getByRole('button', { name: 'Item details', exact: true }).click()
    const price = page.getByLabel('Price (AUD)')
    await price.fill('-1')
    await expect(price).toHaveAttribute('aria-invalid', 'true')
    await expect(page.getByText('Draft could not be saved', { exact: true })).toBeVisible()
    expect((await read<Listing>(context, path)).priceMinor).toBe(4900)
    await price.fill('49.00')
    await expect(page.getByText('Draft saved', { exact: true })).toBeVisible()
    await page.getByLabel('Listing type').selectOption('bundle')
    await addBundleItem(page, 'Study lamp', before.photos[0].id, 'A scratch on the base.')
    await addBundleItem(page, 'Reading chair', before.photos[1].id, 'A mark on the fabric.')
    const bundlePreview = preview.getByRole('region', { name: 'Bundle contents' })
    await expect(bundlePreview.getByText('A scratch on the base.', { exact: true })).toBeVisible()
    await expect(bundlePreview.getByText('A mark on the fabric.', { exact: true })).toBeVisible()
    await expect(preview.getByText('Bundle total')).toBeVisible()
    await expect(preview.getByText('$49.00')).toBeVisible()
    await preview.getByText('Buyer details', { exact: true }).click()
    await expect(preview.getByText('Weekend', { exact: true })).toBeVisible()
    await expect(preview.getByText(zone.name, { exact: true })).toBeVisible()
    await expect.poll(async () => (await read<Listing>(context, path)).bundleItems?.map(({ name }) => name)).toEqual(['Study lamp', 'Reading chair'])
    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await expect(page.getByRole('region', { name: 'Items in this bundle' }).getByText('A mark on the fabric.')).toBeVisible()
    await page.setViewportSize({ width: 320, height: 844 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
    await page.screenshot({ path: testInfo.outputPath('studio-bundle-review-320.png'), animations: 'disabled', fullPage: true })
  } finally {
    await context.close()
  }
})

test('Seller inventory keeps title search and sorting across paginated Back, and evidence keeps its cutoff', async ({ browser }, testInfo) => {
  const context = await browser.newContext({ baseURL: origin, viewport: { width: 1280, height: 860 } })
  const moderator = await browser.newContext({ baseURL: origin })
  try {
    await register(context)
    await verifyRunProof(moderator.request)
    await post(moderator, '/session/demo', { data: { role: 'moderator' } })
    const oldestTitle = 'Amber chair'
    const newestTitle = 'Zebra chair'
    await post(context, '/studio/listings', { data: { title: oldestTitle, priceMinor: 2100 } })
    for (let index = 0; index < 11; index++) {
      await post(context, '/studio/listings', { data: { title: 'Spare desk ' + index } })
    }
    await post(context, '/studio/listings', { data: { title: newestTitle, priceMinor: 900 } })
    const { zones } = await read<CatalogOptions>(context, '/catalog/options')
    const zone = zones.find((entry) => !entry.communityId)!
    for (const title of ['Linen lamp', 'Cedar lamp']) {
      const draft = await post<Listing>(context, '/studio/listings', { data: {
        title, description: 'Synthetic lamp for a seller evidence record.', priceMinor: 2100,
        condition: 'good', categoryId: 'home', defects: 'One mark on the base.', pickupZoneId: zone.id,
      } })
      const pictured = await upload(context, draft, 'lamp')
      const submitted = await post<Listing>(context, '/studio/listings/' + pictured.id + '/submit', { data: {} }, pictured.revision)
      const review = '/review/listings/' + pictured.id
      const assigned = await post<Listing>(moderator, review + '/assign', { data: {} }, submitted.revision)
      await post(moderator, review + '/approve', { data: {} }, assigned.revision)
    }

    const page = await context.newPage()
    await page.goto('/seller?stage=drafts')
    const inventory = page.getByRole('region', { name: 'Your inventory' })
    const search = inventory.getByRole('searchbox', { name: 'Search loaded listings' })
    const sort = inventory.getByRole('combobox', { name: 'Sort loaded listings' })
    await search.fill('CHAIR')
    await sort.selectOption('price-high')
    await expect(inventory.getByText('Showing 1 of 12 loaded listings')).toBeVisible()
    const more = inventory.getByRole('button', { name: 'Load more listings' })
    await more.press('Enter')
    const listings = inventory.getByRole('list', { name: 'Drafts & review listings' })
    const titles = listings.getByRole('link')
    await expect(titles).toHaveText([oldestTitle, newestTitle])
    const oldest = listings.getByRole('link', { name: oldestTitle })
    await oldest.press('Enter')
    await expect(page.getByRole('heading', { name: oldestTitle, level: 1 })).toBeVisible()
    await page.goBack()
    await expect(search).toHaveValue('CHAIR')
    await expect(sort).toHaveValue('price-high')
    await expect(titles).toHaveText([oldestTitle, newestTitle])
    await expect(oldest).toBeFocused()
    await expect(page).toHaveURL(origin + '/seller?stage=drafts')

    const reportResponse = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/v2/me/seller/metrics' && response.ok())
    await page.getByRole('link', { name: 'Analytics', exact: true }).click()
    const report = await (await reportResponse).json() as SellerReport
    const evidence = page.getByRole('region', { name: 'Published listing records' })
    await expect(evidence.getByText('2 records loaded')).toBeVisible()
    const searchRecords = evidence.getByRole('searchbox', { name: 'Search loaded records' })
    const sortRecords = evidence.getByRole('combobox', { name: 'Sort loaded records' })
    await sortRecords.selectOption('title')
    await expect(evidence.getByRole('listitem').first().getByText('Cedar lamp')).toBeVisible()
    await searchRecords.fill('Linen')
    await expect(evidence.getByText('Showing 1 of 2 loaded records')).toBeVisible()
    await expect(evidence.getByText('Cedar lamp')).toHaveCount(0)
    await evidence.getByRole('link', { name: 'Listing details' }).press('Enter')
    await expect(page.getByRole('heading', { name: 'Linen lamp', level: 1 })).toBeVisible()
    const refreshed = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/v2/me/seller/metrics/published-listings' && response.ok())
    await page.goBack()
    expect(new URL((await refreshed).url()).searchParams.get('observationCutoff')).toBe(report.observationCutoff)
    await expect(searchRecords).toHaveValue('Linen')
    await expect(evidence.getByRole('link', { name: 'Listing details' })).toBeFocused()
    await page.setViewportSize({ width: 320, height: 844 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
    await page.screenshot({ path: testInfo.outputPath('seller-evidence-320.png'), animations: 'disabled', fullPage: true })
  } finally {
    await Promise.all([context.close(), moderator.close()])
  }
})
