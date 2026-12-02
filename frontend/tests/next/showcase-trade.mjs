// Start the synthetic test stack before running this script. Chromium and ffprobe are required.
// node frontend/tests/next/showcase-trade.mjs [output-directory] [exchange|match|case ...]
// Use a fresh output directory for selective reruns. Each invocation writes its own timing and verification files.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdir, readdir, rename, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { setTimeout as hold } from 'node:timers/promises'
import { chromium, expect } from '@playwright/test'
import {
  account, browserContext, caseItem, desktop, exchangeItem, matchItem, melbourneTime, message, mobile,
  origin, publicPickup, publish, read, runProof, seedReputation, write,
} from './showcase-trade-fixture.mjs'

const [directory = join(tmpdir(), 'campustrade-showcase-trade'), ...requested] = process.argv.slice(2)
const sections = ['exchange', 'match', 'case']
assert(requested.every(scene => sections.includes(scene)), 'Choose exchange, match, or case')
const selected = new Set(requested.length ? requested : sections)
const output = resolve(directory)
const timings = []
const runId = randomUUID()
const notes = { runId, origin, demo: true }
const heading = (page, name) => page.getByRole('heading', { name, exact: true, level: 1 })
const button = (within, name) => within.getByRole('button', { name, exact: true })
const dialog = (page, name) => page.getByRole('dialog', { name, exact: true })
const tradePanel = page => page.getByRole('region', { name: 'Trade details' })
const offerPanel = page => page.getByRole('region', { name: 'Current offer' })
const roomPath = id => '/rooms/' + id
const reviewPath = id => '/trades/' + id + '/reviews'

async function saveJson(name, value) {
  const path = join(output, name)
  await writeFile(path + '.tmp', JSON.stringify(value, null, 2) + '\n', { mode: 0o600 })
  await rename(path + '.tmp', path)
}

async function open(page, path, name) {
  const response = await page.goto(path, { waitUntil: 'domcontentloaded' })
  assert(response?.ok(), 'Could not open ' + path)
  await expect(heading(page, name)).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
}

async function frame(locator, top = 84) {
  await locator.evaluate((element, offset) => {
    window.scrollTo({ top: window.scrollY + element.getBoundingClientRect().top - offset, behavior: 'instant' })
  }, top)
}

async function screenshot(page, name) {
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    name + ' has horizontal overflow')
  if (page.viewportSize().width === mobile.width) await hold(400)
  await page.screenshot({ path: join(output, name + '.png'), animations: 'disabled' })
}

function videoInfo(path) {
  const raw = execFileSync('ffprobe', [
    '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height:format=duration', '-of', 'json', path,
  ], { encoding: 'utf8', timeout: 10_000 })
  const { streams: [stream], format } = JSON.parse(raw)
  return { ...stream, durationSeconds: Number(format.duration) }
}

async function record(page, name, opening, action) {
  const file = name + '.webm'
  const path = join(output, file)
  const viewport = page.viewportSize()
  const highlights = []
  await page.bringToFront()
  await page.screencast.start({ path, size: viewport })
  const start = performance.now()
  const mark = label => highlights.push({ atSeconds: Math.round((performance.now() - start) / 100) / 10, label })
  try {
    mark(opening)
    await hold(1250)
    await action(mark)
    await hold(Math.max(2900, 12_200 - (performance.now() - start)))
  } finally {
    await page.screencast.stop()
  }
  const { width, height, durationSeconds } = videoInfo(path)
  assert.deepEqual({ width, height }, viewport, file + ' does not match the capture viewport')
  assert(durationSeconds >= 10 && durationSeconds > highlights.at(-1).atSeconds, file + ' is incomplete')
  const scene = { file, viewport, durationSeconds, highlights }
  timings.push(scene)
  await saveJson('timings.json', timings)
  console.log(JSON.stringify(scene))
}

async function replaceText(field, value) {
  await field.fill('')
  await field.pressSequentially(value, { delay: 24 })
}

async function click(target) {
  await target.hover()
  await hold(300)
  await target.click()
}

async function commit(page, pathname, control) {
  const [response] = await Promise.all([
    page.waitForResponse(response => response.request().method() === 'POST'
      && new URL(response.url()).pathname === '/api/v2' + pathname),
    click(control),
  ])
  if (!response.ok()) {
    const problem = await response.json().catch(() => null)
    throw new Error(pathname + ' returned HTTP ' + response.status() + (problem?.detail ? ' · ' + problem.detail : ''))
  }
  return response.json()
}

