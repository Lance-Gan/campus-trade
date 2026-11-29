import { expect, test } from '@playwright/test'
import type { Browser, BrowserContext, Locator, Page, ViewportSize } from '@playwright/test'
import { fileURLToPath } from 'node:url'

import { nextTestOrigin as testOrigin, verifyRunProof } from './run-proof'
const campusTitle = 'Campus studio reading pair'
const sellerAsset = fileURLToPath(new URL('../../../deploy/next/fixtures/backpack.jpg', import.meta.url))
const secondSellerAsset = fileURLToPath(new URL('../../../deploy/next/fixtures/books.jpg', import.meta.url))
const demoCampuses = {
  Southbank: 'Southbank Campus (demo)',
  Northbank: 'Northbank Campus (demo)',
}

test.beforeEach(async ({ context }, testInfo) => {
  const runId = await verifyRunProof(context.request)
  testInfo.annotations.push({ type: 'next-run-id', description: runId })
  await testInfo.attach('run-id.json', { body: Buffer.from(JSON.stringify({ runId })), contentType: 'application/json' })
})

async function verifiedContext(browser: Browser, viewport?: ViewportSize): Promise<BrowserContext> {
  const context = await browser.newContext({ baseURL: testOrigin, viewport })
  try {
    await verifyRunProof(context.request)
    return context
  } catch (failure) {
    await context.close()
    throw failure
  }
}

async function signIn(page: Page, role: 'buyer' | 'seller' | 'moderator', destination: string) {
  await page.goto('/sign-in?returnTo=' + encodeURIComponent(destination))
  await page.getByRole('button', { name: 'Sign in as demo ' + role }).click()
  await expect(page).toHaveURL(testOrigin + destination)
}

async function searchFor(page: Page, title: string) {
  await page.getByRole('textbox', { name: 'Search listings' }).fill(title)
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await expect(page).toHaveURL(/\?q=/)
}

async function presentInViewport(locator: Locator, height: number) {
  await expect(locator).toBeVisible()
  const area = await locator.boundingBox()
  expect(area).not.toBeNull()
  expect(area!.y).toBeGreaterThanOrEqual(0)
  expect(area!.y + area!.height).toBeLessThanOrEqual(height)
}

for (const viewport of [{ width: 1280, height: 720 }, { width: 390, height: 844 }]) {
  test('guest first useful result at ' + viewport.width, async ({ page }, testInfo) => {
    await page.setViewportSize(viewport)
    const start = Date.now()
    await page.goto('/')
    const card = page.getByRole('article').first()
    const result = card.getByRole('link')
    await expect(result).toBeVisible({ timeout: 18_000 })
    const firstTitle = await result.innerText()
    expect(firstTitle).not.toEqual('')
    await presentInViewport(result, viewport.height)
    await presentInViewport(card.locator('img'), viewport.height)
    await presentInViewport(card.locator('.condition-label'), viewport.height)
    await presentInViewport(card.locator('.card-title-row strong'), viewport.height)
    expect(await card.locator('.card-title-row strong').innerText()).toMatch(/^\$\d/)
    await presentInViewport(card.locator('.card-meta'), viewport.height)
    await presentInViewport(card.getByText(/verified trade/), viewport.height)
    await expect.poll(() => card.locator('img').evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width)
    await page.screenshot({ path: testInfo.outputPath('explore-' + viewport.width + '.png'), animations: 'disabled' })
    await result.click()
    await expect(page.getByRole('heading', { level: 1, name: firstTitle })).toBeVisible()
    const firstActionMs = Date.now() - start
    expect(firstActionMs, 'Opened an eligible item with visible pickup and reliability within 20 seconds').toBeLessThan(20_000)
    await testInfo.attach('first-action.json', { body: Buffer.from(JSON.stringify({ viewport, firstActionMs })), contentType: 'application/json' })
    await page.goBack()
    await searchFor(page, firstTitle)
    const filteredItem = page.getByRole('link', { name: firstTitle, exact: true })
    const filters = page.getByRole('button', { name: 'Filters' })
    await filters.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('dialog', { name: 'Filters' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(filters).toBeFocused()
    await filteredItem.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { level: 1, name: firstTitle })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Back to listings' })).toHaveAttribute('href', '/?' + new URLSearchParams({ q: firstTitle }))
    await page.getByRole('link', { name: 'Preview Deal Room' }).click()
    await expect(page.getByRole('heading', { name: 'Deal Room preview' })).toBeVisible()
    await expect(page.getByText('Read-only demo', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: /send|accept|reserve/i })).toHaveCount(0)
    await page.screenshot({ path: testInfo.outputPath('deal-room-preview-' + viewport.width + '.png'), animations: 'disabled' })
    await page.goBack()
    await expect(page.getByRole('heading', { level: 1, name: firstTitle })).toBeVisible()
    await page.goBack()
    await expect(page.getByRole('textbox', { name: 'Search listings' })).toHaveValue(firstTitle)
    await expect(filteredItem).toBeFocused()
  })
}

