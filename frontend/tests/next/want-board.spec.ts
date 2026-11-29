import { expect, test } from '@playwright/test'
import type { BrowserContext, Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { nextTestOrigin as origin, verifyRunProof } from './run-proof'
import type { OfferCard } from '../../next/trade-wire.generated'

interface ListingFixture { id: string; title: string; revision: number }
const zone = '00000000-0000-4000-8000-000000000201'
const photo = fileURLToPath(new URL('../../../deploy/next/fixtures/lamp.jpg', import.meta.url))

async function signIn(context: BrowserContext, role: 'buyer' | 'seller' | 'moderator') {
  await verifyRunProof(context.request)
  const page = await context.newPage()
  await page.goto('/sign-in')
  await page.getByRole('button', { name: 'Sign in as demo ' + role }).click()
  await expect(page).toHaveURL(origin + '/')
  return page
}

async function headers(page: Page, revision?: number) {
  const session = await page.request.get('/api/v2/session')
  expect(session.ok()).toBeTruthy()
  const { csrfToken, viewer } = await session.json()
  expect(viewer?.demo).toBeTruthy()
  return {
    Origin: origin, 'X-CSRF-Token': csrfToken, 'Idempotency-Key': randomUUID(),
    ...(revision !== undefined ? { 'If-Match': '"' + revision + '"' } : {}),
  }
}

async function command<T>(page: Page, path: string, data: object, revision?: number): Promise<T> {
  const response = await page.request.post('/api/v2' + path, { headers: await headers(page, revision), data })
  expect(response.ok(), 'POST ' + path + ' returned HTTP ' + response.status()).toBeTruthy()
  return response.json()
}

async function publish(seller: Page, staff: Page, title: string) {
  const draft = await command<ListingFixture>(seller, '/studio/listings', {
    title, description: 'Synthetic Want Board item.', condition: 'good', defects: 'None known.',
    categoryId: 'home', priceMinor: 4800, scope: 'public', pickupZoneId: zone,
  })
  const owner = '/studio/listings/' + draft.id
  const uploaded = await seller.request.post('/api/v2' + owner + '/photos', {
    headers: await headers(seller, draft.revision),
    multipart: { file: { name: 'synthetic-lamp.jpg', mimeType: 'image/jpeg', buffer: await readFile(photo) } },
  })
  expect(uploaded.ok()).toBeTruthy()
  const ready = await uploaded.json() as ListingFixture
  const pending = await command<ListingFixture>(seller, owner + '/submit', {}, ready.revision)
  const review = '/review/listings/' + draft.id
  const assigned = await command<ListingFixture>(staff, review + '/assign', {}, pending.revision)
  return command<ListingFixture>(staff, review + '/approve', { reason: 'Synthetic Want Board fixture.' }, assigned.revision)
}

function deadline() {
  const future = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000)
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Australia/Melbourne', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(future)
  const local = Object.fromEntries(parts.map(({ type, value }) => [type, value]))
  return `${local.year}-${local.month}-${local.day}T${local.hour}:${local.minute}`
}