async function denied(request, path, statuses = [404]) {
  const response = await request.get('/api/v2' + path, { maxRedirects: 0 })
  assert(statuses.includes(response.status()), 'Unexpected access to ' + path + ' (HTTP ' + response.status() + ')')
  return response.status()
}

async function exchange({ buyer, seller, staff, guest, mobileBuyer, buyerId, sellerId, zone }) {
  const listing = await publish(seller.request, staff.request, exchangeItem, zone)
  const title = listing.title
  await open(buyer, '/listings/' + listing.id, title)
  const opened = await commit(buyer, '/listings/' + listing.id + '/rooms', button(buyer, 'Open Deal Room'))
  const path = roomPath(opened.id)
  await expect(buyer).toHaveURL(origin + path)
  assert.equal(opened.buyerId, buyerId)
  assert.equal(opened.sellerId, sellerId)
  const buyerMessage = 'Is the lamp still available? I can collect it at Carlton Library after class.'
  const sellerMessage = 'Yes. The bulb is included, and the switch works. The only marks are underneath the base.'
  await message(buyer.request, opened.id, buyerMessage)
  await message(seller.request, opened.id, sellerMessage)
  await open(buyer, path, title)
  await expect(buyer.getByText(sellerMessage, { exact: true })).toBeVisible()
  await expect(buyer.getByRole('link', { name: 'Make offer', exact: true })).toBeVisible()
  assert((await read(seller.request, path + '/messages')).messages.some(row => row.text === buyerMessage),
    'The seller can independently read the saved buyer message')
  await denied(guest.request, path + '/messages', [401, 404])

  let first
  const initialTerms = 'I can collect it after my afternoon class.'
  await record(buyer, 'deal-room-offer', 'Buyer’s private Deal Room with both participants’ messages', async mark => {
    await click(buyer.getByRole('link', { name: 'Make offer', exact: true }))
    const form = dialog(buyer, 'Make an offer')
    await expect(form).toBeVisible()
    mark('The buyer opens the structured offer form')
    await replaceText(form.getByLabel('Offer amount (AUD)'), '40.00')
    await replaceText(form.getByLabel('Offer terms (optional)'), initialTerms)
    mark('A$40 and the buyer’s terms are ready to send')
    await hold(1150)
    first = await commit(buyer, '/listings/' + listing.id + '/offers', button(form, 'Send offer'))
    assert.deepEqual([first.roomId, first.amountMinor, first.state], [opened.id, 4000, 'OPEN'])
    await buyer.getByRole('status').getByRole('link', { name: 'Open Deal Room' }).click()
    await expect(offerPanel(buyer)).toContainText('$40.00')
    mark('A$40 appears in the room as the current offer')
  })
  await screenshot(buyer, 'deal-room-offer')

  await open(seller, path, title)
  await expect(offerPanel(seller)).toContainText('$40.00')
  const acceptedTerms = 'Includes the bulb. Pickup at Carlton Library works for me.'
  let counter
  await record(seller, 'deal-room-counteroffer', 'Seller’s independent view of the buyer’s A$40 offer', async mark => {
    await click(button(seller, 'Counter offer'))
    const form = dialog(seller, 'Counter offer')
    await expect(form).toBeVisible()
    await expect(form.getByLabel('Offer terms (optional)')).toHaveValue(initialTerms)
    mark('Seller opens the counteroffer while seeing the previous terms')
    await replaceText(form.getByLabel('Counteroffer amount (AUD)'), '44.00')
    await replaceText(form.getByLabel('Offer terms (optional)'), acceptedTerms)
    mark('A$44 and the proposed pickup terms are ready')
    await hold(1150)
    counter = await commit(seller, '/offers/' + first.id + '/counter', button(form, 'Send counteroffer'))
    assert.deepEqual([counter.roomId, counter.predecessorId, counter.amountMinor, counter.state],
      [opened.id, first.id, 4400, 'OPEN'])
    await expect(form).toHaveCount(0)
    await expect(offerPanel(seller)).toContainText('$44.00')
    mark('The current offer becomes A$44 and the earlier offer remains in history')
  })
  await screenshot(seller, 'deal-room-counteroffer')

  await open(buyer, path, title)
  await expect(offerPanel(buyer)).toContainText('$44.00')
  let tradePath
  await record(buyer, 'deal-room-reservation', 'Buyer sees the seller’s A$44 revision in the same room', async mark => {
    await click(button(buyer, 'Review offer and reservation'))
    const form = dialog(buyer, 'Accept and reserve')
    await expect(form.getByText(acceptedTerms, { exact: true })).toBeVisible()
    mark('Acceptance dialog shows the agreed amount, terms, and exclusive hold')
    await hold(1650)
    const reservation = await commit(buyer, '/offers/' + counter.id + '/accept', button(form, 'Confirm reservation'))
    assert.equal(reservation.state, 'ACCEPTED')
    assert(reservation.tradeId, 'Acceptance created a trade')
    tradePath = '/me/trades/' + reservation.tradeId
    await expect(tradePanel(buyer).getByText('Reserved for you', { exact: true })).toBeVisible()
    await expect(tradePanel(buyer)).toContainText(acceptedTerms)
    mark('Trade is reserved for the buyer with the accepted terms')
  })
  await screenshot(buyer, 'deal-room-reservation')
  const saved = await read(seller.request, tradePath)
  assert.deepEqual([saved.side, saved.roomId, saved.state, saved.snapshot.amountMinor, saved.snapshot.terms],
    ['SELLER', opened.id, 'RESERVED', 4400, acceptedTerms])
  const offerHistory = await read(buyer.request, path + '/offers')
  assert.deepEqual(offerHistory.map(({ id, state }) => [id, state]),
    [[counter.id, 'ACCEPTED'], [first.id, 'SUPERSEDED']])

  await open(seller, path, title)
  await expect(tradePanel(seller).getByText('Item reserved for the buyer', { exact: true })).toBeVisible()
  const pickupTime = melbourneTime(new Date(Math.ceil((Date.now() + 2 * 3600_000) / 1800_000) * 1800_000))
  const commandPath = '/trades/' + saved.id
  await record(seller, 'trade-pickup-proposal', 'Seller reviews the reserved item and accepted terms', async mark => {
    await click(button(seller, 'Arrange a pickup time'))
    const form = dialog(seller, 'Propose pickup')
    await form.getByLabel('Public pickup area').selectOption(zone.id)
    await form.getByLabel('Pickup date and time (Melbourne)').fill(pickupTime)
    mark('Seller chooses a public pickup area and local time')
    await hold(1450)
    const proposed = await commit(seller, commandPath + '/propose-meeting', button(form, 'Propose pickup'))
    assert.equal(proposed.meeting.status, 'PROPOSED')
    await expect(seller.getByRole('heading', { name: 'Pickup · Proposed' })).toBeVisible()
    mark('The seller’s pickup proposal is stored and awaiting confirmation')
  })

  await open(buyer, path, title)
  await expect(buyer.getByRole('heading', { name: 'Pickup · Proposed' })).toBeVisible()
  await record(buyer, 'trade-pickup-confirmation', 'Buyer sees the submitted pickup proposal', async mark => {
    await click(button(buyer, 'Review pickup confirmation'))
    const form = dialog(buyer, 'Confirm pickup')
    await expect(form.getByText(/Reservation deadline after confirmation/)).toBeVisible()
    mark('Buyer reviews the area, time, and updated reservation deadline')
    await hold(1450)
    const confirmed = await commit(buyer, commandPath + '/confirm-meeting', button(form, 'Confirm pickup'))
    assert.deepEqual([confirmed.confirmedMeeting.pickupZoneId, confirmed.meeting.status], [zone.id, 'CONFIRMED'])
    await expect(buyer.getByRole('heading', { name: 'Pickup · Confirmed' })).toBeVisible()
    mark('The confirmed public pickup appears in the room')
  })
  await screenshot(buyer, 'trade-pickup-confirmed')
  await open(mobileBuyer, path, title)
  const mobilePickup = mobileBuyer.getByRole('heading', { name: 'Pickup · Confirmed' })
  await expect(mobilePickup).toBeVisible()
  await screenshot(mobileBuyer, 'deal-room-mobile')
  await record(mobileBuyer, 'trade-pickup-mobile', 'The same buyer’s room in a 390px touch viewport', async mark => {
    await button(mobileBuyer, 'Transaction details').tap()
    const transactionHeading = mobileBuyer.getByRole('heading', { name: 'Transaction details' })
    await expect(transactionHeading).toBeFocused()
    await frame(transactionHeading, 18)
    mark('Mobile transaction details show the accepted terms and confirmed pickup')
  })
  await screenshot(mobileBuyer, 'trade-pickup-mobile')

  await open(seller, path, title)
  await expect(seller.getByRole('heading', { name: 'Pickup · Confirmed' })).toBeVisible()
  await record(seller, 'trade-handoff', 'Seller sees the confirmed pickup and available handoff action', async mark => {
    await click(button(seller, 'Review item handoff'))
    const form = dialog(seller, 'Report handoff')
    await expect(form).toBeVisible()
    mark('Handoff confirmation explains that the buyer still has to acknowledge receipt')
    await hold(1500)
    const handedOff = await commit(seller, commandPath + '/handoff', button(form, 'Report handoff'))
    assert.equal(handedOff.state, 'HANDOFF_REPORTED')
    await expect(tradePanel(seller)).toContainText('Waiting for the buyer to confirm receipt.')
    mark('Handoff is reported and awaiting the buyer’s receipt')
  })
  await screenshot(seller, 'trade-handoff')

  await open(buyer, path, title)
  await expect(tradePanel(buyer)).toContainText('The seller reported a handoff.')
  await record(buyer, 'trade-receipt', 'Buyer’s independent browser displays the seller’s recorded handoff', async mark => {
    await click(button(buyer, 'Review receipt confirmation'))
    const form = dialog(buyer, 'Confirm receipt')
    await expect(form).toBeVisible()
    mark('Buyer reviews the receipt confirmation')
    await hold(1500)
    const completed = await commit(buyer, commandPath + '/complete', button(form, 'Confirm receipt'))
    assert.equal(completed.state, 'COMPLETED')
    await expect(tradePanel(buyer).getByText('Completed', { exact: true })).toBeVisible()
    mark('The room moves to Completed')
  })
  await screenshot(buyer, 'trade-completed')
  const [sellerTrade, mobileTrade, events] = await Promise.all([
    read(seller.request, tradePath), read(mobileBuyer.request, tradePath), read(buyer.request, tradePath + '/events?limit=50'),
  ])
  assert(sellerTrade.state === 'COMPLETED' && mobileTrade.state === 'COMPLETED'
    && sellerTrade.completedAt === mobileTrade.completedAt && sellerTrade.id === mobileTrade.id
    && sellerTrade.reviewEligible === true, 'Both participants independently read the same completed transaction')
  for (const type of ['TradeReserved.v1', 'TradeHandoffReported.v1', 'TradeCompleted.v1']) {
    assert(events.some(event => event.type === type), 'Missing persistent event ' + type)
  }
  const publicUnavailable = await denied(guest.request, '/listings/' + listing.id)
  return { listingId: listing.id, roomId: opened.id, tradeId: saved.id,
    offerAmountsMinor: [first.amountMinor, counter.amountMinor], state: sellerTrade.state,
    deniedGuestListing: publicUnavailable, eventTypes: events.map(event => event.type) }
}