test('keyboard activates the current listing after filtering during a pending search', async ({ page }) => {
  await page.goto('/')
  const title = await page.getByRole('article').first().getByRole('link').innerText()
  const result = page.getByRole('link', { name: title, exact: true })
  let markRequested!: () => void
  const requested = new Promise<void>(resolve => { markRequested = resolve })
  let release!: () => void
  const pending = new Promise<void>(resolve => { release = resolve })
  const filteredRequest = (url: URL) => url.pathname === '/api/v2/listings' && url.searchParams.get('q') === title
  // Delay the real request so a keyboard user can open and dismiss Filters during the change.
  await page.route(filteredRequest, async route => { markRequested(); await pending; await route.continue() })
  try {
    const input = page.getByRole('textbox', { name: 'Search listings' })
    await input.fill(title)
    const oldResultStillActive = await input.evaluate(element => {
      const form = (element as HTMLInputElement).form!
      form.requestSubmit()
      return document.querySelector('.card-grid article a') !== null
    })
    expect(oldResultStillActive, 'Withdraw previous result links in the submission event').toBe(false)
    await requested
    await expect(page.getByRole('status').filter({ hasText: 'Loading listings' })).toBeVisible()
    await expect(result).toHaveCount(0)
    const filters = page.getByRole('button', { name: 'Filters', exact: true })
    await filters.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('dialog', { name: 'Filters' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(filters).toBeFocused()
  } finally {
    release()
  }
  await result.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible()
})

test('guest scopes show curated demo only and preserve authorised reads', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('link', { name: campusTitle, exact: true })).toHaveCount(0)
  const scopes = page.getByRole('navigation', { name: 'Marketplace scope' })
  await scopes.getByRole('link', { name: 'Nearby' }).click()
  await expect(page.getByRole('heading', { name: 'Listings near you' })).toBeVisible()
  await expect(page.getByRole('link', { name: campusTitle, exact: true })).toHaveCount(0)
  await scopes.getByRole('link', { name: 'My Campus' }).click()
  await expect(page.getByText('Sample listings only. This preview gives no private campus access.')).toBeVisible()
  await page.getByRole('link', { name: campusTitle, exact: true }).click()
  await expect(page).toHaveURL(/\?demo=true/)
  await expect(page.getByRole('heading', { level: 1, name: campusTitle })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Make offer' })).toHaveCount(0)
  const privateLink = new URL(page.url()).pathname
  const campusId = privateLink.split('/').at(-1)
  expect(campusId).toBeTruthy()
  expect((await page.request.get('/api/v2' + privateLink)).status()).toBe(404)
  await page.goto(privateLink)
  await expect(page.getByRole('heading', { name: 'This listing is unavailable' })).toBeVisible()
})

async function studioPhoto(page: Page, file: string, crop = false) {
  await page.getByLabel('Choose a listing photo', { exact: true }).setInputFiles(file)
  const modal = page.getByRole('dialog', { name: 'Prepare listing photo' })
  await expect(modal).toBeVisible()
  if (crop) {
    await modal.getByRole('slider', { name: 'Crop zoom' }).press('ArrowRight')
    await expect.poll(() => modal.getByRole('img').evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true)
  }
  await modal.getByRole('button', { name: crop ? 'Crop and upload' : 'Upload original' }).click()
  await expect(modal).toHaveCount(0)
}

test('two-context real offer accepted after draft, upload retry and moderation', async ({ browser }, testInfo) => {
  const title = 'Bridge studio sample ' + Date.now().toString(36)
  const contexts: BrowserContext[] = []
  async function separatePage(viewport = { width: 1280, height: 720 }) {
    const context = await verifiedContext(browser, viewport)
    contexts.push(context)
    return { context, page: await context.newPage() }
  }
  try {
    const { context: sellerContext, page: seller } = await separatePage({ width: 390, height: 844 })
    await signIn(seller, 'seller', '/studio')
    await seller.getByRole('button', { name: 'Create listing' }).click()
    await expect(seller).toHaveURL(/\/studio\/[0-9a-f-]+$/)
    const studioPath = new URL(seller.url()).pathname
    const id = studioPath.split('/').at(-1)
    expect(id).toBeTruthy()
    const studioApi = '/api/v2/studio/listings/' + id

    const fileInput = seller.getByLabel('Choose a listing photo', { exact: true })
    await fileInput.setInputFiles({ name: 'invalid-fixture.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('This synthetic fixture is not an image.') })
    const crop = seller.getByRole('dialog', { name: 'Prepare listing photo' })
    await expect(crop).toBeVisible()
    await crop.getByRole('button', { name: 'Upload original' }).click()
    await expect(seller.getByRole('button', { name: 'Retry upload' })).toBeVisible()
    const rejection = seller.waitForResponse((response) => response.url().endsWith(studioApi + '/photos') && response.request().method() === 'POST')
    await seller.getByRole('button', { name: 'Retry upload' }).click()
    expect((await rejection).ok()).toBeFalsy()
    await seller.getByRole('button', { name: 'Dismiss upload' }).click()
    await studioPhoto(seller, sellerAsset)
    await expect(seller.getByText('Photo 1 · Cover', { exact: true })).toBeVisible()
    await studioPhoto(seller, secondSellerAsset, true)
    await expect(seller.getByRole('button', { name: 'Move photo 2 earlier' })).toBeEnabled()
    const beforePhotos = await (await seller.request.get(studioApi)).json()
    await seller.getByRole('button', { name: 'Move photo 2 earlier' }).click()
    await expect.poll(async () => (await (await seller.request.get(studioApi)).json()).photos[0].id).toBe(beforePhotos.photos[1].id)

    await seller.getByRole('button', { name: 'Continue' }).click()
    await seller.getByLabel('Item title').fill(title)
    await seller.getByLabel('Description', { exact: true }).fill('Two real upload fixtures and a synthetic pickup description.')
    await seller.getByRole('combobox', { name: 'Category' }).selectOption({ label: 'Furniture' })
    await seller.getByRole('combobox', { name: 'Condition' }).selectOption({ label: 'Good' })
    await seller.getByLabel('Reported defects').fill('A small scuff on the side.')
    await seller.getByLabel('Price (AUD)').fill('47.25')
    await expect(seller.getByText('Draft saved', { exact: true })).toBeVisible()
    const scratchTitle = title + ' unsent'
    await seller.getByLabel('Item title').fill(scratchTitle)
    await sellerContext.setOffline(true)
    await expect(seller.getByRole('heading', { name: 'Refreshing access' })).toBeVisible()
    await expect(seller.getByLabel('Item title')).toHaveCount(0)
    const persisted = await seller.request.get(studioApi)
    expect((await persisted.json()).title).toBe(title)
    await sellerContext.setOffline(false)
    await expect(seller.getByLabel('Item title')).toHaveValue(scratchTitle)
    await seller.getByLabel('Item title').fill(title)
    await expect(seller.getByText('Draft saved', { exact: true })).toBeVisible()
    await seller.getByRole('button', { name: 'Photos', exact: true }).click()
    await seller.getByLabel('Choose a listing photo', { exact: true }).setInputFiles(sellerAsset)
    await expect(seller.getByRole('dialog', { name: 'Prepare listing photo' })).toBeVisible()
    await sellerContext.setOffline(true)
    await expect(seller.getByRole('heading', { name: 'Refreshing access' })).toBeVisible()
    await expect(seller.getByRole('dialog', { name: 'Prepare listing photo' })).toHaveCount(0)
    await sellerContext.setOffline(false)
    await seller.getByRole('button', { name: 'Review selected photo' }).click()
    await expect(seller.getByRole('dialog', { name: 'Prepare listing photo' })).toBeVisible()
    await seller.getByRole('button', { name: 'Close Prepare listing photo' }).click()
    await seller.getByRole('button', { name: 'Pickup', exact: true }).click()
    const zone = seller.getByLabel('Public pickup area')
    await expect.poll(() => zone.locator('option').count()).toBeGreaterThan(1)
    await zone.selectOption({ index: 1 })
    await expect(seller.getByText('Draft saved', { exact: true })).toBeVisible()
    await seller.screenshot({ path: testInfo.outputPath('mobile-studio.png'), animations: 'disabled' })

    const { page: resumed } = await separatePage()
    await signIn(resumed, 'seller', studioPath)
    await expect(resumed.getByText('Photo 1 · Cover', { exact: true })).toBeVisible()
    await expect(resumed.getByRole('button', { name: 'Move photo 2 earlier' })).toBeEnabled()
    await resumed.getByRole('button', { name: 'Item details' }).click()
    await expect(resumed.getByLabel('Item title')).toHaveValue(title)
    await expect(resumed.getByLabel('Price (AUD)')).toHaveValue('47.25')
    await resumed.getByLabel('Price (AUD)').fill('-1')
    await resumed.getByRole('button', { name: 'Review', exact: true }).click()
    await resumed.getByRole('button', { name: 'Submit for review' }).click()
    await expect(resumed.getByRole('alert')).toContainText('Complete item details')
    await expect(resumed.getByLabel('Reported defects')).toHaveValue('A small scuff on the side.')
    await resumed.getByLabel('Price (AUD)').fill('47.25')
    await resumed.getByRole('button', { name: 'Review', exact: true }).click()
    await resumed.getByRole('button', { name: 'Submit for review' }).click()
    await expect(resumed.getByRole('heading', { name: 'Pending listing' })).toBeVisible()

    const { page: guest } = await separatePage()
    await guest.goto('/listings/' + id)
    await expect(guest.getByRole('heading', { level: 1, name: 'This listing is unavailable' })).toBeVisible()
    const { page: moderator } = await separatePage()
    await signIn(moderator, 'moderator', '/review')
    await moderator.goto('/studio')
    await expect(moderator).toHaveURL(testOrigin + '/review')
    await expect(moderator.getByRole('link', { name: 'List an item', exact: true })).toHaveCount(0)
    const queued = moderator.getByRole('listitem').filter({ has: moderator.getByRole('heading', { name: title, exact: true }) })
    await queued.getByRole('button', { name: 'Assign to me' }).click()
    await expect(moderator.getByRole('heading', { level: 1, name: title })).toBeVisible()
    await expect.poll(() => moderator.locator('.review-photos img').count()).toBe(2)
    await moderator.getByRole('button', { name: 'Approve listing' }).click()
    await moderator.getByRole('button', { name: 'Confirm approval' }).click()
    await expect(moderator.getByText('Listing approved.', { exact: true })).toBeVisible()
    await guest.goto('/listings/' + id)
    await expect(guest.getByRole('heading', { level: 1, name: title })).toBeVisible()
    await resumed.goto(studioPath)
    await resumed.getByRole('button', { name: 'Review', exact: true }).click()
    await guest.bringToFront()
    await resumed.getByRole('button', { name: 'Hide listing' }).click()
    await resumed.getByRole('button', { name: 'Confirm hide' }).click()
    await expect(guest.getByRole('heading', { name: 'This listing is unavailable' })).toBeVisible({ timeout: 9000 })
    await expect(guest.getByRole('heading', { level: 1, name: title })).toHaveCount(0)
    await resumed.getByRole('button', { name: 'Relist item' }).click()
    await expect(resumed.getByText('Listing is open for discovery.', { exact: true })).toBeVisible()

    const { page: buyer } = await separatePage()
    await buyer.goto('/')
    await searchFor(buyer, title)
    await buyer.getByRole('link', { name: title, exact: true }).click()
    await expect(buyer.getByRole('heading', { level: 1, name: title })).toBeVisible()
    await buyer.getByRole('link', { name: 'Make offer' }).click()
    await buyer.getByRole('button', { name: 'Sign in as demo buyer' }).click()
    const offer = buyer.getByRole('dialog', { name: 'Make an offer' })
    await offer.getByLabel('Offer amount (AUD)').fill('42.15')
    await offer.getByRole('button', { name: 'Send offer' }).click()
    await expect(buyer.getByText('Your offer was sent.', { exact: false })).toBeVisible()
    await buyer.getByRole('link', { name: 'View your offers', exact: true }).click()
    const sent = buyer.getByRole('listitem').filter({ has: buyer.getByRole('heading', { name: title, exact: true }) })
    await expect(sent).toContainText('Open')
    await expect(sent).toContainText('$42.15')

    await resumed.goto('/offers')
    const received = resumed.getByRole('listitem').filter({ has: resumed.getByRole('heading', { name: title, exact: true }) })
    await received.getByRole('button', { name: 'Accept and reserve' }).click()
    await resumed.getByRole('button', { name: 'Confirm reservation' }).click()
    await expect(received).toContainText('Item reserved for the buyer')
    await expect(received).toContainText('Reservation deadline')
    await buyer.reload()
    await expect(sent).toContainText('Reserved for you')
    await expect(sent).toContainText('$42.15')
    await sent.getByRole('button', { name: 'View trade timeline' }).click()
    await expect(sent.getByRole('list', { name: 'Trade timeline' })).toContainText('Item reserved')
    await expect(sent.getByRole('list', { name: 'Trade timeline' }).locator('time')).toHaveAttribute('datetime', /^\d{4}-/)
    await buyer.screenshot({ path: testInfo.outputPath('accepted-reservation.png'), animations: 'disabled' })

    const response = await buyer.request.get('/api/v2/me/offers')
    expect(response.ok()).toBeTruthy()
    const rows = (await response.json()) as { listingId: string; tradeId: string; amountMinor: number; state: string; side: string }[]
    const accepted = rows.filter((row) => row.listingId === id && row.state === 'ACCEPTED')
    expect(accepted).toHaveLength(1)
    expect(accepted[0]).toMatchObject({ amountMinor: 4215, side: 'BUYER' })
    expect(accepted[0].tradeId).toMatch(/^[0-9a-f-]+$/)
    await guest.goto('/listings/' + id)
    await expect(guest.getByRole('heading', { name: 'This listing is unavailable' })).toBeVisible()
  } finally {
    await Promise.all(contexts.map((context) => context.close()))
  }
})

test('membership issuance unlocks scoped listing and revocation removes it in an open session', async ({ browser }) => {
  const member = await verifiedContext(browser)
  const staff = await verifiedContext(browser)
  const alias = 'Browser Member ' + Date.now().toString(36)
  const account = { email: alias.toLowerCase().replaceAll(' ', '.') + '@demo.invalid', password: 'campustrade-demo-ONLY!639' }
  try {
    const ordinary = await member.newPage()
    const moderator = await staff.newPage()
    await ordinary.goto('/sign-in?mode=register&returnTo=%2Faccount')
    await ordinary.getByLabel('Display name').fill(alias)
    await ordinary.getByLabel('Email').fill(account.email)
    await ordinary.getByLabel('Password').fill(account.password)
    await ordinary.getByRole('button', { name: 'Create account' }).click()
    await expect(ordinary.getByRole('heading', { name: 'Your account' })).toBeVisible()
    const campusControl = ordinary.getByLabel('Choose a community')
    await campusControl.selectOption({ label: demoCampuses.Southbank })
    const request = ordinary.waitForResponse((response) =>
      response.url().includes('/api/v2/memberships/') && response.request().method() === 'POST')
    await ordinary.getByRole('button', { name: 'Request membership' }).click()
    expect((await request).ok()).toBeTruthy()
    const membership = ordinary.getByRole('listitem').filter({ has: ordinary.getByText('Southbank Campus', { exact: true }) })
    await expect(membership).toContainText('Requested')
    await ordinary.goto('/campus')
    await expect(ordinary.getByRole('heading', { name: 'Campus access requires an active affiliation' })).toBeVisible()

    await signIn(moderator, 'moderator', '/review/memberships')
    const reviewCampus = moderator.getByLabel('Review community')
    await reviewCampus.selectOption({ label: demoCampuses.Northbank })
    await expect(moderator.getByText('Membership review is unavailable for this community.')).toBeVisible()
    await reviewCampus.selectOption({ label: demoCampuses.Southbank })
    const applicant = moderator.getByRole('listitem').filter({ hasText: alias })
    await applicant.getByRole('button', { name: 'Review request' }).click()
    await moderator.getByRole('button', { name: 'Confirm membership approval' }).click()
    await expect(moderator.getByText('Membership approved.', { exact: true })).toBeVisible()

    await ordinary.goto('/sign-in?returnTo=%2Fcampus')
    await ordinary.getByLabel('Email').fill(account.email)
    await ordinary.getByLabel('Password').fill(account.password)
    await ordinary.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(ordinary).toHaveURL(testOrigin + '/campus')
    const privateItem = ordinary.getByRole('link', { name: campusTitle, exact: true })
    await expect(privateItem).toBeVisible()
    await privateItem.click()
    await expect(ordinary).toHaveURL(/\/listings\/[^?]+$/)
    await expect(ordinary.getByRole('heading', { level: 1, name: campusTitle })).toBeVisible()
    const privatePath = new URL(ordinary.url()).pathname
    const mediaPath = await ordinary.getByRole('img', { name: campusTitle + ' · photo 1', exact: true }).getAttribute('src')
    expect(mediaPath).toMatch(/^\/api\/v2\/media\//)

    await member.setOffline(true)
    await expect(ordinary.getByRole('heading', { name: 'Refreshing access' })).toBeVisible()
    await expect(ordinary.getByRole('heading', { level: 1, name: campusTitle })).toHaveCount(0)
    await member.setOffline(false)
    await expect(ordinary.getByRole('heading', { level: 1, name: campusTitle })).toBeVisible()
    await applicant.getByRole('button', { name: 'Revoke access' }).click()
    await moderator.getByRole('button', { name: 'Confirm access revocation' }).click()
    await expect(moderator.getByText('Membership access revoked.', { exact: true })).toBeVisible()
    await expect(ordinary.getByRole('heading', { name: 'This listing is unavailable' })).toBeVisible({ timeout: 20_000 })
    expect((await ordinary.request.get('/api/v2' + privatePath)).status()).toBe(404)
    expect((await ordinary.request.get(mediaPath!)).status()).toBe(404)
  } finally {
    await Promise.all([member.close(), staff.close()])
  }
})

function gate<T>() {
  let open!: (value: T) => void
  const closed = new Promise<T>((resolve) => { open = resolve })
  return { open, closed }
}

test('a late real Studio save is discarded after another tab switches identity', async ({ browser }) => {
  const run = Date.now().toString(36)
  const accountA = { alias: 'Synthetic Draft Owner ' + run, email: 'draft.owner.' + run + '@demo.invalid' }
  const accountB = { alias: 'Synthetic Next Viewer ' + run, email: 'next.viewer.' + run + '@demo.invalid' }
  const password = 'local-playwright-only-91!'
  const initialTitle = 'Original private draft ' + run
  const delayedTitle = 'Private late-save marker ' + run
  const setup = await verifiedContext(browser)
  const tabs = await verifiedContext(browser)
  const forwarded = gate<number>()
  const release = gate<void>()

  async function register(page: Page, account: typeof accountA) {
    await page.goto('/sign-in?mode=register&returnTo=%2Fstudio')
    await page.getByLabel('Display name').fill(account.alias)
    await page.getByLabel('Email').fill(account.email)
    await page.getByLabel('Password').fill(password)
    const registration = page.waitForResponse((response) =>
      response.url() === testOrigin + '/api/v2/session/register' && response.request().method() === 'POST')
    await page.getByRole('button', { name: 'Create account' }).click()
    const issued = await registration
    expect(issued.ok(), 'Synthetic account registration returned HTTP ' + issued.status()).toBeTruthy()
    await expect(page.getByRole('link', { name: account.alias, exact: true })).toBeVisible()
    await expect(page).toHaveURL(testOrigin + '/studio')
  }

  try {
    await register(await setup.newPage(), accountB)
    const editing = await tabs.newPage()
    await register(editing, accountA)
    await editing.getByRole('button', { name: 'Create listing' }).click()
    await expect(editing).toHaveURL(/\/studio\/[0-9a-f-]+$/)
    const draftRoute = new URL(editing.url()).pathname
    const listingId = draftRoute.split('/').at(-1)
    const endpoint = '/api/v2/studio/listings/' + listingId
    await editing.getByRole('button', { name: 'Item details' }).click()
    await editing.getByLabel('Item title').fill(initialTitle)
    await expect(editing.getByText('Draft saved', { exact: true })).toBeVisible()

    await editing.route(testOrigin + endpoint, async (route) => {
      if (route.request().method() !== 'PATCH') return route.continue()
      const response = await route.fetch({ maxRetries: 0 })
      forwarded.open(response.status())
      await release.closed
      await route.fulfill({ response })
    })
    await editing.getByLabel('Item title').fill(delayedTitle)
    await expect.poll(async () => forwarded.closed).toBe(200)
    const ownerRead = await editing.request.get(endpoint)
    expect(ownerRead.ok()).toBeTruthy()
    expect(await ownerRead.json()).toMatchObject({ id: listingId, title: delayedTitle })

    const changing = await tabs.newPage()
    await changing.goto('/sign-in?returnTo=%2Fstudio')
    await changing.getByLabel('Email').fill(accountB.email)
    await changing.getByLabel('Password').fill(password)
    const login = changing.waitForResponse((response) =>
      response.url() === testOrigin + '/api/v2/session/login' && response.request().method() === 'POST')
    await changing.getByRole('button', { name: 'Sign in', exact: true }).click()
    const issued = await login
    expect(issued.status()).toBe(200)
    expect((await issued.json()).viewer?.displayName).toBe(accountB.alias)
    const effective = await changing.request.get('/api/v2/session')
    expect(effective.status()).toBe(200)
    expect((await effective.json()).viewer?.displayName).toBe(accountB.alias)
    await expect(changing.getByRole('link', { name: accountB.alias, exact: true })).toBeVisible()
    await editing.bringToFront()
    await expect(editing.getByRole('link', { name: accountB.alias, exact: true })).toBeVisible()
    await expect(editing.getByRole('heading', { name: 'Listing draft unavailable' })).toBeVisible()
    expect((await editing.request.get(endpoint)).status()).toBe(404)

    await editing.evaluate((markers) => {
      const main = document.getElementById('main')
      if (!main) throw new Error('Expected a marketplace main landmark')
      const inspect = () => {
        const inputs = [...main.querySelectorAll('input, textarea')]
        const leaked = markers.some((marker) => main.textContent?.includes(marker) || inputs.some((input) => (input as HTMLInputElement).value.includes(marker)))
        if (leaked) {
          main.dataset.lateDraftVisible = 'true'
        }
      }
      new MutationObserver(inspect).observe(main, { childList: true, characterData: true, subtree: true })
      inspect()
    }, [initialTitle, delayedTitle])
    const delivered = editing.waitForResponse((response) => response.url() === testOrigin + endpoint && response.request().method() === 'PATCH')
    release.open()
    expect((await delivered).status()).toBe(200)
    await editing.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
    await expect(editing.getByRole('heading', { name: 'Listing draft unavailable' })).toBeVisible()
    await expect(editing.locator('main')).not.toHaveAttribute('data-late-draft-visible', 'true')

    await editing.getByRole('link', { name: 'Back to Listing Studio' }).click()
    await expect(editing.getByRole('heading', { name: 'No listings yet' })).toBeVisible()
    await editing.goBack()
    await expect(editing).toHaveURL(testOrigin + draftRoute)
    await expect(editing.getByRole('heading', { name: 'Listing draft unavailable' })).toBeVisible()
    await expect(editing.getByRole('textbox', { name: 'Item title' })).toHaveCount(0)
    await expect(editing.locator('main')).not.toHaveAttribute('data-late-draft-visible', 'true')
  } finally {
    release.open()
    await Promise.allSettled([setup.close(), tabs.close()])
  }
})