test('buyer adjusts Smart Match and digest, then opens a seller suggestion in a real Deal Room', async ({ browser, context }, testInfo) => {
  const runId = await verifyRunProof(context.request)
  testInfo.annotations.push({ type: 'next-run-id', description: runId })
  await testInfo.attach('run-id.json', { body: Buffer.from(JSON.stringify({ runId })), contentType: 'application/json' })
  const buyerContext = await browser.newContext({ baseURL: origin, viewport: { width: 390, height: 844 } })
  const sellerContext = await browser.newContext({ baseURL: origin })
  const staffContext = await browser.newContext({ baseURL: origin })
  try {
    const buyer = await signIn(buyerContext, 'buyer')
    const seller = await signIn(sellerContext, 'seller')
    const staff = await signIn(staffContext, 'moderator')
    const token = 'want' + randomUUID().replaceAll('-', '').slice(0, 10)
    const title = 'Desk lamp ' + token
    const requestTitle = 'A reading lamp for my room ' + token
    const item = await publish(seller, staff, title)

    await buyer.goto('/want-board')
    await buyer.getByRole('button', { name: 'New request' }).click()
    const requestForm = buyer.getByRole('dialog', { name: 'New request' })
    await requestForm.getByLabel('Request title').fill(requestTitle)
    await requestForm.getByLabel('Keywords').fill(token)
    await requestForm.getByRole('checkbox', { name: 'Home & living' }).check()
    await requestForm.getByLabel('Maximum budget (AUD)').fill('50')
    await requestForm.getByRole('checkbox', { name: 'Carlton Library', exact: true }).check()
    await requestForm.getByLabel('Deadline (Melbourne)').fill(deadline())
    await expect(requestForm.getByRole('checkbox', { name: 'Receive in-app match digests' })).not.toBeChecked()
    await requestForm.getByRole('button', { name: 'Post request' }).click()
    await expect(buyer.getByRole('status').getByText('Request posted.')).toBeVisible()
    await expect(buyer.getByRole('link', { name: title, exact: true })).toBeVisible()
    await expect(buyer.getByText('Within your budget')).toBeVisible()
    expect(await buyer.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBeTruthy()
    await buyer.getByRole('heading', { name: 'Smart Match' }).scrollIntoViewIfNeeded()
    await buyer.screenshot({ path: testInfo.outputPath('want-mobile-matches.png') })

    async function budget(amount: string) {
      await buyer.getByRole('button', { name: 'Edit request' }).click()
      const editor = buyer.getByRole('dialog', { name: 'Edit request' })
      await editor.getByLabel('Maximum budget (AUD)').fill(amount)
      await editor.getByRole('button', { name: 'Save changes' }).click()
      await expect(buyer.getByRole('status').getByText('Request updated.')).toBeVisible()
    }
    await budget('47')
    await expect(buyer.getByText('No matching listings right now.')).toBeVisible()
    await budget('50')
    await expect(buyer.getByRole('link', { name: title, exact: true })).toBeVisible()
    await buyer.getByRole('button', { name: 'Turn on digest' }).click()
    await expect(buyer.getByRole('status').getByText('Match digest turned on.')).toBeVisible()
    await buyer.getByRole('button', { name: 'Match digest', exact: true }).click()
    await expect(buyer.getByRole('link', { name: title, exact: true })).toBeVisible({ timeout: 20_000 })
    const digest = buyer.locator('section.want-digest-group').filter({ has: buyer.getByRole('heading', { name: requestTitle, exact: true }) })
    await digest.getByRole('link', { name: 'View request' }).click()
    await buyer.getByRole('button', { name: 'Turn off digest' }).click()
    await expect(buyer.getByRole('status').getByText('Match digest turned off.')).toBeVisible()
    await buyer.getByRole('button', { name: 'Match digest', exact: true }).click()
    await expect(buyer.getByRole('link', { name: title, exact: true })).toHaveCount(0)

    await seller.goto('/want-board?view=selling')
    await expect(seller.getByRole('heading', { name: 'Requests matching your listings' })).toBeVisible()
    const requestCard = seller.locator('li.want-seller-card').filter({ has: seller.locator('option').filter({ hasText: title }) })
    await expect(requestCard).toBeVisible()
    await expect(seller.getByText(requestTitle, { exact: true })).toHaveCount(0)
    await requestCard.getByLabel('Your eligible listings').selectOption(item.id)
    await requestCard.getByRole('button', { name: 'Propose listing' }).click()
    await expect(seller.getByText('Proposed ' + title, { exact: true })).toBeVisible()
    await seller.getByText('Proposed ' + title, { exact: true }).scrollIntoViewIfNeeded()
    await seller.screenshot({ path: testInfo.outputPath('want-seller-suggestions.png') })
    const sentBeforeRoom = await buyer.request.get('/api/v2/me/offers')
    expect(sentBeforeRoom.ok()).toBeTruthy()
    expect((await sentBeforeRoom.json() as OfferCard[]).some(({ listingId }) => listingId === item.id)).toBeFalsy()

    await buyer.getByRole('button', { name: 'My requests' }).click()
    await expect(buyer.getByRole('heading', { name: 'Seller proposals' })).toBeVisible()
    const suggested = buyer.locator('li.want-match').filter({ has: buyer.getByRole('link', { name: title, exact: true }) })
    await suggested.getByRole('button', { name: 'Open Deal Room' }).click()
    await expect(buyer).toHaveURL(/\/rooms\/[0-9a-f-]+$/)
    const roomPath = new URL(buyer.url()).pathname
    await expect(buyer.getByRole('heading', { name: title, level: 1 })).toBeVisible()
    await buyer.getByRole('link', { name: 'Make offer', exact: true }).click()
    const offer = buyer.getByRole('dialog', { name: 'Make an offer' })
    await offer.getByLabel('Offer amount (AUD)').fill('46')
    await offer.getByRole('button', { name: 'Send offer' }).click()
    await buyer.getByRole('status').getByRole('link', { name: 'Open Deal Room' }).click()
    await expect(buyer).toHaveURL(origin + roomPath)
    await seller.goto(roomPath)
    await seller.getByRole('button', { name: 'Counter offer', exact: true }).click()
    const counter = seller.getByRole('dialog', { name: 'Counter offer' })
    await counter.getByLabel('Counteroffer amount (AUD)').fill('47')
    await counter.getByRole('button', { name: 'Send counteroffer' }).click()
    await expect(counter).toHaveCount(0)
  } finally {
    await Promise.all([buyerContext.close(), sellerContext.close(), staffContext.close()])
  }
})
