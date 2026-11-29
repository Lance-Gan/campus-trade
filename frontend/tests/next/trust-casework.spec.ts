import { test, expect } from '@playwright/test'
import type { BrowserContext, Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { nextTestOrigin as origin, verifyRunProof } from './run-proof'

interface Listing { id: string; revision: number }
interface Trade { id: string; roomId: string; version: number }
interface Session { csrfToken: string; viewer: { id: string; demo: boolean } }

async function post<T>(page: Page, path: string, data: object, revision?: number, key = randomUUID()): Promise<T> {
  const session = await (await page.request.get('/api/v2/session')).json() as Session
  const response = await page.request.post('/api/v2' + path, {
    headers: { Origin: origin, 'X-CSRF-Token': session.csrfToken, 'Idempotency-Key': key,
      ...(revision === undefined ? {} : { 'If-Match': '"' + revision + '"' }) }, data,
  })
  expect(response.ok(), path + ' returned ' + response.status()).toBeTruthy()
  return response.json()
}

async function nativeTrade(seller: Page, buyer: Page, staff: Page, token: string, excerpt: string) {
  const draft = await post<Listing>(seller, '/studio/listings', {
    title: 'Trust browser fixture ' + token, description: 'Synthetic desk lamp for a completed exchange.',
    condition: 'good', defects: 'Small scratch on base.', priceMinor: 1800, categoryId: 'home',
    scope: 'public', pickupZoneId: '00000000-0000-4000-8000-000000000201', pickupPreference: 'flexible',
  })
  const owner = '/studio/listings/' + draft.id
  const session = await (await seller.request.get('/api/v2/session')).json() as Session
  const uploaded = await seller.request.post('/api/v2' + owner + '/photos', {
    headers: { Origin: origin, 'X-CSRF-Token': session.csrfToken, 'If-Match': '"' + draft.revision + '"', 'Idempotency-Key': randomUUID() },
    multipart: { file: { name: 'lamp.jpg', mimeType: 'image/jpeg', buffer: await readFile(
      fileURLToPath(new URL('../../../deploy/next/fixtures/lamp.jpg', import.meta.url))) } },
  })
  expect(uploaded.ok(), 'Fixture image returned HTTP ' + uploaded.status()).toBeTruthy()
  const waiting = await post<Listing>(seller, owner + '/submit', {}, (await uploaded.json() as Listing).revision)
  const review = '/review/listings/' + draft.id
  const assigned = await post<Listing>(staff, review + '/assign', {}, waiting.revision)
  const listed = await post<Listing>(staff, review + '/approve', { reason: 'Synthetic browser fixture for verified reviews.' }, assigned.revision)
  const trade = await post<Trade>(buyer, '/listings/' + draft.id + '/reserve', {}, listed.revision)
  const key = randomUUID()
  const statement = await post<{ id: string }>(seller, '/rooms/' + trade.roomId + '/messages',
    { text: excerpt, clientMessageId: key }, undefined, key)
  const handoff = await post<Trade>(seller, '/trades/' + trade.id + '/handoff', {}, trade.version)
  await post<Trade>(buyer, '/trades/' + trade.id + '/complete', {}, handoff.version)
  return { trade, statement }
}

test('blind review, scoped case and independent appeal from the trade page', async ({ browser }, testInfo) => {
  const contexts: BrowserContext[] = []
  const token = randomUUID().slice(0, 8)
  try {
    for (let i = 0; i < 4; i++) {
      const context = await browser.newContext({ baseURL: origin, viewport: i === 0 ? { width: 390, height: 844 } : { width: 1280, height: 850 } })
      contexts.push(context)
      const proof = await verifyRunProof(context.request)
      testInfo.annotations.push({ type: 'next-run-id', description: proof })
    }
    const [buyer, seller, staff, independent] = await Promise.all(contexts.map((c) => c.newPage()))
    for (const [page, role] of [[buyer, 'buyer'], [seller, 'seller']] as const) {
      const session = await post<Session>(page, '/session/register', {
        email: 'case-browser-' + role + '-' + token + '@demo.invalid', password: randomUUID() + '!A7',
        displayName: 'Synthetic ' + role + ' ' + token,
      })
      expect(session.viewer.demo).toBeTruthy()
    }
    await post(staff, '/session/demo', { role: 'moderator' })
    await post(independent, '/session/demo', { role: 'appeal-reviewer' })
    const excerpt = 'Synthetic seller statement acknowledging an omitted defect.'
    const { trade, statement } = await nativeTrade(seller, buyer, staff, token, excerpt)
    const route = '/trades/' + trade.id
    const note = 'Private review note ' + token
    await buyer.goto(route)
    await buyer.locator('summary', { hasText: 'Write a verified review' }).focus()
    await buyer.keyboard.press('Enter')
    await buyer.getByLabel('How did the exchange go?').selectOption('MIXED')
    await buyer.getByRole('combobox', { name: /^Item description/ }).selectOption('DISCREPANCY')
    await buyer.getByLabel('Optional review note').fill(note)
    await buyer.getByRole('button', { name: 'Submit sealed review' }).click()
    await expect(buyer.getByText(/Your review is sealed/)).toBeVisible()
    await buyer.screenshot({ path: testInfo.outputPath('sealed-mobile.png'), animations: 'disabled', fullPage: true })
    await seller.goto(route)
    await expect(seller.getByText('You can leave a verified review.', { exact: false })).toBeVisible()
    await expect(seller.getByText(note)).toHaveCount(0)
    await seller.locator('summary', { hasText: 'Write a verified review' }).click()
    await seller.getByLabel('How did the exchange go?').selectOption('SMOOTH')
    await seller.getByRole('button', { name: 'Submit sealed review' }).click()
    await expect(seller.getByRole('heading', { name: 'Review you received' })).toBeVisible()
    await expect(seller.getByText(note, { exact: true })).toBeVisible()
    await buyer.locator('summary', { hasText: 'Report a trade concern' }).click()
    await buyer.getByLabel('Report reason').selectOption('MISDESCRIPTION')
    await buyer.getByLabel('What happened?').fill('The full description omitted a documented defect.')
    await buyer.getByLabel('Evidence from this trade').selectOption(statement.id)
    await buyer.getByLabel('Share this excerpt with the assigned case reviewer').check()
    await buyer.getByRole('button', { name: 'Send report' }).click()
    await expect(buyer).toHaveURL(/\/trust\/cases\/[\da-f-]+$/)
    const caseId = buyer.url().split('/').pop()!
    const caseRow = (page: Page) => page.getByRole('listitem').filter({ hasText: 'Case ' + caseId.slice(0, 8) })
    await staff.goto('/review/trust-cases')
    await caseRow(staff).getByRole('button', { name: 'Take assignment' }).click()
    await expect(staff.getByRole('heading', { name: 'Case evidence' })).toBeVisible()
    await staff.getByLabel('Outcome').selectOption('CONFIRM')
    await staff.getByLabel('Evidence for this decision').selectOption({ label: 'Room excerpt · ' + excerpt })
    const decision = 'The documented seller statement confirms the discrepancy.'
    await staff.getByLabel('Reason shared with the members').fill(decision)
    await staff.getByRole('button', { name: 'Record decision and notify member' }).click()
    await expect(staff.getByText(decision, { exact: true })).toBeVisible()
    await seller.goto('/trust/cases/' + caseId)
    await expect(seller.getByText(decision, { exact: true })).toBeVisible()
    await expect(seller.getByText(excerpt, { exact: true })).toHaveCount(0)
    await seller.getByLabel('Why should the decision be reviewed?').fill('The submitted evidence needs an independent interpretation.')
    await seller.getByRole('button', { name: 'Submit appeal' }).click()
    await expect(seller.getByText('Under appeal', { exact: true })).toBeVisible()
    await staff.goto('/review/trust-cases')
    await expect(staff.getByRole('heading', { name: 'Trust casework' })).toBeVisible()
    await expect(caseRow(staff)).toHaveCount(0)
    await independent.goto('/review/trust-cases')
    await caseRow(independent).getByRole('button', { name: 'Take assignment' }).click()
    await independent.getByLabel('Outcome').selectOption('OVERTURN')
    await independent.getByLabel('Evidence for this decision').selectOption({ label: 'Appeal · The submitted evidence needs an independent interpretation.' })
    const resolution = 'The separate review overturned the finding after reconsidering the evidence.'
    await independent.getByLabel('Reason shared with the members').fill(resolution)
    await independent.getByRole('button', { name: 'Record decision and notify member' }).click()
    await expect(independent.getByText(resolution, { exact: true })).toBeVisible()
    await seller.reload()
    await expect(seller.getByText(resolution, { exact: true })).toBeVisible()
    await seller.screenshot({ path: testInfo.outputPath('appeal-decision.png'), animations: 'disabled', fullPage: true })
  } finally { await Promise.all(contexts.map((c) => c.close())) }
})
