import { expect, test } from '@playwright/test'
import type { BrowserContext } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import type { Listing } from '../../next/catalogue'
import type { SellerEvidencePage, SellerReport } from '../../next/seller-wire.generated'
import type { TradeView } from '../../next/trade-wire.generated'
import { nextTestOrigin as origin, verifyRunProof } from './run-proof'

async function command<T>(context: BrowserContext, path: string, input: object, revision?: number) {
  const session = await context.request.get('/api/v2/session')
  expect(session.ok()).toBeTruthy()
  const { csrfToken } = await session.json()
  const response = await context.request.post('/api/v2' + path, {
    headers: {
      Origin: origin, 'X-CSRF-Token': csrfToken, 'Idempotency-Key': randomUUID(),
      ...(revision === undefined ? {} : { 'If-Match': `"${revision}"` }),
    },
    ...input,
  })
  expect(response.ok(), path + ' returned ' + response.status()).toBeTruthy()
  return await response.json() as T
}

async function register(context: BrowserContext, role: string, token: string) {
  await verifyRunProof(context.request)
  await command(context, '/session/register', { data: {
    email: `seller-centre-${role}-${token}@demo.invalid`, password: randomUUID(), displayName: 'Seller Centre Test ' + role,
  } })
}

async function publish(seller: BrowserContext, moderator: BrowserContext, title: string, photo: Buffer) {
  const item = await command<Listing>(seller, '/studio/listings', { data: {
    title, description: 'Synthetic seller inventory and metrics journey.', defects: 'Small mark on the base.',
    condition: 'good', priceMinor: 3500, categoryId: 'home', scope: 'public',
    pickupZoneId: '00000000-0000-4000-8000-000000000201', pickupPreference: 'flexible',
  } })
  const studio = '/studio/listings/' + item.id
  const pictured = await command<Listing>(seller, studio + '/photos', {
    multipart: { file: { name: 'lamp.jpg', mimeType: 'image/jpeg', buffer: photo } },
  }, item.revision)
  const submitted = await command<Listing>(seller, studio + '/submit', { data: {} }, pictured.revision)
  const review = '/review/listings/' + item.id
  const assigned = await command<Listing>(moderator, review + '/assign', { data: {} }, submitted.revision)
  return command<Listing>(moderator, review + '/approve', { data: {} }, assigned.revision)
}

