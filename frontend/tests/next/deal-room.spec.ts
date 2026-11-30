import { test, expect } from '@playwright/test'
import type { Browser, BrowserContext, Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { nextTestOrigin as origin, verifyRunProof } from './run-proof'
import type { DealRoom, OfferCard, ReadCursor, RoomMessagePage, TradeEvent, TradeView } from '../../next/trade-wire.generated'

type Role = 'buyer' | 'seller' | 'moderator'
interface FixtureListing { id: string; title: string; revision: number }
const photoPath = fileURLToPath(new URL('../../../deploy/next/fixtures/lamp.jpg', import.meta.url))

test.beforeEach(async ({ context }, testInfo) => {
  const runId = await verifyRunProof(context.request)
  testInfo.annotations.push({ type: 'next-run-id', description: runId })
  await testInfo.attach('run-id.json', { body: Buffer.from(JSON.stringify({ runId })), contentType: 'application/json' })
})

async function participant(browser: Browser, contexts: BrowserContext[], role?: Role, mobile = false, prepare?: (page: Page) => Promise<void>) {
  const context = await browser.newContext({ baseURL: origin, viewport: mobile ? { width: 390, height: 844 } : undefined })
  contexts.push(context)
  await verifyRunProof(context.request)
  const page = await context.newPage()
  if (prepare) await prepare(page)
  if (role) {
    await page.goto('/sign-in')
    await page.getByRole('button', { name: 'Sign in as demo ' + role }).click()
    await expect(page).toHaveURL(origin + '/')
    expect((await session(page)).viewer?.id).toBeTruthy()
  }
  return { context, page }
}

async function session(page: Page): Promise<{ csrfToken: string; viewer?: { id: string } }> {
  const response = await page.request.get('/api/v2/session')
  expect(response.ok()).toBeTruthy()
  return response.json()
}

async function records<T>(page: Page, path: string): Promise<T> {
  const response = await page.request.get('/api/v2' + path)
  expect(response.ok(), 'GET ' + path + ' returned HTTP ' + response.status()).toBeTruthy()
  return response.json()
}

async function command<T>(page: Page, path: string, body: object, revision?: number, key: string = randomUUID()): Promise<T> {
  const csrfToken = (await session(page)).csrfToken
  const response = await page.request.post('/api/v2' + path, {
    headers: {
      Origin: origin,
      'X-CSRF-Token': csrfToken,
      'Idempotency-Key': key,
      ...(revision === undefined ? {} : { 'If-Match': '"' + revision + '"' }),
    },
    data: body,
  })
  expect(response.ok(), 'POST ' + path + ' returned HTTP ' + response.status()).toBeTruthy()
  return response.json()
}

async function provision(seller: Page, moderator: Page, prefix: string) {
  const title = prefix + ' ' + randomUUID().slice(0, 8)
  const options = await seller.request.get('/api/v2/catalog/options')
  expect(options.ok()).toBeTruthy()
  const { zones } = await options.json() as { zones: { id: string; communityId?: string | null; name: string }[] }
  const zone = zones.find((entry) => !entry.communityId)
  expect(zone).toBeTruthy()
  const draft = await command<FixtureListing>(seller, '/studio/listings', {
    title, description: 'Synthetic browser acceptance listing.', condition: 'good',
    defects: 'None known.', categoryId: 'home', priceMinor: 6200, scope: 'public',
    pickupZoneId: zone!.id, pickupPreference: 'flexible', attributes: {},
  })
  const csrfToken = (await session(seller)).csrfToken
  const photo = await seller.request.post('/api/v2/studio/listings/' + draft.id + '/photos', {
    headers: { Origin: origin, 'X-CSRF-Token': csrfToken, 'If-Match': '"' + draft.revision + '"', 'Idempotency-Key': randomUUID() },
    multipart: { file: { name: 'synthetic-lamp.jpg', mimeType: 'image/jpeg', buffer: await readFile(photoPath) } },
  })
  expect(photo.ok(), 'Fixture photo returned HTTP ' + photo.status()).toBeTruthy()
  const current = await photo.json() as FixtureListing
  const review = await command<FixtureListing>(seller, '/studio/listings/' + draft.id + '/submit', {}, current.revision)
  const assigned = await command<FixtureListing>(moderator, '/review/listings/' + draft.id + '/assign', {}, review.revision)
  const published = await command<FixtureListing>(moderator, '/review/listings/' + draft.id + '/approve', { reason: 'Synthetic Deal Room fixture.' }, assigned.revision)
  return { ...published, zone: zone! }
}

async function openRoom(buyer: Page, listing: FixtureListing) {
  await buyer.goto('/listings/' + listing.id)
  await buyer.getByRole('button', { name: 'Open Deal Room' }).click()
  await expect(buyer).toHaveURL(/\/rooms\/[0-9a-f-]+$/)
  await expect(buyer.getByRole('heading', { name: listing.title, level: 1 })).toBeVisible()
  return new URL(buyer.url()).pathname
}

async function makeOffer(buyer: Page, amount: string, terms?: string) {
  await buyer.getByRole('link', { name: 'Make offer', exact: true }).click()
  const offer = buyer.getByRole('dialog', { name: 'Make an offer' })
  await offer.getByLabel('Offer amount (AUD)').fill(amount)
  if (terms) await offer.getByLabel('Offer terms (optional)').fill(terms)
  await offer.getByRole('button', { name: 'Send offer' }).click()
  await buyer.getByRole('status').getByRole('link', { name: 'Open Deal Room' }).click()
  await expect(buyer.getByRole('heading', { name: 'Messages' })).toBeVisible()
}

async function counter(page: Page, amount: string, terms: string, previousTerms: string) {
  await page.getByRole('button', { name: 'Counter offer', exact: true }).click()
  const modal = page.getByRole('dialog', { name: 'Counter offer' })
  await modal.getByLabel('Counteroffer amount (AUD)').fill(amount)
  const field = modal.getByLabel('Offer terms (optional)')
  await expect(field).toHaveValue(previousTerms)
  await field.fill(terms)
  await modal.getByRole('button', { name: 'Send counteroffer' }).click()
  await expect(modal).toHaveCount(0)
}

async function tradeAction(page: Page, label: string, confirm = label) {
  await page.getByRole('button', { name: label, exact: true }).click()
  const dialog = page.getByRole('dialog', { name: label, exact: true })
  await dialog.getByRole('button', { name: confirm, exact: true }).click()
  await expect(dialog).toHaveCount(0)
}

function melbourneTime(instant: Date) {
  const fragments = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Australia/Melbourne', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(instant)
  const parts = Object.fromEntries(fragments.map(({ type, value }) => [type, value]))
  return parts.year + '-' + parts.month + '-' + parts.day + 'T' + parts.hour + ':' + parts.minute
}

test('seller and buyer counter, confirm pickup, hand off and complete a real trade', async ({ browser }, testInfo) => {
  const contexts: BrowserContext[] = []
  try {
    const { page: seller } = await participant(browser, contexts, 'seller')
    const { page: moderator } = await participant(browser, contexts, 'moderator')
    const { page: buyer } = await participant(browser, contexts, 'buyer', true)
    const listing = await provision(seller, moderator, 'Negotiation fixture')
    const room = await openRoom(buyer, listing)
    await expect(buyer.getByText('No messages in view.')).toBeVisible()
    const initialTerms = 'Please include the original strap.'
    const firstCounter = 'Includes the original strap and spare clasp.'
    const acceptedTerms = 'Please include both and leave the strap attached.'
    await makeOffer(buyer, '48.00', initialTerms)
    await seller.goto('/inbox')
    const notice = seller.getByRole('listitem').filter({ has: seller.locator('a[href="' + room + '"]') }).first()
    await expect(notice).toBeVisible()
    await notice.getByRole('button', { name: 'Mark as read' }).click()
    await expect(notice.getByText('Unread', { exact: true })).toHaveCount(0)
    await notice.getByRole('link', { name: 'Open Deal Room' }).click()
    await expect(seller.getByRole('heading', { name: listing.title, level: 1 })).toBeVisible()
    await counter(seller, '52.00', firstCounter, initialTerms)
    await expect(buyer.getByRole('region', { name: 'Current offer' })).toContainText('$52.00')
    await counter(buyer, '50.00', acceptedTerms, firstCounter)
    await expect(seller.getByRole('region', { name: 'Current offer' })).toContainText('$50.00')
    await seller.getByRole('button', { name: 'Accept and reserve', exact: true }).click()
    const accept = seller.getByRole('dialog', { name: 'Accept and reserve' })
    await expect(accept.getByText(acceptedTerms, { exact: true })).toBeVisible()
    await accept.getByRole('button', { name: 'Confirm reservation' }).click()
    await expect(accept).toHaveCount(0)
    await expect(buyer.getByText('Reserved for you', { exact: true })).toBeVisible()
    await expect(buyer.getByRole('region', { name: 'Trade details' }).getByText(acceptedTerms, { exact: true })).toBeVisible()
    await expect(seller.getByRole('region', { name: 'Offer history' })).toContainText(initialTerms)
    await expect(seller.getByRole('region', { name: 'Offer history' })).toContainText(firstCounter)

    await seller.getByRole('button', { name: 'Propose pickup', exact: true }).click()
    const pickup = seller.getByRole('dialog', { name: 'Propose pickup' })
    await pickup.getByLabel('Public pickup area').selectOption(listing.zone.id)
    await pickup.getByLabel('Pickup date and time (Melbourne)').fill(melbourneTime(new Date(Date.now() + 2 * 60 * 60 * 1000)))
    await pickup.getByRole('button', { name: 'Propose pickup', exact: true }).click()
    await expect(pickup).toHaveCount(0)
    await expect(seller.getByRole('heading', { name: /Pickup · Proposed/i })).toBeVisible()
    await seller.getByRole('button', { name: 'Report handoff', exact: true }).click()
    const staleHandoff = seller.getByRole('dialog', { name: 'Report handoff' })
    await expect(staleHandoff).toBeVisible()
    await buyer.getByRole('button', { name: 'Confirm pickup', exact: true }).click()
    const confirm = buyer.getByRole('dialog', { name: 'Confirm pickup' })
    await expect(confirm.getByText(/Reservation deadline after confirmation/)).toBeVisible()
    await confirm.getByRole('button', { name: 'Confirm pickup', exact: true }).click()
    await expect(buyer.getByRole('heading', { name: /Pickup · Confirmed/i })).toBeVisible()
    const conflict = seller.waitForResponse((response) => response.url().includes('/api/v2/trades/') && response.url().endsWith('/handoff') && response.request().method() === 'POST')
    await staleHandoff.getByRole('button', { name: 'Report handoff', exact: true }).click()
    expect((await conflict).status()).toBe(412)
    await expect(staleHandoff.getByRole('alert')).toContainText('trade changed')
    await staleHandoff.getByRole('button', { name: 'Close and review trade' }).click()
    await expect(seller.getByRole('heading', { name: /Pickup · Confirmed/i })).toBeVisible()
    await buyer.screenshot({ path: testInfo.outputPath('trade-room-mobile.png'), animations: 'disabled' })
    const handoff = seller.waitForResponse((response) => response.url().includes('/api/v2/trades/') && response.url().endsWith('/handoff') && response.request().method() === 'POST')
    await tradeAction(seller, 'Report handoff')
    const handedOff = await handoff
    expect(handedOff.ok()).toBeTruthy()
    expect((await handedOff.json()).state).toBe('HANDOFF_REPORTED')
    await expect(buyer.getByText(/seller reported a handoff/i)).toBeVisible()
    await tradeAction(buyer, 'Confirm receipt')
    await expect(buyer.getByText('Completed', { exact: true })).toBeVisible()
    await expect(seller.getByText('Completed', { exact: true })).toBeVisible()
    await expect(seller.getByRole('region', { name: 'Trade details' }).getByText(acceptedTerms, { exact: true })).toBeVisible()
    const timeline = seller.getByRole('list', { name: 'Trade timeline' })
    await expect(async () => {
      const more = seller.getByRole('button', { name: 'Load more events', exact: true })
      if (await more.isVisible()) await more.click()
      await expect(timeline.getByText('Trade completed', { exact: true })).toBeVisible({ timeout: 1000 })
    }).toPass({ timeout: 12_000 })
    await seller.screenshot({ path: testInfo.outputPath('trade-room-completed.png'), animations: 'disabled' })

    await buyer.getByRole('button', { name: 'Hide trade history', exact: true }).click()
    await buyer.getByRole('dialog', { name: 'Hide trade history' }).getByRole('button', { name: 'Confirm hide', exact: true }).click()
    await buyer.goto('/trades')
    await expect(buyer.getByRole('link', { name: listing.title, exact: true })).toHaveCount(0)
    await seller.goto('/trades')
    await expect(seller.getByRole('link', { name: listing.title, exact: true })).toBeVisible()
  } finally { await Promise.allSettled(contexts.map((context) => context.close())) }
})

test('private trade records page with scoped cursors and keyboard controls', async ({ browser }) => {
  const contexts: BrowserContext[] = []
  try {
    const { page: seller } = await participant(browser, contexts, 'seller')
    const { page: moderator } = await participant(browser, contexts, 'moderator')
    const { page: buyer } = await participant(browser, contexts)
    const alias = randomUUID()
    await command(buyer, '/session/register', {
      email: 'trade-paging-' + alias + '@demo.invalid', password: randomUUID() + '!A7',
      displayName: 'Paging buyer ' + alias.slice(0, 8),
    })
    expect((await session(buyer)).viewer?.id).toBeTruthy()
    const listing = await provision(seller, moderator, 'Trade paging fixture')
    const listingPath = '/listings/' + listing.id
    const tradeIds: string[] = []
    for (let index = 0; index < 5; index++) {
      const visible = await records<FixtureListing>(buyer, listingPath)
      const trade = await command<TradeView>(buyer, listingPath + '/reserve', {}, visible.revision)
      tradeIds.push(trade.id)
      await command<TradeView>(buyer, '/trades/' + trade.id + '/cancel', {}, trade.version)
    }

    const visible = await records<FixtureListing>(buyer, listingPath)
    let offer = await command<OfferCard>(buyer, listingPath + '/offers', { amountMinor: 4500, terms: 'Original offer' }, visible.revision)
    const initialOffer = offer.id
    for (let index = 2; index <= 11; index++) {
      const responder = index % 2 === 0 ? seller : buyer
      offer = await command<OfferCard>(responder, '/offers/' + offer.id + '/counter', { amountMinor: 4500 + index, terms: 'Revision ' + index }, offer.revision)
    }
    const room = '/rooms/' + offer.roomId
    const accepted = await command<OfferCard>(seller, '/offers/' + offer.id + '/accept', {}, offer.revision)
    expect(accepted.tradeId).toBeTruthy()
    const tradePath = '/trades/' + accepted.tradeId
    let trade = await records<TradeView>(seller, '/me' + tradePath)
    for (let index = 0; index < 3; index++) {
      trade = await command<TradeView>(seller, tradePath + '/propose-meeting', {
        pickupZoneId: listing.zone.id, startsAt: new Date(Date.now() + (120 + index * 30) * 60_000).toISOString(),
      }, trade.version)
      trade = await command<TradeView>(buyer, tradePath + '/confirm-meeting', { meetingRevision: trade.meeting!.revision }, trade.version)
    }

    const beforeFirstTrade = tradeIds[0]
    const beforeTradeCursor = tradeIds[1]
    expect((await records<TradeView[]>(buyer, '/me/trades?before=' + beforeTradeCursor + '&limit=6')).map((row) => row.id)).toEqual([beforeFirstTrade])
    expect((await moderator.request.get('/api/v2/me/trades?before=' + beforeTradeCursor + '&limit=6')).status()).toBe(404)
    await buyer.goto('/trades')
    const trades = buyer.getByRole('list', { name: 'Trades', exact: true })
    const tradeLink = trades.locator('a[href="/trades/' + beforeFirstTrade + '"]')
    await expect(trades.getByRole('listitem')).toHaveCount(5)
    await expect(tradeLink).toHaveCount(0)
    const moreTrades = buyer.getByRole('button', { name: 'Load more trades', exact: true })
    await moreTrades.focus()
    await buyer.keyboard.press('Enter')
    await expect(trades.getByRole('listitem')).toHaveCount(6)
    await expect(tradeLink).toBeVisible()
    await expect(buyer.getByRole('button', { name: 'All trades loaded', exact: true })).toBeFocused()

    const eventsPath = '/me' + tradePath + '/events'
    const events = await records<TradeEvent[]>(buyer, eventsPath + '?limit=5')
    const later = await records<TradeEvent[]>(buyer, eventsPath + '?limit=6&after=' + events.at(-1)!.eventId)
    expect(later.length).toBeGreaterThan(0)
    expect(later.every((event) => !events.some((earlier) => earlier.eventId === event.eventId))).toBeTruthy()
    expect((await moderator.request.get('/api/v2' + eventsPath + '?after=' + events.at(-1)!.eventId)).status()).toBe(404)
    await buyer.goto(tradePath)
    const timeline = buyer.getByRole('list', { name: 'Trade timeline', exact: true })
    await expect(timeline.getByRole('listitem')).toHaveCount(5)
    await buyer.getByRole('button', { name: 'Load more events', exact: true }).press('Enter')
    await expect(timeline.getByRole('listitem')).toHaveCount(events.length + later.length)

    const roomOffers = await records<OfferCard[]>(buyer, room + '/offers?limit=5')
    const previous = await records<OfferCard[]>(buyer, room + '/offers?before=' + roomOffers.at(-1)!.id + '&limit=6')
    expect(previous.map((row) => row.offerNumber)).toEqual([6, 5, 4, 3, 2, 1])
    expect((await moderator.request.get('/api/v2' + room + '/offers?before=' + roomOffers.at(-1)!.id)).status()).toBe(404)
    await buyer.goto(room)
    const history = buyer.getByRole('region', { name: 'Offer history' })
    await expect(history.getByRole('listitem')).toHaveCount(5)
    await history.getByRole('button', { name: 'Load more offer revisions', exact: true }).press('Enter')
    await expect(history.getByRole('listitem')).toHaveCount(10)
    await history.getByRole('button', { name: 'Load more offer revisions', exact: true }).press('Enter')
    await expect(history.getByRole('listitem')).toHaveCount(11)
    await expect(history.getByText('Original offer', { exact: true })).toBeVisible()

    const sent = await records<OfferCard[]>(buyer, '/me/offers?direction=sent&limit=5')
    const lastSent = await records<OfferCard[]>(buyer, '/me/offers?direction=sent&before=' + sent.at(-1)!.id + '&limit=6')
    expect(lastSent.map((row) => row.id)).toEqual([initialOffer])
    await buyer.goto('/offers')
    const offers = buyer.getByRole('list', { name: 'Offers', exact: true })
    await buyer.getByRole('button', { name: 'Sent', exact: true }).click()
    await expect(offers.getByRole('listitem')).toHaveCount(5)
    await buyer.getByRole('button', { name: 'Load more offers', exact: true }).press('Enter')
    await expect(offers.getByRole('listitem')).toHaveCount(6)
    await expect(offers.getByText('Original offer', { exact: true })).toBeVisible()
    await buyer.getByRole('button', { name: 'Received', exact: true }).click()
    await expect(offers.getByRole('listitem')).toHaveCount(5)
    await expect(offers.getByText('Received', { exact: true })).toHaveCount(5)
    await expect(offers.getByText('Original offer', { exact: true })).toHaveCount(0)
    await expect(buyer.getByRole('button', { name: 'Load more offers', exact: true })).toHaveCount(0)
  } finally { await Promise.allSettled(contexts.map((context) => context.close())) }
})

test('room history persists across offline catch-up, retries, photo reads, pagination and personal hide', async ({ browser }, testInfo) => {
  const contexts: BrowserContext[] = []
  try {
    const { page: seller } = await participant(browser, contexts, 'seller')
    const { page: moderator } = await participant(browser, contexts, 'moderator')
    let holdHints = false
    const hints: (() => void)[] = []
    const { page: buyer, context: buyerContext } = await participant(browser, contexts, 'buyer', false, async (page) => {
      await page.routeWebSocket(/\/api\/v2\/live$/, (client) => {
        const server = client.connectToServer()
        server.onMessage((message) => {
          if (holdHints && typeof message === 'string' && message.includes('changes-available')) hints.push(() => client.send(message))
          else client.send(message)
        })
      })
    })
    const { page: guest } = await participant(browser, contexts)
    const listing = await provision(seller, moderator, 'Message fixture')
    const room = await openRoom(buyer, listing)
    const committed = 'Can we arrange pickup after class?'
    let dropped = false
    await buyer.route(origin + '/api/v2' + room + '/messages', async (route) => {
      if (route.request().method() !== 'POST' || dropped) return route.continue()
      dropped = true
      const response = await route.fetch()
      expect(response.ok()).toBeTruthy()
      await route.abort('failed')
    })
    await buyer.getByLabel('Message', { exact: true }).fill(committed)
    await buyer.getByRole('button', { name: 'Send message', exact: true }).click()
    await buyer.getByRole('button', { name: 'Retry same message', exact: true }).click()
    await expect(buyer.getByText(committed, { exact: true })).toHaveCount(1)
    await seller.setViewportSize({ width: 390, height: 300 })
    await seller.goto(room)
    const inbound = seller.getByText(committed, { exact: true })
    await expect(inbound).not.toBeInViewport()
    const possibleOffscreenRead = await seller.waitForRequest((req) => req.url().endsWith(room + '/read') && req.method() === 'PUT', { timeout: 650 }).then(() => true, (error: Error) => {
      if (error.name !== 'TimeoutError') throw error
      return false
    })
    expect(possibleOffscreenRead).toBeFalsy()
    const sent = (await records<RoomMessagePage>(buyer, room + '/messages')).messages.find((entry) => entry.text === committed)
    expect(sent?.readAt).toBeNull()
    expect(sent).not.toHaveProperty('sequence')
    await seller.getByRole('button', { name: 'Hide message history', exact: true }).click()
    const covered = seller.getByRole('dialog', { name: 'Hide message history' })
    await expect(covered).toBeVisible()
    // Native dialogs cover background content while its geometric intersection stays positive.
    await inbound.evaluate(node => node.scrollIntoView({block:'center'}))
    await expect(inbound).toBeInViewport()
    const whileCovered = await seller.waitForRequest(req => req.url().endsWith(room + '/read') && req.method() === 'PUT', {timeout:650})
      .then(() => true, (failure: Error) => { if (failure.name !== 'TimeoutError') throw failure; return false })
    expect(whileCovered).toBe(false)
    expect((await records<RoomMessagePage>(buyer, room + '/messages')).messages.find(entry => entry.id === sent!.id)?.readAt).toBeNull()
    const observed = seller.waitForRequest((req) => req.url().endsWith(room + '/read') && req.method() === 'PUT', { timeout: 3000 })
    await seller.keyboard.press('Escape')
    await inbound.scrollIntoViewIfNeeded()
    await expect(inbound).toBeInViewport()
    expect((await observed).postDataJSON() satisfies ReadCursor).toEqual({ messageIds: [sent!.id] })
    const own = buyer.getByRole('listitem').filter({ has: buyer.getByText(committed, { exact: true }) })
    await expect(own).toContainText('Read')
    await seller.setViewportSize({ width: 1280, height: 720 })

    await buyer.getByLabel('Message', { exact: true }).fill('Unsent draft while offline.')
    await buyerContext.setOffline(true)
    await expect(buyer.getByRole('heading', { name: 'Refreshing access' })).toBeVisible()
    await seller.getByLabel('Message', { exact: true }).fill('Yes, I can meet near the library.')
    await seller.getByRole('button', { name: 'Send message', exact: true }).click()
    await expect(seller.getByText('Yes, I can meet near the library.', { exact: true })).toBeVisible()
    const reconnect = buyer.waitForResponse((response) => response.url().includes('/api/v2/sync?') && response.ok())
    await buyerContext.setOffline(false)
    await reconnect
    await expect(buyer.getByText('Yes, I can meet near the library.', { exact: true })).toBeVisible()
    await expect(buyer.getByLabel('Message', { exact: true })).toHaveValue('Unsent draft while offline.')
    await expect(seller.getByText('Unsent draft while offline.', { exact: true })).toHaveCount(0)
    await buyer.getByLabel('Message', { exact: true }).fill('')

    holdHints = true
    for (const [index, content] of ['First durable hint message', 'Second durable hint message'].entries()) {
      await seller.getByLabel('Message', { exact: true }).fill(content)
      await seller.getByRole('button', { name: 'Send message', exact: true }).click()
      await expect(seller.getByText(content, { exact: true })).toBeVisible()
      await expect.poll(() => hints.length).toBeGreaterThan(index)
    }
    const sync = buyer.waitForResponse((response) => response.url().includes('/api/v2/sync?') && response.url().includes('after=') && response.ok())
    holdHints = false
    hints[1]()
    hints[0]()
    hints[1]()
    await sync
    const timeline = buyer.getByRole('list', { name: 'Messages in chronological order' })
    await expect(timeline.getByText('First durable hint message', { exact: true })).toHaveCount(1)
    await expect(timeline.getByText('Second durable hint message', { exact: true })).toHaveCount(1)
    expect((await timeline.innerText()).indexOf('First durable hint message')).toBeLessThan((await timeline.innerText()).indexOf('Second durable hint message'))

    await buyer.getByLabel('Attach photo').setInputFiles(photoPath)
    await buyer.getByLabel('Message', { exact: true }).fill('Here is my reference photo.')
    await buyer.getByRole('button', { name: 'Send message', exact: true }).click()
    const received = seller.getByRole('img', { name: 'Photo attached to this message' })
    await expect(received).toBeVisible()
    const photo = await received.getAttribute('src')
    expect(photo).toMatch(/^\/api\/v2\/rooms\/.+\/media\//)
    expect((await guest.request.get(photo!)).status()).toBe(401)
    expect((await guest.request.get('/api/v2' + room + '/messages')).status()).toBe(401)
    expect((await moderator.request.get(photo!)).status()).toBe(404)
    expect((await moderator.request.get('/api/v2' + room + '/messages')).status()).toBe(404)
    await expect.poll(() => received.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true)
    await received.scrollIntoViewIfNeeded()
    await seller.screenshot({ path: testInfo.outputPath('deal-room-media.png'), animations: 'disabled' })

    const buyerSession = await session(buyer)
    for (let index = 1; index <= 31; index++) {
      const key = randomUUID()
      const response = await buyer.request.post('/api/v2' + room + '/messages', {
        headers: { Origin: origin, 'X-CSRF-Token': buyerSession.csrfToken, 'Idempotency-Key': key },
        data: { text: 'History fixture ' + index, attachmentId: null, clientMessageId: key },
      })
      expect(response.ok(), 'Synthetic history append returned HTTP ' + response.status()).toBeTruthy()
    }
    await expect(seller.getByText('History fixture 31', { exact: true })).toBeVisible()
    await expect(seller.getByText(committed, { exact: true })).toHaveCount(0)
    await seller.getByRole('button', { name: 'Load older messages', exact: true }).click()
    await expect(seller.getByText(committed, { exact: true })).toBeVisible()
    await tradeAction(seller, 'Hide message history', 'Confirm hide')
    await expect(seller.getByText('History fixture 31', { exact: true })).toHaveCount(0)
    const hidden = await records<DealRoom>(seller, room)
    expect(Date.parse(hidden.historyHiddenAt!)).toBeGreaterThan(0)
    expect(hidden).not.toHaveProperty('hiddenThroughSequence')
    await expect(buyer.getByText('History fixture 31', { exact: true })).toBeVisible()
    await buyer.getByLabel('Message', { exact: true }).fill('New message after the private cutoff.')
    await buyer.getByRole('button', { name: 'Send message', exact: true }).click()
    await expect(seller.getByText('New message after the private cutoff.', { exact: true })).toBeVisible()
    await expect(seller.getByText(committed, { exact: true })).toHaveCount(0)
  } finally { await Promise.allSettled(contexts.map((context) => context.close())) }
})

async function newOfferFromListing(page: Page, listing: FixtureListing, amount: string) {
  await page.goto('/listings/' + listing.id)
  await page.getByRole('button', { name: 'Make offer', exact: true }).click()
  const proposal = page.getByRole('dialog', { name: 'Make an offer' })
  await proposal.getByLabel('Offer amount (AUD)').fill(amount)
  await proposal.getByRole('button', { name: 'Send offer', exact: true }).click()
  await page.getByRole('status').getByRole('link', { name: 'Open Deal Room' }).click()
  await expect(page.getByRole('heading', { name: 'Messages' })).toBeVisible()
}

test('offer withdrawal and rejection leave a claimable item, cancellation releases it and dispute freezes the next trade', async ({ browser }) => {
  const contexts: BrowserContext[] = []
  try {
    const { page: guest } = await participant(browser, contexts)
    const { page: seller } = await participant(browser, contexts, 'seller')
    const { page: moderator } = await participant(browser, contexts, 'moderator')
    const { page: buyer } = await participant(browser, contexts, 'buyer')
    const listing = await provision(seller, moderator, 'Lifecycle fixture')
    const room = await openRoom(buyer, listing)
    await makeOffer(buyer, '45.00')
    await tradeAction(buyer, 'Withdraw offer', 'Confirm withdrawal')
    await seller.goto(room)
    await expect(seller.getByText('Withdrawn', { exact: true })).toBeVisible()
    await expect(seller.getByRole('button', { name: 'Accept and reserve' })).toHaveCount(0)

    await newOfferFromListing(buyer, listing, '46.00')
    await expect(seller.getByText('$46.00', { exact: true })).toBeVisible()
    await tradeAction(seller, 'Reject offer', 'Confirm rejection')
    await expect(buyer.getByText('Rejected', { exact: true })).toBeVisible()

    await buyer.goto('/listings/' + listing.id)
    await tradeAction(buyer, 'Reserve at listed price', 'Confirm reservation')
    await expect(buyer.getByText('Reserved for you', { exact: true })).toBeVisible()
    await expect(seller.getByText('Item reserved for the buyer', { exact: true })).toBeVisible()
    await tradeAction(seller, 'Cancel reservation', 'Confirm cancellation')
    await expect(buyer.getByText('Cancelled', { exact: true })).toBeVisible()
    await buyer.goto('/listings/' + listing.id)
    await expect(buyer.getByRole('heading', { name: listing.title, level: 1 })).toBeVisible()

    await newOfferFromListing(buyer, listing, '54.00')
    await expect(seller.getByText('$54.00', { exact: true })).toBeVisible()
    await tradeAction(seller, 'Accept and reserve', 'Confirm reservation')
    await expect(buyer.getByText('Reserved for you', { exact: true })).toBeVisible()
    await expect(buyer.getByText('$54.00', { exact: true })).toBeVisible()
    await buyer.getByRole('button', { name: 'Request help with trade', exact: true }).click()
    const dispute = buyer.getByRole('dialog', { name: 'Request help with trade' })
    await dispute.getByLabel('Issue').selectOption('ITEM_CONDITION')
    await dispute.getByRole('button', { name: 'Request help with trade', exact: true }).click()
    await expect(dispute).toHaveCount(0)
    await expect(seller.getByText('Under review', { exact: true })).toBeVisible()
    await expect(seller.getByRole('button', { name: 'Report handoff', exact: true })).toHaveCount(0)
    await expect(buyer.getByRole('button', { name: 'Cancel reservation', exact: true })).toHaveCount(0)

    const tradeResponse = await buyer.request.get('/api/v2/me/trades')
    expect(tradeResponse.ok()).toBeTruthy()
    const trades = await tradeResponse.json() as { listingId: string; disputeHold: boolean; disputes: { id: string }[] }[]
    const trade = trades.find((entry) => entry.listingId === listing.id && entry.disputeHold)
    expect(trade?.disputes).toHaveLength(1)
    const disputeId = trade!.disputes[0].id
    const opsPath = '/api/v2/ops/trade-disputes/' + disputeId
    expect((await guest.request.get(opsPath)).status()).toBe(401)
    expect((await buyer.request.get(opsPath)).status()).toBe(404)
    expect((await moderator.request.get(opsPath)).status()).toBe(404)
    await moderator.goto('/review/trade-cases/' + disputeId)
    await expect(moderator.getByRole('heading', { name: 'Trade case unavailable' })).toBeVisible()
    await moderator.getByRole('link', { name: 'Trade cases', exact: true }).click()
    await moderator.getByRole('listitem').filter({ hasText: 'Case ' + disputeId }).getByRole('button', { name: 'Assign trade case to me' }).click()
    await expect(moderator.getByText('Assigned to you.', { exact: true })).toBeVisible()
    await moderator.getByRole('button', { name: 'Record case decision' }).click()
    const decision = moderator.getByRole('dialog', { name: 'Record case decision' })
    await decision.getByLabel('Outcome').selectOption('CANCEL')
    await decision.getByLabel('Evidence basis').selectOption('VERIFIED_NON_HANDOFF')
    await decision.getByLabel('Decision reason').fill('Synthetic parties did not exchange the item.')
    await decision.getByLabel('Evidence note').fill('The synthetic scenario records no reported physical handoff.')
    await decision.getByRole('button', { name: 'Confirm case decision' }).click()
    await expect(moderator.getByText('Case decision recorded.', { exact: true })).toBeVisible()
    await expect(seller.getByText('Cancelled', { exact: true })).toBeVisible()
    await expect(buyer.getByText('Cancelled', { exact: true })).toBeVisible()
    await guest.goto('/listings/' + listing.id)
    await expect(guest.getByRole('heading', { level: 1, name: listing.title })).toBeVisible()
  } finally { await Promise.allSettled(contexts.map((context) => context.close())) }
})