async function reputation({ buyer, seller, guest, sellerId, sellerName, mobileGuest }, tradeId) {
  const tradeRoute = '/trades/' + tradeId
  const publicNote = 'The lamp was as described and pickup at the library was straightforward.'
  await open(buyer, tradeRoute, 'Trade details')
  await expect(tradePanel(buyer).getByRole('heading', { name: exchangeItem.title, exact: true })).toBeVisible()
  const review = buyer.locator('summary', { hasText: 'Write a verified review' })
  await review.click()
  await frame(buyer.getByRole('heading', { name: 'Feedback and support' }))
  await buyer.getByLabel('How did the exchange go?').selectOption('SMOOTH')
  await buyer.getByLabel('Item description').selectOption('AS_DISCLOSED')
  await buyer.getByLabel('Optional review note').fill(publicNote)
  await buyer.getByLabel(/Publish this note on the member/).check()
  await record(buyer, 'trust-sealed-review', 'Buyer’s verified review is tied to the completed delivery', async mark => {
    const response = await commit(buyer, reviewPath(tradeId), button(buyer, 'Submit sealed review'))
    assert.equal(response.state, 'SEALED')
    await expect(buyer.getByText(/^Your review is sealed\./)).toBeVisible()
    mark('The first review stays sealed while the other participant can still submit')
  })
  await screenshot(buyer, 'trust-sealed-review')
  const sealed = await read(seller.request, reviewPath(tradeId))
  assert.equal(sealed.received, null, 'The seller cannot read the buyer’s sealed review')
  assert.deepEqual(await read(guest.request, '/members/' + sellerId + '/trust/reviews?role=SELLER'), [])

  await open(seller, tradeRoute, 'Trade details')
  await expect(tradePanel(seller).getByRole('heading', { name: exchangeItem.title, exact: true })).toBeVisible()
  await seller.locator('summary', { hasText: 'Write a verified review' }).click()
  await seller.getByLabel('How did the exchange go?').selectOption('SMOOTH')
  const released = await commit(seller, reviewPath(tradeId), button(seller, 'Submit sealed review'))
  assert.equal(released.state, 'RELEASED')
  await expect(seller.getByRole('heading', { name: 'Review you received' })).toBeVisible()
  const published = await read(guest.request, '/members/' + sellerId + '/trust/reviews?role=SELLER')
  assert.deepEqual(published.map(({ note, description }) => [note, description]), [[publicNote, 'AS_DISCLOSED']])

  seedReputation(sellerId)
  const summary = await read(guest.request, '/members/' + sellerId + '/trust?role=SELLER')
  const baseline = summary.dimensions.find(entry => entry.dimension === 'FULFILLMENT')
  assert.deepEqual([summary.eligibleTrades, summary.counterparties, baseline.positives, baseline.observations, baseline.raw],
    [5, 5, 5, 5, 1])
  assert(Number.isInteger(summary.score) && summary.score <= 100)
  const profile = '/profiles/' + sellerId
  await open(guest, profile, sellerName)
  const trust = guest.getByRole('region', { name: 'Trading reputation' })
  await expect(trust.locator('.trust-score strong')).toHaveText(summary.score + ' / 100')
  const fulfillment = trust.getByRole('button', { name: /^Following through/ })
  await fulfillment.click()
  await expect(fulfillment).toHaveAttribute('aria-pressed', 'true')
  await expect(trust.locator('.trust-readout')).toContainText(Math.round(baseline.estimate * 100) + '%')
  await screenshot(guest, 'trust-reputation-adjusted')
  await record(guest, 'trust-reputation', 'Public seller reputation shows the adjusted estimate and sample sizes', async mark => {
    await click(button(trust, 'Observed results'))
    await expect(trust.locator('.trust-readout')).toContainText('100%')
    mark('Observed results show five favourable exchanges out of five')
    await hold(1300)
    await click(trust.getByRole('button', { name: /^Item as described/ }))
    await expect(trust.locator('.trust-readout')).toContainText('Item as described')
    mark('Selecting the description dimension reveals its separate sample')
    await hold(1250)
    await click(trust.getByText('How this score works', { exact: true }))
    await expect(trust.getByText(/A score requires at least five eligible trades/)).toBeVisible()
    mark('The scoring rule discloses the sample threshold and treatment of missing observations')
  })
  await screenshot(guest, 'trust-reputation')
  await open(mobileGuest, profile, sellerName)
  const mobileTrust = mobileGuest.getByRole('region', { name: 'Trading reputation' })
  await mobileTrust.getByRole('button', { name: /^Following through/ }).tap()
  await button(mobileTrust, 'Observed results').tap()
  await expect(mobileTrust.locator('.trust-readout')).toContainText('100%')
  await frame(mobileTrust, 70)
  await screenshot(mobileGuest, 'trust-reputation-mobile')
  return { historySource: 'Dated synthetic trust-ledger acceptance envelopes', score: summary.score,
    eligibleTrades: summary.eligibleTrades, counterparties: summary.counterparties, dimensions: summary.dimensions,
    sameTradeSealedThenReleased: true, releasedPublicReview: published.length }
}

