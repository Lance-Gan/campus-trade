import { test, expect } from '@playwright/test'
import type { Browser, BrowserContext, Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { pickupInput } from '../../next/catalogue'
import type { Listing } from '../../next/catalogue'
import type { MeetingReminderPreference, TradeView } from '../../next/trade-wire.generated'
import { nextTestOrigin as origin, verifyRunProof } from './run-proof'

async function participant(browser: Browser, contexts: BrowserContext[], role: 'buyer' | 'seller' | 'moderator') {
  const context = await browser.newContext({ baseURL: origin, viewport: role === 'buyer' ? { width: 390, height: 844 } : undefined })
  contexts.push(context)
  await verifyRunProof(context.request)
  const page = await context.newPage()
  await page.goto('/sign-in')
  await page.getByRole('button', { name: 'Sign in as demo ' + role }).click()
  await expect(page).toHaveURL(origin + '/')
  return page
}

async function read<T>(page: Page, path: string): Promise<T> {
  const response = await page.request.get('/api/v2' + path)
  expect(response.ok(), 'GET ' + path + ' returned ' + response.status()).toBeTruthy()
  return response.json()
}

async function command<T>(page: Page, path: string, input: object, revision?: number): Promise<T> {
  const { csrfToken } = await read<{ csrfToken: string }>(page, '/session')
  const response = await page.request.post('/api/v2' + path, {
    headers: { Origin: origin, 'X-CSRF-Token': csrfToken, 'Idempotency-Key': randomUUID(),
      ...(revision === undefined ? {} : { 'If-Match': '"' + revision + '"' }) },
    ...input,
  })
  expect(response.ok(), 'POST ' + path + ' returned ' + response.status()).toBeTruthy()
  return response.json()
}

async function upload(page: Page, listing: Listing, name: string) {
  const path = fileURLToPath(new URL('../../../deploy/next/fixtures/' + name + '.jpg', import.meta.url))
  return command<Listing>(page, '/studio/listings/' + listing.id + '/photos', {
    multipart: { file: { name: name + '.jpg', mimeType: 'image/jpeg', buffer: await readFile(path) } },
  }, listing.revision)
}

async function addBundleItem(seller: Page, item: string, photoId: string, defects: string) {
  await seller.getByLabel('New inventory item name').fill(item)
  await seller.getByRole('button', { name: 'Save item and add' }).click()
  await seller.getByLabel('Photo for ' + item).selectOption(photoId)
  await seller.getByLabel('Defects for ' + item).fill(defects)
}

test('Studio publishes a photographed bundle and each Deal Room participant chooses a reminder', async ({ browser }, testInfo) => {
  const contexts: BrowserContext[] = []
  try {
    const seller = await participant(browser, contexts, 'seller')
    const buyer = await participant(browser, contexts, 'buyer')
    const moderator = await participant(browser, contexts, 'moderator')
    const token = randomUUID().slice(0, 8)
    const title = 'Move-out reading bundle ' + token
    const lamp = 'Reading lamp ' + token
    const chair = 'Reading chair ' + token
    const chairDefects = 'Small mark on the fabric.'
    const { zones } = await read<{ zones: { id: string; communityId: string | null }[] }>(seller, '/catalog/options')
    const zone = zones.find((entry) => !entry.communityId)!
    expect(zone).toBeDefined()
    const draft = await command<Listing>(seller, '/studio/listings', { data: {
      title, description: 'Synthetic photographed reading set.', defects: 'The lamp and chair each have cosmetic wear.',
      condition: 'good', categoryId: 'home', priceMinor: 6900, pickupZoneId: zone.id,
      pickupPreference: 'flexible', availableUntil: new Date(Date.now() + 4 * 3_600_000).toISOString(),
    } })
    const pictured = await upload(seller, await upload(seller, draft, 'lamp'), 'chair')
    const studio = '/studio/listings/' + draft.id
    await seller.goto('/studio/' + draft.id)
    await seller.getByRole('button', { name: 'Item details', exact: true }).click()
    await seller.getByLabel('Listing type').selectOption('bundle')
    await addBundleItem(seller, lamp, pictured.photos[0].id, 'Small scratch on the base.')
    await addBundleItem(seller, chair, pictured.photos[1].id, chairDefects)
    await expect.poll(async () => (await read<Listing>(seller, studio)).bundleItems?.find((item) => item.name === chair)?.defects)
      .toBe(chairDefects)
    await seller.reload()
    await seller.getByRole('button', { name: 'Review', exact: true }).click()
    await expect(seller.getByRole('region', { name: 'Items in this bundle' }).getByText(chairDefects)).toBeVisible()
    await seller.getByRole('button', { name: 'Submit for review' }).click()
    await expect(seller.getByRole('heading', { name: 'Pending listing' })).toBeVisible()
    const waiting = await read<Listing>(seller, studio)
    const queue = '/review/listings/' + draft.id
    const assigned = await command<Listing>(moderator, queue + '/assign', { data: {} }, waiting.revision)
    await command<Listing>(moderator, queue + '/approve', { data: {} }, assigned.revision)

    await buyer.goto('/listings/' + draft.id)
    const enlarge = buyer.getByRole('button', { name: 'Enlarge photo' })
    await enlarge.click()
    const photoViewer = buyer.getByRole('dialog', { name: 'Listing photos' })
    const photo = photoViewer.getByRole('img')
    const firstSource = await photo.getAttribute('src')
    await buyer.keyboard.press('ArrowRight')
    await expect(photoViewer.getByRole('status')).toHaveText('2 of 2')
    await expect(photo).not.toHaveAttribute('src', firstSource!)
    await expect(photoViewer.getByRole('button', { name: 'Next photo' })).toBeDisabled()
    await buyer.keyboard.press('Escape')
    await expect(enlarge).toBeFocused()
    await expect(buyer.getByRole('button', { name: 'Show photo 2' })).toHaveAttribute('aria-pressed', 'true')
    const manifest = buyer.getByRole('region', { name: 'Items in this bundle' })
    await expect(manifest.getByRole('img', { name: lamp })).toBeVisible()
    await expect(manifest.getByRole('img', { name: chair })).toBeVisible()
    await expect(manifest.getByText(chairDefects)).toBeVisible()
    await expect(buyer.getByText('$69.00', { exact: false }).first()).toBeVisible()
    await buyer.screenshot({ path: testInfo.outputPath('bundle-mobile.png'), animations: 'disabled', fullPage: true })
    await buyer.getByRole('button', { name: 'Reserve at listed price' }).click()
    const reserve = buyer.getByRole('dialog', { name: 'Reserve at listed price' })
    await reserve.getByRole('button', { name: 'Confirm reservation' }).click()
    await expect(buyer).toHaveURL(/\/rooms\/[0-9a-f-]+$/)
    const room = new URL(buyer.url()).pathname
    const originalViewport = buyer.viewportSize()!
    await buyer.setViewportSize({ width: 320, height: 740 })
    const jump = buyer.getByRole('navigation', { name: 'Jump within Deal Room' })
    await jump.getByRole('button', { name: 'Conversation' }).click()
    await expect(buyer.getByRole('heading', { name: 'Messages', exact: true })).toBeFocused()
    await jump.getByRole('button', { name: 'Transaction details' }).click()
    await expect(buyer.getByRole('heading', { name: 'Transaction details', exact: true })).toBeFocused()
    expect(await buyer.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
    await buyer.setViewportSize(originalViewport)
    const tradePanel = buyer.getByRole('region', { name: 'Trade details' })
    await expect(tradePanel.getByRole('region', { name: 'Items in this bundle' }).getByText(chairDefects)).toBeVisible()

    await seller.goto(room)
    const sellerShortcut = seller.getByRole('region', { name: 'Deal overview' }).getByRole('button', { name: 'Arrange a pickup time' })
    await sellerShortcut.click()
    await expect(seller.getByRole('dialog', { name: 'Propose pickup' })).toBeVisible()
    await seller.keyboard.press('Escape')
    await expect(sellerShortcut).toBeFocused()
    await seller.getByRole('button', { name: 'Propose pickup', exact: true }).click()
    const proposal = seller.getByRole('dialog', { name: 'Propose pickup' })
    await proposal.getByLabel('Public pickup area').selectOption(zone.id)
    const time = proposal.getByLabel('Pickup date and time (Melbourne)')
    await time.fill('2027-04-04T02:30')
    const repeated = proposal.getByLabel('Pickup time zone')
    await expect(repeated.getByRole('option')).toHaveCount(3)
    await repeated.selectOption('2027-04-03T16:30:00.000Z')
    await expect(repeated).toHaveValue('2027-04-03T16:30:00.000Z')
    const startsAt = new Date(Math.floor((Date.now() + 2 * 3_600_000) / 60_000) * 60_000)
    await time.fill(pickupInput(startsAt.toISOString()))
    await expect(repeated).toHaveCount(0)
    await proposal.getByRole('button', { name: 'Propose pickup', exact: true }).click()
    await expect(proposal).toHaveCount(0)
    const buyerShortcut = buyer.getByRole('region', { name: 'Deal overview' }).getByRole('button', { name: 'Review pickup confirmation' })
    await buyerShortcut.click()
    await expect(buyer.getByRole('dialog', { name: 'Confirm pickup' })).toBeVisible()
    await buyer.keyboard.press('Escape')
    await expect(buyerShortcut).toBeFocused()
    await buyer.getByRole('button', { name: 'Confirm pickup', exact: true }).click()
    const confirmation = buyer.getByRole('dialog', { name: 'Confirm pickup' })
    await expect(confirmation.getByText(/Reservation deadline after confirmation/)).toBeVisible()
    const confirmed = buyer.waitForResponse((response) => response.url().endsWith('/confirm-meeting') && response.ok())
    await confirmation.getByRole('button', { name: 'Confirm pickup', exact: true }).click()
    const trade = await (await confirmed).json() as TradeView
    expect(Date.parse(trade.confirmedMeeting!.startsAt)).toBe(startsAt.valueOf())

    const buyerToggle = buyer.getByRole('checkbox', { name: 'Remind me 1 hour before pickup' })
    const sellerToggle = seller.getByRole('checkbox', { name: 'Remind me 1 hour before pickup' })
    await expect(buyerToggle).toBeVisible()
    await expect(sellerToggle).toBeVisible()
    await buyerToggle.click()
    await expect(buyerToggle).toBeChecked()
    await expect(sellerToggle).not.toBeChecked()
    await sellerToggle.click()
    await expect(sellerToggle).toBeChecked()
    await buyer.reload()
    await expect(buyerToggle).toBeChecked()
    await buyerToggle.click()
    const preference = '/trades/' + trade.id + '/meeting-reminder'
    await expect.poll(async () => (await read<MeetingReminderPreference>(buyer, preference)).enabled).toBe(false)
    expect((await read<MeetingReminderPreference>(seller, preference)).enabled).toBe(true)
    await seller.screenshot({ path: testInfo.outputPath('bundle-reminder.png'), animations: 'disabled', fullPage: true })
    await buyer.getByRole('button', { name: 'Cancel reservation', exact: true }).click()
    await buyer.getByRole('dialog', { name: 'Cancel reservation' }).getByRole('button', { name: 'Confirm cancellation' }).click()
    await expect(tradePanel.getByRole('checkbox', { name: 'Remind me 1 hour before pickup' })).toHaveCount(0)
  } finally { await Promise.allSettled(contexts.map((context) => context.close())) }
})


test('Both participants negotiate and confirm the repeated Melbourne hour as distinct UTC instants',async ({browser})=>{
  const contexts: BrowserContext[] = []
  try {
    const script=fileURLToPath(new URL('../../../scripts/next/meetup-fold-fixture.py',import.meta.url))
    const fixture=JSON.parse(execFileSync('python3',['-B',script],{encoding:'utf8'}))
    const seller=await participant(browser,contexts,'seller')
    const buyer=await participant(browser,contexts,'buyer')
    for (const [page, action, occurrence] of [[seller,'Propose pickup',fixture.first],[buyer,'Suggest another pickup',fixture.second]] as const) {
      await page.goto('/rooms/'+fixture.room)
      await page.getByRole('button',{name:action,exact:true}).click()
      const dialog=page.getByRole('dialog')
      await dialog.getByLabel('Public pickup area').selectOption('00000000-0000-4000-8000-000000000201')
      await dialog.getByLabel('Pickup date and time (Melbourne)').fill(fixture.local)
      const selector=dialog.getByLabel('Pickup time zone')
      await expect(selector.getByRole('option')).toHaveCount(3)
      await selector.selectOption(occurrence)
      const saved=page.waitForResponse(r=>r.url().endsWith('/propose-meeting') && r.ok())
      await dialog.getByRole('button',{name:'Propose pickup',exact:true}).click()
      const trade = await (await saved).json() as TradeView
      expect(Date.parse(trade.meeting!.startsAt)).toBe(Date.parse(occurrence))
    }
    await seller.goto('/rooms/'+fixture.room)
    await seller.getByRole('button',{name:'Confirm pickup',exact:true}).click()
    const saved=seller.waitForResponse(r=>r.url().endsWith('/confirm-meeting') && r.ok())
    await seller.getByRole('dialog').getByRole('button',{name:'Confirm pickup',exact:true}).click()
    expect(Date.parse((await (await saved).json() as TradeView).confirmedMeeting!.startsAt)).toBe(Date.parse(fixture.second))
    await buyer.reload()
    await expect(buyer.getByRole('region',{name:'Trade details'}).locator('time').filter({hasText:/02:30|2:30/}).first()).toBeVisible()
  } finally { await Promise.all(contexts.map(context=>context.close())) }
})
