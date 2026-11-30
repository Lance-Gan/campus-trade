import { expect, test } from '@playwright/test'
import type { APIRequestContext, BrowserContext, Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import type { TrustCaseAck, TrustCaseAssignmentAccess, TrustCaseDetail } from '../../next/casework-wire.generated'
import type { TrustSummary } from '../../next/reputation-wire.generated'
import type { WantCriteria, WantMatchPage, WantRequest } from '../../next/want-board-wire.generated'
import { nextTestOrigin as origin, verifyRunProof } from './run-proof'

interface Listing { id: string; revision: number }
interface Session { csrfToken: string; viewer: { demo: boolean } | null }
interface Trade { id: string; roomId: string; version: number }

const zone = '00000000-0000-4000-8000-000000000201'
const fixturePhoto = fileURLToPath(new URL('../../../deploy/next/fixtures/lamp.jpg', import.meta.url))
const ledgerFixture = fileURLToPath(new URL('../../../scripts/next/trust-ledger-smoke.py', import.meta.url))

async function get<T>(request: APIRequestContext, path: string): Promise<T> {
  const response = await request.get('/api/v2' + path, { maxRedirects: 0 })
  expect(response.ok(), path + ' returned HTTP ' + response.status()).toBeTruthy()
  return response.json()
}

async function headers(request: APIRequestContext, revision?: number, key: string = randomUUID()) {
  const session = await get<Session>(request, '/session')
  return { Origin: origin, 'X-CSRF-Token': session.csrfToken, 'Idempotency-Key': key,
    ...(revision === undefined ? {} : { 'If-Match': '"' + revision + '"' }) }
}

async function post<T>(request: APIRequestContext, path: string, data: object, revision?: number, key?: string): Promise<T> {
  const response = await request.post('/api/v2' + path, { headers: await headers(request, revision, key), data, maxRedirects: 0 })
  if (!response.ok()) throw new Error(path + ' returned HTTP ' + response.status() + ' ' + (await response.text()).slice(0, 300))
  return response.json()
}

async function publish(seller: APIRequestContext, staff: APIRequestContext, title: string) {
  const listing = await post<Listing>(seller, '/studio/listings', {
    title, description: 'Synthetic desk lamp for browser acceptance.', defects: 'Small scuff on the base.',
    condition: 'good', categoryId: 'home', priceMinor: 4800, scope: 'public', pickupZoneId: zone,
  })
  const owner = '/studio/listings/' + listing.id
  const upload = await seller.post('/api/v2' + owner + '/photos', {
    headers: await headers(seller, listing.revision),
    multipart: { file: { name: 'lamp.jpg', mimeType: 'image/jpeg', buffer: await readFile(fixturePhoto) } },
  })
  expect(upload.ok()).toBeTruthy()
  const photo = await upload.json() as Listing
  const queued = await post<Listing>(seller, owner + '/submit', {}, photo.revision)
  const review = '/review/listings/' + listing.id
  const assigned = await post<Listing>(staff, review + '/assign', {}, queued.revision)
  return post<Listing>(staff, review + '/approve', { reason: 'Synthetic experience acceptance fixture.' }, assigned.revision)
}

async function mobileFits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(() => window.innerWidth))
}

test('public trust evidence compares recorded outcomes with the actual adjusted estimate', async ({ page }, info) => {
  await verifyRunProof(page.request)
  const fixture = JSON.parse(execFileSync('python3', ['-B', ledgerFixture, '--browser-fixture'], { encoding: 'utf8', timeout: 45_000 })) as { subject: string }
  const summary = await get<TrustSummary>(page.request, '/members/' + fixture.subject + '/trust?role=SELLER')
  const sample = summary.dimensions.find(dimension => dimension.dimension === 'FULFILLMENT')!
  expect([summary.score, sample.observations, sample.positives, sample.raw]).toEqual([78, 5, 5, 1])

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/profiles/' + fixture.subject)
  const trust = page.getByRole('region', { name: 'Trading reputation' })
  const detail = trust.locator('.trust-readout')
  await expect(trust.getByText('5 of 5 favourable', { exact: true })).toBeVisible()
  await expect(detail.getByText(Math.round(sample.estimate * 100) + '%', { exact: true })).toBeVisible()
  const observed = trust.getByRole('button', { name: 'Observed results' })
  await observed.focus()
  await observed.press('Space')
  await expect(observed).toHaveAttribute('aria-pressed', 'true')
  await expect(detail.getByText('100%', { exact: true })).toBeVisible()
  await expect(detail.getByText('5', { exact: true })).toBeVisible()
  await expect(trust.locator('.trust-score strong')).toHaveText('78 / 100')
  await mobileFits(page)
  await page.screenshot({ path: info.outputPath('trust-observed-mobile.png'), fullPage: true, animations: 'disabled' })

  await trust.getByRole('button', { name: 'As a buyer' }).click()
  await expect(trust.getByText('New member', { exact: true })).toBeVisible()
  await expect(trust.getByText('No eligible observations in this period.', { exact: true })).toBeVisible()
  await expect(observed).toHaveCount(0)
})