async function smartMatch({ buyer, seller, staff, mobileBuyer, zone }) {
  const matchKey = 'showcase' + runId.replaceAll('-', '').slice(0, 12)
  const listing = await publish(seller.request, staff.request, matchItem, zone, matchKey)
  const requestTitle = 'Weekday backpack for class'
  const request = await write(buyer.request, '/want-board/requests', {
    title: requestTitle, keywords: 'canvas daypack ' + matchKey, categoryIds: [matchItem.categoryId],
    minPriceMinor: 0, maxPriceMinor: 4000, conditions: ['good', 'like-new'], publicScope: true,
    campusIds: [], pickupZoneIds: [zone.id], radiusZoneId: null, radiusKm: null,
    deadline: new Date(Date.now() + 3 * 86_400_000).toISOString(), alertsEnabled: false,
  })
  const path = '/want-board?request=' + request.id
  const matchPath = '/want-board/requests/' + request.id + '/matches'
  const matches = await read(buyer.request, matchPath)
  assert.deepEqual(matches.items.map(({ listing: item }) => item.id), [listing.id])
  await open(buyer, path, 'Want Board')
  const results = buyer.getByRole('region', { name: 'Smart Match' })
  const matchLink = buyer.getByRole('link', { name: listing.title, exact: true })
  const matchRow = results.locator('li.want-match').filter({ has: matchLink })
  await expect(matchLink).toBeVisible()
  await record(buyer, 'smart-match', 'The buyer’s Want Board request matches an eligible backpack', async mark => {
    const filters = results.getByText('Narrow these matches', { exact: true })
    await click(filters)
    const cap = results.getByRole('slider', { name: 'Price cap' })
    await cap.press('Home')
    await expect(results.getByText('Showing 0 of 1 loaded listings', { exact: true })).toBeVisible()
    mark('Lowering the result price cap removes the listing from the current view')
    await hold(1250)
    await click(button(results, 'Reset filters'))
    await click(filters)
    await click(matchRow.getByText('Why it matches', { exact: true }))
    await expect(matchRow.getByText('$32.00 within $0.00 – $40.00', { exact: true })).toBeVisible()
    await expect(matchRow.getByText('The listing matched the requested search terms.', { exact: true })).toBeVisible()
    mark('Match reasons explain budget, condition, requested category, search terms, and pickup area')
  })
  await screenshot(buyer, 'smart-match')
  await open(mobileBuyer, path, 'Want Board')
  const mobileMatch = mobileBuyer.locator('li.want-match').filter({ hasText: listing.title })
  await mobileMatch.getByText('Why it matches', { exact: true }).tap()
  await expect(mobileMatch.getByText('$32.00 within $0.00 – $40.00', { exact: true })).toBeVisible()
  await frame(mobileBuyer.getByRole('heading', { name: 'Smart Match' }), 70)
  await screenshot(mobileBuyer, 'smart-match-mobile')

  await open(seller, '/want-board?view=selling', 'Want Board')
  const sellerCard = seller.locator('li.want-seller-card').filter({
    has: seller.locator('option').filter({ hasText: listing.title }),
  })
  await expect(sellerCard).toBeVisible()
  await expect(seller.getByText(requestTitle, { exact: true })).toHaveCount(0)
  await record(seller, 'want-board-seller-proposal', 'Seller sees an eligible request with its private title withheld', async mark => {
    await sellerCard.getByLabel('Your eligible listings').selectOption(listing.id)
    await commit(seller, '/want-board/requests/' + request.id + '/proposals', button(sellerCard, 'Propose listing'))
    await expect(seller.getByText('Proposed ' + listing.title, { exact: true })).toBeVisible()
    mark('The seller proposes their matching listing from the Want Board')
  })
  await screenshot(seller, 'want-board-seller-proposal')
  await open(buyer, path, 'Want Board')
  const proposal = buyer.locator('.want-proposal-results').filter({ hasText: listing.title })
  await expect(proposal.getByRole('heading', { name: 'Seller proposals' })).toBeVisible()
  await screenshot(buyer, 'want-board-buyer-proposal')
  const [savedRequest, savedMatch, buyerOffers] = await Promise.all([
    read(buyer.request, '/want-board/requests/' + request.id), read(buyer.request, matchPath), read(buyer.request, '/me/offers'),
  ])
  assert.equal(savedRequest.criteria.maxPriceMinor, 4000)
  assert(savedMatch.proposals.some(({ match }) => match.listing.id === listing.id))
  assert(!buyerOffers.some(offer => offer.listingId === listing.id), 'A seller suggestion must not create an offer for the buyer')
  return { listingId: listing.id, requestId: request.id, matchedListingCount: matches.items.length,
    reasons: matches.items[0].reasons, persistedBudgetMinor: savedRequest.criteria.maxPriceMinor,
    proposalSaved: true, unsolicitedOfferCreated: false }
}