test('Seller Centre exposes owned inventory, a fixed report, and keyboard-accessible metric records', async ({ browser }, testInfo) => {
  const seller = await browser.newContext({ baseURL: origin, viewport: { width: 1280, height: 720 } })
  const buyer = await browser.newContext({ baseURL: origin })
  const moderator = await browser.newContext({ baseURL: origin })
  try {
    const token = randomUUID().slice(0, 12)
    await register(seller, 'seller', token)
    await register(buyer, 'buyer', token)
    await verifyRunProof(moderator.request)
    await command(moderator, '/session/demo', { data: { role: 'moderator' } })
    const title = 'Seller Centre handoff ' + token
    const draftTitle = 'Seller Centre draft ' + token
    const heldTitle = 'Seller Centre reserved item ' + token
    const renamedTitle = 'Seller Centre renamed item ' + token
    await command<Listing>(seller, '/studio/listings', { data: { title: draftTitle } })
    for (let index = 1; index <= 12; index++) {
      await command<Listing>(seller, '/studio/listings', { data: { title: `Seller Centre newer draft ${index} ${token}` } })
    }
    const lamp = await readFile(new URL('../../../deploy/next/fixtures/lamp.jpg', import.meta.url))
    const approved = await publish(seller, moderator, title, lamp)
    const heldListing = await publish(seller, moderator, heldTitle, lamp)
    for (let index = 1; index <= 11; index++) {
      await publish(seller, moderator, `Seller Centre newer publication ${index} ${token}`, lamp)
    }
    await command<TradeView>(buyer, '/listings/' + heldListing.id + '/reserve', { data: {} }, heldListing.revision)
    const trade = await command<TradeView>(buyer, '/listings/' + approved.id + '/reserve', { data: {} }, approved.revision)
    const handoff = await command<TradeView>(seller, '/trades/' + trade.id + '/handoff', { data: {} }, trade.version)
    await command<TradeView>(buyer, '/trades/' + trade.id + '/complete', { data: {} }, handoff.version)

    const page = await seller.newPage()
    await page.goto('/seller')
    await expect(page.getByRole('heading', { name: 'Seller Centre' })).toBeVisible()
    await expect(page.getByText('Demo account', { exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: 'View offers' })).toHaveAttribute('href', '/offers')
    await expect(page.getByRole('link', { name: 'Trade history', exact: true })).toHaveAttribute('href', '/trades')
    const inventory = page.getByRole('region', { name: 'Your inventory' })
    await inventory.getByRole('link', { name: 'Drafts & review' }).press('Enter')
    const draftLink = inventory.getByRole('link', { name: draftTitle })
    const inventoryMore = inventory.getByRole('button', { name: 'Load more listings' })
    await expect(inventoryMore).toBeVisible()
    await expect(draftLink).toHaveCount(0)
    await inventoryMore.press('Enter')
    const studioChunk = (url: URL) => /\/assets\/studio-[^/]+\.js$/.test(url.pathname)
    let releaseStudio = () => {}
    const heldStudio = new Promise<void>((resolve) => { releaseStudio = resolve })
    await page.route(studioChunk, async (route) => { await heldStudio; await route.continue() }, { times: 1 })
    try {
      const loadingStudio = page.waitForRequest((request) => studioChunk(new URL(request.url())))
      await draftLink.press('Enter')
      await expect(page).toHaveURL(/\/studio\/[0-9a-f-]+$/)
      await loadingStudio
      await expect(page.getByRole('heading', { name: draftTitle, level: 1 })).toHaveCount(0)
      const restoringInventory = page.waitForRequest((request) => {
        const url = new URL(request.url())
        return url.pathname === '/api/v2/me/seller/inventory' && url.searchParams.get('stage') === 'drafts' && url.searchParams.has('before')
      })
      await page.goBack()
      await restoringInventory
      await expect(draftLink).toBeFocused()
    } finally {
      releaseStudio()
    }
    await inventory.getByRole('link', { name: 'Sold', exact: true }).click()
    await expect(inventory.getByRole('link', { name: title })).toBeVisible()
    await expect(inventory.getByRole('link', { name: 'Trade details' })).toHaveAttribute('href', '/trades/' + trade.id)

    const readingReport = page.waitForResponse((response) => response.url().includes('/me/seller/metrics?days=30') && response.ok())
    await page.getByRole('link', { name: 'Analytics', exact: true }).click()
    const response = await readingReport
    expect(response.headers()['cache-control']).toContain('private, no-store')
    const report = await response.json() as SellerReport
    expect([report.publishedListings, report.acceptedReservations, report.completedTrades, report.itemsRecirculated]).toEqual([13, 2, 1, 1])
    const analytics = page.getByRole('region', { name: 'Selling analytics' })
    await expect(analytics.getByText('No acceptances in this cohort')).toBeVisible()
    const publications = analytics.getByRole('region', { name: 'Published listing records' })
    await expect(publications.getByText('Current listing title', { exact: true })).toHaveCount(12)
    await expect(analytics.locator('time').nth(1)).toHaveAttribute('datetime', report.observationCutoff)
    await expect(analytics.locator('time').nth(1)).toContainText('UTC')
    const metrics = analytics.getByRole('list', { name: 'Activity metrics' })
    const olderPublication = publications.getByRole('listitem').filter({ hasText: title }).getByRole('link', { name: 'Listing details' })
    await expect(olderPublication).toHaveCount(0)
    await publications.getByRole('button', { name: 'Load more records' }).press('Enter')
    await olderPublication.press('Enter')
    await expect(page).toHaveURL(origin + '/studio/' + approved.id)
    await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible()
    const restoringEvidence = page.waitForRequest((request) => {
      const url = new URL(request.url())
      return url.pathname === '/api/v2/me/seller/metrics/published-listings' && url.searchParams.has('before') &&
        url.searchParams.get('observationCutoff') === report.observationCutoff
    })
    await page.goBack()
    await restoringEvidence
    await expect(olderPublication).toBeFocused()
    const readingCompleted = page.waitForResponse((request) => request.url().includes('/me/seller/metrics/completed-trades?') && request.ok())
    await metrics.getByRole('link', { name: /^Completed trades/ }).press('Enter')
    const completedResponse = await readingCompleted
    expect(new URL(completedResponse.url()).searchParams.get('observationCutoff')).toBe(report.observationCutoff)
    const complete = await completedResponse.json() as SellerEvidencePage
    const completed = analytics.getByRole('region', { name: 'Completed trade records' })
    await expect(completed.getByRole('heading')).toBeFocused()
    await expect(completed.getByText(title)).toBeVisible()
    await expect(completed.getByRole('link', { name: 'Trade details' })).toHaveAttribute('href', '/trades/' + trade.id)
    await page.screenshot({ path: testInfo.outputPath('seller-centre-desktop.png'), animations: 'disabled', fullPage: true })

    const direct = '/api/v2/me/seller/metrics/completed-trades/' + complete.items[0].id + '?' + new URLSearchParams({
      observationCutoff: report.observationCutoff,
    })
    expect((await buyer.request.get(direct)).status()).toBe(404)
    expect((await buyer.request.get('/api/v2/me/trades/' + trade.id)).ok()).toBeTruthy()
    expect((await moderator.request.get('/api/v2/me/seller/metrics')).status()).toBe(403)

    const acceptedTile = metrics.getByRole('link', { name: /^Accepted reservations/ })
    await acceptedTile.click()
    const accepted = analytics.getByRole('region', { name: 'Reservation acceptance records' })
    await accepted.getByRole('listitem').filter({ hasText: heldTitle }).getByRole('link', { name: 'Trade details' }).click()
    const tradePanel = page.getByRole('region', { name: 'Trade details' })
    await tradePanel.getByRole('button', { name: 'Cancel reservation' }).click()
    await page.getByRole('dialog', { name: 'Cancel reservation' }).getByRole('button', { name: 'Confirm cancellation' }).click()
    await expect(tradePanel.getByText('Cancelled', { exact: true })).toBeVisible()
    await page.goBack()

    await metrics.getByRole('link', { name: /^Published listings/ }).click()
    await publications.getByRole('listitem').filter({ hasText: heldTitle }).getByRole('link', { name: 'Listing details' }).click()
    await page.getByRole('button', { name: 'Item details', exact: true }).click()
    const saving = page.waitForResponse((entry) => entry.url().endsWith('/studio/listings/' + heldListing.id) &&
      entry.request().method() === 'PATCH' && entry.ok())
    await page.getByLabel('Item title').fill(renamedTitle)
    await saving
    await expect(page.getByRole('heading', { name: renamedTitle, level: 1 })).toBeVisible()
    await page.goBack()
    await expect(publications.getByRole('listitem').filter({ hasText: renamedTitle }).getByText('Current listing title')).toBeVisible()
    await acceptedTile.click()
    await expect(accepted.getByText(heldTitle, { exact: true })).toBeVisible()
    await expect(accepted.getByText(renamedTitle, { exact: true })).toHaveCount(0)
    await expect(analytics.locator('time').nth(1)).toHaveAttribute('datetime', report.observationCutoff)

    await page.setViewportSize({ width: 390, height: 844 })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await metrics.getByRole('link', { name: /^Items recirculated/ }).click()
    const recirculation = analytics.getByRole('region', { name: 'Recirculated item records' })
    await expect(recirculation.getByText('1 item', { exact: true })).toBeVisible()
    const cards = metrics.getByRole('link')
    expect((await cards.nth(0).boundingBox())?.y).toBe((await cards.nth(1).boundingBox())?.y)
    expect((await cards.nth(2).boundingBox())?.y).toBe((await cards.nth(3).boundingBox())?.y)
    await page.screenshot({ path: testInfo.outputPath('seller-centre-mobile.png'), animations: 'disabled', fullPage: true })
    await page.setViewportSize({ width: 320, height: 844 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)

    await metrics.getByRole('link', { name: /^Completed trades/ }).click()
    await expect(completed.getByText(title, { exact: true })).toBeVisible()
    await completed.getByRole('link', { name: 'Trade details' }).click()
    await tradePanel.getByRole('button', { name: 'Hide trade history' }).click()
    await page.getByRole('dialog', { name: 'Hide trade history' }).getByRole('button', { name: 'Confirm hide' }).click()
    await expect(page).toHaveURL(origin + '/trades')

    const completedPath = (url: URL) => url.pathname === '/api/v2/me/seller/metrics/completed-trades'
    let release = () => {}
    const heldRead = new Promise<void>((resolve) => { release = resolve })
    await page.route(completedPath, async (route) => { await heldRead; await route.continue() }, { times: 1 })
    const rereading = page.waitForRequest((request) => completedPath(new URL(request.url())))
    try {
      await page.evaluate(() => window.history.go(-2))
      await rereading
      await expect(completed.getByText('Loading metric records')).toBeVisible()
      await expect(completed.getByText(title, { exact: true })).toHaveCount(0)
      await expect(completed.getByRole('link', { name: 'Trade details' })).toHaveCount(0)
    } finally {
      release()
    }
    await expect(completed.getByText('Hidden trade', { exact: true })).toBeVisible()
    await expect(completed.getByRole('link', { name: 'Trade details' })).toHaveCount(0)
    await expect(completed.getByRole('heading')).toBeFocused()
  } finally {
    await Promise.all([seller, buyer, moderator].map((context) => context.close()))
  }
})