test('mobile request filters and assigned evidence link to their native workflows', async ({ browser }, info) => {
  const contexts: BrowserContext[] = []
  try {
    for (const viewport of [{ width: 320, height: 780 }, { width: 1280, height: 900 }, { width: 1280, height: 900 }]) {
      const mobile = viewport.width === 320
      contexts.push(await browser.newContext({ baseURL: origin, viewport, isMobile: mobile, hasTouch: mobile }))
    }
    const independent = await browser.newContext({ baseURL: origin })
    contexts.push(independent)
    await Promise.all(contexts.map(context => verifyRunProof(context.request)))
    const [buyer, seller, staff] = await Promise.all(contexts.slice(0, 3).map(context => context.newPage()))
    const token = randomUUID().slice(0, 8).replaceAll('-', '')
    const registration = await post<Session>(buyer.request, '/session/register', {
      email: 'want-evidence-' + token + '@demo.invalid', password: randomUUID() + '!A7', displayName: 'Synthetic Want buyer ' + token,
    })
    expect(registration.viewer?.demo).toBe(true)
    await post(seller.request, '/session/demo', { role: 'seller' })
    await post(staff.request, '/session/demo', { role: 'moderator' })
    await post(independent.request, '/session/demo', { role: 'appeal-reviewer' })

    const title = 'Desk lamp ' + token
    const listing = await publish(seller.request, staff.request, title)
    const criteria: WantCriteria = {
      title: 'Looking for a desk lamp ' + token, keywords: token, categoryIds: ['home'], minPriceMinor: 0, maxPriceMinor: 5000,
      conditions: ['good', 'like-new'], publicScope: true, campusIds: [], pickupZoneIds: [zone],
      radiusZoneId: null, radiusKm: null, deadline: new Date(Date.now() + 86_400_000).toISOString(), alertsEnabled: false,
    }
    const request = await post<WantRequest>(buyer.request, '/want-board/requests', criteria)
    const other = await post<WantRequest>(buyer.request, '/want-board/requests', { ...criteria, title: 'Another lamp to compare', keywords: 'other' + token })
    const serverMatches = await get<WantMatchPage>(buyer.request, '/want-board/requests/' + request.id + '/matches')
    expect(serverMatches.items.map(({ listing }) => listing.id)).toEqual([listing.id])

    await buyer.goto('/want-board?request=' + request.id)
    const selector = buyer.getByLabel('Current request')
    await expect(selector).toBeVisible()
    const match = buyer.getByRole('link', { name: title, exact: true })
    await expect(match).toBeVisible()
    await selector.selectOption(other.id)
    await expect(buyer.getByText('No matching listings right now.', { exact: true })).toBeVisible()
    await selector.selectOption(request.id)
    await expect(match).toBeVisible()

    const results = buyer.getByRole('region', { name: 'Smart Match' })
    const filters = results.getByText('Narrow these matches', { exact: true })
    await filters.press('Enter')
    const cap = results.getByRole('slider', { name: 'Price cap' })
    await expect(cap).toHaveAttribute('aria-valuetext', '$50.00')
    await cap.press('Home')
    await expect(results.getByText('Showing 0 of 1 loaded listings')).toBeVisible()
    await expect(match).toHaveCount(0)
    await results.getByRole('button', { name: 'Reset filters' }).click()
    await results.getByRole('combobox', { name: 'Condition', exact: true }).selectOption('like-new')
    await expect(results.getByText('No listings match these filters.')).toBeVisible()
    await results.getByRole('button', { name: 'Reset filters' }).click()
    await filters.click()
    const row = buyer.locator('li.want-match').filter({ has: match })
    await row.getByText('Why it matches', { exact: true }).click()
    await expect(row.getByText('$48.00 within $0.00 – $50.00', { exact: true })).toBeVisible()
    await expect(row.getByText('The listing matched the requested search terms.', { exact: true })).toBeVisible()
    await mobileFits(buyer)
    await buyer.screenshot({ path: info.outputPath('want-explanation-mobile.png'), fullPage: true, animations: 'disabled' })
    expect((await get<WantRequest>(buyer.request, '/want-board/requests/' + request.id)).criteria.maxPriceMinor).toBe(5000)

    const trade = await post<Trade>(buyer.request, '/listings/' + listing.id + '/reserve', {}, listing.revision)
    const excerpt = 'Synthetic seller message acknowledging a scuff under the lamp.'
    const messageId = randomUUID()
    const message = await post<{ id: string }>(seller.request, '/rooms/' + trade.roomId + '/messages', { text: excerpt, clientMessageId: messageId }, undefined, messageId)
    const handedOff = await post<Trade>(seller.request, '/trades/' + trade.id + '/handoff', {}, trade.version)
    await post<Trade>(buyer.request, '/trades/' + trade.id + '/complete', {}, handedOff.version)
    const statement = 'The synthetic buyer noticed an additional marked area.'
    const report = await post<TrustCaseAck>(buyer.request, '/reports', {
      tradeId: trade.id, issue: 'MISDESCRIPTION', statement, attachment: { kind: 'ROOM_EXCERPT', sourceId: message.id, consent: true },
    }, 0)
    const reviewPath = '/review/trust-cases/' + report.id
    const staffPath = '/ops/trust-cases/' + report.id
    await post(staff.request, staffPath + '/assign', {}, report.version)
    const evidencePath = '/api/v2' + staffPath
    const accessPath = evidencePath + '/access'
    let evidenceReads = 0
    let assignmentChecks = 0
    staff.on('request', request => {
      const path = new URL(request.url()).pathname
      if (path === evidencePath) evidenceReads += 1
      if (path === accessPath) assignmentChecks += 1
    })
    const evidenceResponse = staff.waitForResponse(response => new URL(response.url()).pathname === evidencePath && response.ok())
    await staff.goto(reviewPath)
    const assigned = await (await evidenceResponse).json() as TrustCaseDetail
    const authorisedExcerpt = assigned.evidence.find(record => record.kind === 'ROOM_EXCERPT')!
    expect(authorisedExcerpt.excerpt).toBe(excerpt)
    await staff.getByRole('button', { name: /^Report/ }).press('Enter')
    await expect(staff.getByText(statement, { exact: true })).toBeVisible()
    await staff.getByRole('button', { name: /^Room excerpt/ }).press('Enter')
    await expect(staff.getByText(excerpt, { exact: true })).toBeVisible()
    await expect(staff.getByText(statement, { exact: true })).toHaveCount(0)
    await staff.getByRole('button', { name: 'Use in decision' }).click()
    const decisionEvidence = staff.getByLabel('Evidence for this decision')
    await expect(decisionEvidence).toHaveValue(authorisedExcerpt.id)
    await expect(decisionEvidence).toBeFocused()
    await staff.screenshot({ path: info.outputPath('case-selected-desktop.png'), fullPage: true, animations: 'disabled' })
    await expect.poll(() => assignmentChecks).toBeGreaterThanOrEqual(3)
    expect(evidenceReads).toBe(1)

    await seller.goto('/trust/cases/' + report.id)
    await expect(seller.getByRole('heading', { name: 'Case unavailable' })).toBeVisible()
    await expect(seller.getByText(excerpt, { exact: true })).toHaveCount(0)
    await staff.getByLabel('Outcome').selectOption('CONFIRM')
    const ruling = 'The assigned reviewer considered the documented condition.'
    await staff.getByLabel('Reason shared with the members').fill(ruling)
    const [decision] = await Promise.all([
      staff.waitForResponse(response => new URL(response.url()).pathname === '/api/v2/ops/cases/' + report.id + '/decisions'
        && response.request().method() === 'POST'),
      staff.getByRole('button', { name: 'Record decision and notify member' }).click(),
    ])
    expect(decision.ok(), 'Decision returned HTTP ' + decision.status() + ' ' + (decision.ok() ? '' : await decision.text())).toBeTruthy()
    await staff.getByRole('link', { name: 'Decision history' }).click()
    await expect(staff).toHaveURL(/#case-decisions$/)
    await expect(staff.getByText(ruling, { exact: true })).toBeVisible()
    await seller.reload()
    await expect(seller.getByText(ruling, { exact: true })).toBeVisible()
    await expect(seller.getByText(excerpt, { exact: true })).toHaveCount(0)
    await staff.bringToFront()
    await staff.getByRole('button', { name: /^Room excerpt/ }).click()
    await expect(staff.getByText(excerpt, { exact: true })).toBeVisible()
    const revoked = staff.waitForResponse(response => new URL(response.url()).pathname === accessPath && response.status() === 404)
    const confirmation = await decision.json() as TrustCaseAck
    const appeal = await post<TrustCaseAck>(seller.request, '/cases/' + report.id + '/appeals', {
      reason: 'Please have an independent reviewer consider the documented condition.',
    }, confirmation.version)
    const reassigned = await post<TrustCaseAck>(independent.request, staffPath + '/assign', {}, appeal.version)
    const appealAssignment = await get<TrustCaseAssignmentAccess>(independent.request, staffPath + '/access')
    expect(appealAssignment.version).toBe(reassigned.version)
    await revoked
    expect(new URL(staff.url()).pathname).toBe(reviewPath)
    await expect(staff.getByRole('heading', { name: 'Case unavailable' })).toBeVisible()
    await expect(staff.locator('#case-evidence-excerpt')).toHaveCount(0)
    await expect(staff.getByText(excerpt, { exact: true })).toHaveCount(0)
  } finally {
    await Promise.all(contexts.map(context => context.close()))
  }
})

test('an assigned case clears at its deadline while a genuine access response is delayed', async ({ browser }) => {
  const contexts: BrowserContext[] = []
  let releaseAccess = () => {}
  try {
    for (let index = 0; index < 3; index++) contexts.push(await browser.newContext({ baseURL: origin }))
    const [buyer, seller, reviewer] = contexts
    await Promise.all(contexts.map(context => verifyRunProof(context.request)))
    const token = randomUUID().slice(0, 8)
    await post(buyer.request, '/session/register', {
      email: 'case-deadline-' + token + '@demo.invalid', password: randomUUID() + '!A7', displayName: 'Synthetic expiry buyer ' + token,
    })
    await post(seller.request, '/session/demo', { role: 'seller' })
    await post(reviewer.request, '/session/demo', { role: 'moderator' })
    const listing = await publish(seller.request, reviewer.request, 'Reading light ' + token)
    const trade = await post<Trade>(buyer.request, '/listings/' + listing.id + '/reserve', {}, listing.revision)
    const evidence = 'Synthetic case statement for the reviewer assignment deadline.'
    const report = await post<TrustCaseAck>(buyer.request, '/reports', {
      tradeId: trade.id, issue: 'MISDESCRIPTION', statement: evidence,
    }, 0)
    const path = '/ops/trust-cases/' + report.id
    await post(reviewer.request, path + '/assign', {}, report.version)
    const assignment = await get<TrustCaseAssignmentAccess>(reviewer.request, path + '/access')
    expect(Object.keys(assignment).sort()).toEqual(['assignedUntil', 'version'])
    const deadline = Date.parse(assignment.assignedUntil)
    expect(deadline).toBeGreaterThan(Date.now())

    const staff = await reviewer.newPage()
    const accessUrl = origin + '/api/v2' + path + '/access'
    const evidenceUrl = origin + '/api/v2' + path
    let markPending: (status: number) => void = () => {}
    const pending = new Promise<number>(resolve => { markPending = resolve })
    const released = new Promise<void>(resolve => { releaseAccess = resolve })
    let accessRequests = 0
    let evidenceRequests = 0
    staff.on('request', request => { if (request.url() === evidenceUrl) evidenceRequests += 1 })
    await staff.route(accessUrl, async route => {
      accessRequests += 1
      if (accessRequests === 1) return route.continue()
      const response = await route.fetch()
      markPending(response.status())
      await released
      await route.fulfill({ response })
    })
    await staff.clock.install({ time: new Date(deadline - 4_800) })
    await staff.goto('/review/trust-cases/' + report.id)
    await expect(staff.getByText(evidence, { exact: true })).toBeVisible()
    await expect.poll(() => accessRequests).toBeGreaterThanOrEqual(2)
    expect(await pending).toBe(200)
    const remaining = deadline - await staff.evaluate(() => Date.now())
    expect(remaining).toBeGreaterThan(0)
    expect(evidenceRequests).toBe(1)
    await staff.clock.fastForward(remaining + 40)
    await expect(staff.getByRole('heading', { name: 'Case unavailable' })).toBeVisible()
    await expect(staff.locator('#case-evidence-excerpt')).toHaveCount(0)

    const delivered = staff.waitForResponse(response => response.url() === accessUrl && response.status() === 200)
    releaseAccess()
    await delivered
    await expect(staff.getByText(evidence, { exact: true })).toHaveCount(0)
    expect(evidenceRequests).toBe(1)
  } finally {
    releaseAccess()
    await Promise.all(contexts.map(context => context.close()))
  }
})