async function casework({ buyer, seller, staff, guest, independent, zone }) {
  const listing = await publish(seller.request, staff.request, caseItem, zone)
  const trade = await write(buyer.request, '/listings/' + listing.id + '/reserve', {}, { revision: listing.revision })
  const excerpt = 'There is a fine line under the chair seat. I had not noticed it while listing the chair.'
  const source = await message(seller.request, trade.roomId, excerpt)
  const commandPath = '/trades/' + trade.id
  const handoff = await write(seller.request, commandPath + '/handoff', {}, { revision: trade.version })
  const completed = await write(buyer.request, commandPath + '/complete', {}, { revision: handoff.version })
  assert(completed.state === 'COMPLETED' && completed.reviewEligible, 'This report requires a completed native exchange')
  const statement = 'After taking the chair home, I saw what looked like a crack under the seat. The listing mentioned scuffing only.'
  await open(buyer, '/trades/' + trade.id, 'Trade details')
  await expect(tradePanel(buyer).getByRole('heading', { name: listing.title, exact: true })).toBeVisible()
  await buyer.locator('summary', { hasText: 'Report a trade concern' }).click()
  await buyer.getByLabel('Report reason').selectOption('MISDESCRIPTION')
  await buyer.getByLabel('What happened?').fill(statement)
  await buyer.getByLabel('Evidence from this trade').selectOption(source.id)
  await buyer.getByLabel('Share this excerpt with the assigned case reviewer').check()
  const report = await commit(buyer, '/reports', button(buyer, 'Send report'))
  const memberPath = '/trust/cases/' + report.id
  const staffPath = '/review/trust-cases/' + report.id
  const staffApi = '/ops/trust-cases/' + report.id
  const memberApi = '/cases/' + report.id
  await expect(buyer).toHaveURL(origin + memberPath)
  const deniedGuest = await denied(guest.request, memberApi, [401, 404])
  const deniedSubject = await denied(seller.request, memberApi)
  const deniedBeforeAssignment = await denied(staff.request, staffApi)
  await open(staff, '/review/trust-cases', 'Trust casework')
  const row = staff.getByRole('listitem').filter({ hasText: 'Case ' + report.id.slice(0, 8) })
  await commit(staff, staffApi + '/assign', button(row, 'Take assignment'))
  await expect(staff).toHaveURL(origin + staffPath)
  await expect(staff.getByRole('heading', { name: 'Case evidence' })).toBeVisible()
  const assigned = await read(staff.request, staffApi)
  const entry = assigned.evidence.find(item => item.kind === 'ROOM_EXCERPT')
  assert.equal(entry?.excerpt, excerpt)
  await denied(independent.request, staffApi)

  const decision = 'The seller’s statement corroborates the previously undisclosed condition of the chair seat.'
  await record(staff, 'trust-safety-casework', 'Assigned reviewer opens an item description case in the staff workspace', async mark => {
    await click(staff.getByRole('button', { name: /^Room excerpt/ }))
    await expect(staff.getByText(excerpt, { exact: true })).toBeVisible()
    await expect(staff.getByText(statement, { exact: true })).toHaveCount(0)
    mark('The reviewer inspects the consented room excerpt')
    await screenshot(staff, 'trust-safety-evidence')
    await hold(1000)
    await click(button(staff, 'Use in decision'))
    await expect(staff.getByLabel('Evidence for this decision')).toHaveValue(entry.id)
    await staff.getByLabel('Outcome').selectOption('CONFIRM')
    await staff.getByLabel('Reason shared with the members').fill(decision)
    mark('The finding is bound to the selected evidence and a member-visible reason')
    await hold(1200)
    await commit(staff, '/ops/cases/' + report.id + '/decisions', button(staff, 'Record decision and notify member'))
    await expect(staff.getByText(decision, { exact: true })).toBeVisible()
    mark('Reviewer saves the decision to the case history')
  })
  await screenshot(staff, 'trust-safety-casework')
  await open(seller, memberPath, 'Item description case')
  await expect(seller.getByText(decision, { exact: true })).toBeVisible()
  await expect(seller.getByText(excerpt, { exact: true })).toHaveCount(0)
  await screenshot(seller, 'trust-safety-member-decision')

  const appeal = 'The line may be in the finish. The chair was stable at pickup.'
  await seller.getByLabel('Why should the decision be reviewed?').fill(appeal)
  await commit(seller, memberApi + '/appeals', button(seller, 'Submit appeal'))
  await expect(seller.getByText('Under appeal', { exact: true })).toBeVisible()
  await open(independent, '/review/trust-cases', 'Trust casework')
  const appealRow = independent.getByRole('listitem').filter({ hasText: 'Case ' + report.id.slice(0, 8) })
  await commit(independent, staffApi + '/assign', button(appealRow, 'Take assignment'))
  await denied(staff.request, staffApi)
  await independent.getByLabel('Outcome').selectOption('OVERTURN')
  await independent.getByLabel('Evidence for this decision').selectOption({ label: 'Appeal · ' + appeal })
  const ruling = 'Independent review found that the excerpt did not establish structural damage to the seat.'
  await independent.getByLabel('Reason shared with the members').fill(ruling)
  await commit(independent, '/ops/cases/' + report.id + '/decisions', button(independent, 'Record decision and notify member'))
  await open(seller, memberPath, 'Item description case')
  await expect(seller.getByText(ruling, { exact: true })).toBeVisible()
  const final = await read(seller.request, memberApi)
  assert.deepEqual(final.rulings.map(item => item.outcome).sort(), ['CONFIRM', 'OVERTURN'])
  assert(!final.evidence.some(item => item.excerpt === excerpt), 'Participant response withholds the other member’s excerpt')
  await screenshot(seller, 'trust-safety-appeal')
  return { caseId: report.id, tradeId: trade.id, deniedGuest, deniedSubject, deniedBeforeAssignment,
    decisions: final.rulings.map(item => item.outcome), independentAssignmentVerified: true }
}

await mkdir(output, { recursive: true, mode: 0o700 })
const claimName = '.showcase-capture.lock'
const claim = join(output, claimName)
try {
  await writeFile(claim, runId + '\n', { mode: 0o600, flag: 'wx' })
} catch (error) {
  if (error.code === 'EEXIST') throw new Error('Choose a fresh output directory. A capture has claimed ' + output)
  throw error
}
let proof
let browser
try {
  const existing = (await readdir(output)).filter(file => file !== claimName)
  assert(!existing.length, 'Choose a fresh output directory. Capture output already exists in ' + output)
  proof = runProof('create', runId)
  browser = await chromium.launch()
  const accounts = {}
  const contexts = {}
  const roles = ['buyer', 'seller', 'moderator', ...(selected.has('case') ? ['appeal-reviewer'] : [])]
  for (const role of roles) {
    contexts[role] = await browserContext(browser, proof)
    accounts[role] = await account(contexts[role], role, runId)
  }
  assert.equal(new Set(roles.map(role => accounts[role].id)).size, roles.length)
  const [guest, mobileBuyer, mobileGuest] = await Promise.all([
    browserContext(browser, proof, desktop),
    browserContext(browser, proof, mobile, accounts.buyer),
    browserContext(browser, proof, mobile),
  ])
  const pages = {
    buyer: await contexts.buyer.newPage(), seller: await contexts.seller.newPage(),
    staff: await contexts.moderator.newPage(), independent: await contexts['appeal-reviewer']?.newPage(),
    guest: await guest.newPage(), mobileBuyer: await mobileBuyer.newPage(), mobileGuest: await mobileGuest.newPage(),
    buyerId: accounts.buyer.id, sellerId: accounts.seller.id, sellerName: accounts.seller.name,
    zone: await publicPickup(contexts.seller.request),
  }
  const html = await (await guest.request.get('/', { maxRedirects: 0 })).text()
  const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+\.(?:js|css))"/g)].map(match => match[1])
  assert(assets.length, 'Could not identify compiled showcase assets')
  Object.assign(notes, { chromium: browser.version(), assets })
  if (selected.has('exchange')) {
    notes.exchange = await exchange(pages)
    await saveJson('verification.json', notes)
    notes.reputation = await reputation(pages, notes.exchange.tradeId)
    await saveJson('verification.json', notes)
  }
  if (selected.has('match')) {
    notes.match = await smartMatch(pages)
    await saveJson('verification.json', notes)
  }
  if (selected.has('case')) {
    notes.casework = await casework(pages)
    await saveJson('verification.json', notes)
  }
} finally {
  try {
    try {
      await browser?.close()
    } finally {
      if (proof) runProof('delete', runId)
    }
  } finally {
    await unlink(claim)
  }
}
