import { expect, test } from '@playwright/test'
import type { BrowserContext, Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { nextTestOrigin as origin, verifyRunProof } from './run-proof'
import type { WantRequest, WantRequestInput } from '../../next/want-board-wire.generated'

const campus = '00000000-0000-4000-8000-000000000101'

async function signIn(page: Page, role: 'moderator' | 'buyer') {
  const session = await (await page.request.get('/api/v2/session')).json()
  const result = await page.request.post('/api/v2/session/demo', {
    headers: { Origin: origin, 'X-CSRF-Token': session.csrfToken }, data: { role },
  })
  expect(result.ok()).toBe(true)
}

async function editNotice(staff: Page, title: string) {
  await staff.getByRole('button', { name: 'Edit notice ' + title, exact: true }).click()
  return staff.getByRole('dialog', { name: 'Edit notice' })
}

async function publish(staff: Page, title: string, text: string, fromDraft: boolean) {
  const create = staff.getByRole('button', { name: 'New notice', exact: true })
  await create.focus()
  await staff.keyboard.press('Enter')
  let editor = staff.getByRole('dialog', { name: 'New notice' })
  await editor.getByLabel('Notice title').fill(title)
  await editor.getByLabel('Notice text').fill(text)
  if (fromDraft) {
    await editor.getByRole('button', { name: 'Save draft' }).click()
    await expect(staff.getByText('Notice saved as a draft.', { exact: true })).toBeVisible()
    editor = await editNotice(staff, title)
  }
  await editor.getByLabel('Publication status').selectOption('PUBLISHED')
  await editor.getByRole('button', { name: 'Publish notice', exact: true }).click()
  await expect(staff.getByText('Notice published.', { exact: true })).toBeVisible()
}

async function withdraw(staff: Page, title: string) {
  const form = await editNotice(staff, title)
  await form.getByLabel('Publication status').selectOption('WITHDRAWN')
  await form.getByRole('button', { name: 'Withdraw notice' }).click()
  await expect(staff.getByText('Notice withdrawn.', { exact: true })).toBeVisible()
}

async function createRecord<T>(member: Page, path: string, data: object): Promise<T> {
  const session = await (await member.request.get('/api/v2/session')).json()
  expect(session.viewer?.demo).toBe(true)
  const response = await member.request.post('/api/v2' + path, {
    headers: { Origin: origin, 'X-CSRF-Token': session.csrfToken, 'Idempotency-Key': randomUUID() }, data,
  })
  expect(response.ok(), 'POST ' + path + ' returned HTTP ' + response.status()).toBe(true)
  return response.json()
}

async function createCategoryRecords(member: Page, categoryId: string, nonce: string) {
  const criteria: WantRequestInput = {
    title: 'Studio materials wanted ' + nonce, keywords: 'paper', categoryIds: [categoryId],
    minPriceMinor: 100, maxPriceMinor: 5000, conditions: ['good'], publicScope: true, campusIds: [],
    pickupZoneIds: ['00000000-0000-4000-8000-000000000201'], radiusZoneId: null, radiusKm: null,
    deadline: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString(), alertsEnabled: false,
  }
  const want = await createRecord<WantRequest>(member, '/want-board/requests', criteria)
  const draft = await createRecord<{ id: string; categoryId: string }>(member, '/studio/listings', {
    title: 'Studio materials draft ' + nonce, categoryId,
  })
  expect(want.state).toBe('open')
  expect(want.criteria.categoryIds).toEqual([categoryId])
  expect(draft.categoryId).toBe(categoryId)
  return { want, draft }
}

async function editRetiredSelections(member: Page, want: WantRequest, draftId: string, categoryId: string) {
  const retiredLabel = categoryId + ' (retired)'
  const wantPath = '/api/v2/want-board/requests/' + want.id
  await member.goto('/want-board?request=' + want.id)
  await expect(member.getByRole('heading', { name: want.criteria.title, exact: true })).toBeVisible()
  await member.getByRole('button', { name: 'Edit request' }).click()
  const editor = member.getByRole('dialog', { name: 'Edit request' })
  const retained = editor.getByRole('checkbox', { name: retiredLabel, exact: true })
  await expect(retained).toBeChecked()
  const title = want.criteria.title + ' for class'
  await editor.getByLabel('Request title').fill(title)
  await editor.getByRole('button', { name: 'Save changes' }).click()
  await expect(member.getByRole('heading', { name: title, exact: true })).toBeVisible()
  const updated = await member.request.get(wantPath)
  expect(updated.ok()).toBe(true)
  expect((await updated.json() as WantRequest).criteria).toEqual({ ...want.criteria, title })

  await member.getByRole('button', { name: 'Edit request' }).click()
  await retained.uncheck()
  await editor.getByRole('button', { name: 'Save changes' }).click()
  await expect(editor).toHaveCount(0)
  const removed = await member.request.get(wantPath)
  expect(removed.ok()).toBe(true)
  expect((await removed.json() as WantRequest).criteria.categoryIds).toEqual([])
  await member.getByRole('button', { name: 'Close request' }).click()
  await member.getByRole('dialog', { name: 'Close request' }).getByRole('button', { name: 'Close request', exact: true }).click()
  await expect(member.getByRole('dialog', { name: 'Close request' })).toHaveCount(0)

  await member.goto('/studio/' + draftId)
  await member.getByRole('button', { name: 'Item details' }).click()
  const category = member.getByRole('combobox', { name: 'Category', exact: true })
  await expect(category).toHaveValue(categoryId)
  await expect(category.locator('option:checked')).toHaveText(retiredLabel)
  await expect(category.locator('option:checked')).toHaveJSProperty('disabled', true)
  await category.selectOption({ label: 'Home & living' })
  await expect.poll(async () => {
    const saved = await member.request.get('/api/v2/studio/listings/' + draftId)
    expect(saved.ok()).toBe(true)
    return (await saved.json()).categoryId
  }).toBe('home')
}

test('operators publish to the selected discovery audience and retire a usable category', async ({ browser }, testInfo) => {
  const contexts: BrowserContext[] = []
  const nonce = randomUUID().slice(0, 8)
  const code = 'studio-' + [...nonce].map(c => String.fromCharCode(97 + parseInt(c, 16))).join('')
  const publicTitle = 'Public pickup hours ' + nonce
  const campusTitle = 'Campus collection point ' + nonce
  const campusText = 'Members can collect their items at the library desk. ' + nonce
  const category = 'Studio materials ' + nonce
  try {
    for (let i = 0; i < 3; i++) {
      const ctx = await browser.newContext({ baseURL: origin, viewport: i === 0 ? { width: 1280, height: 800 } : { width: 390, height: 844 } })
      contexts.push(ctx)
      const proof = await verifyRunProof(ctx.request)
      testInfo.annotations.push({ type: 'next-run-id', description: proof })
    }
    const [staff, guest, member] = await Promise.all(contexts.map(ctx => ctx.newPage()))
    await signIn(staff, 'moderator')
    await signIn(member, 'buyer')
    await staff.goto('/operations?scope=public&tab=controls')
    await publish(staff, publicTitle, 'Public handoff tables open at noon. ' + nonce, true)
    await guest.goto('/nearby')
    const publicFeed = guest.getByRole('complementary', { name: 'Community notices' })
    await publicFeed.locator('summary').focus()
    await guest.keyboard.press('Enter')
    await expect(publicFeed.getByText('Public handoff tables open at noon. ' + nonce, { exact: true })).toBeVisible()
    await guest.screenshot({ path: testInfo.outputPath('ops-notice-mobile.png'), animations: 'disabled' })
    await withdraw(staff, publicTitle)
    await guest.reload()
    await expect(guest.getByText(publicTitle, { exact: true })).toHaveCount(0)

    await staff.getByRole('button', { name: 'New category' }).click()
    const newCategory = staff.getByRole('dialog', { name: 'New category' })
    await newCategory.getByLabel('Category name').fill(category)
    await newCategory.getByLabel('Permanent category code').fill(code)
    await newCategory.getByRole('button', { name: 'Create category' }).click()
    await expect(staff.getByText('Category created.', { exact: true })).toBeVisible()
    await guest.goto('/')
    await expect(guest.getByRole('navigation', { name: 'Listing categories' }).getByRole('button', { name: category })).toBeVisible()
    const { want, draft } = await createCategoryRecords(member, code, nonce)
    await staff.getByRole('button', { name: 'Edit category ' + category }).click()
    const edit = staff.getByRole('dialog', { name: 'Edit category' })
    await edit.getByRole('combobox', { name: /^Status/ }).selectOption('retired')
    await edit.getByRole('button', { name: 'Retire category' }).click()
    await expect(staff.getByText('Category retired.', { exact: true })).toBeVisible()
    await guest.reload()
    await expect(guest.getByRole('navigation', { name: 'Listing categories' }).getByRole('button', { name: 'Textbooks' })).toBeVisible()
    await expect(guest.getByRole('button', { name: category })).toHaveCount(0)
    await editRetiredSelections(member, want, draft.id, code)

    await staff.getByLabel('Workspace scope').selectOption(campus)
    await staff.getByRole('button', { name: 'Content and access' }).click()
    await expect(staff.getByRole('heading', { name: 'Listing categories' })).toHaveCount(0)
    await publish(staff, campusTitle, campusText, false)
    await staff.screenshot({ path: testInfo.outputPath('ops-controls-campus.png'), animations: 'disabled' })
    await member.goto('/campus?community=' + campus)
    const memberFeed = member.getByRole('complementary', { name: 'Community notices' })
    await memberFeed.locator('summary').click()
    await expect(memberFeed.getByText(campusText, { exact: true })).toBeVisible()
    await guest.goto('/campus?community=' + campus)
    await expect(guest.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(guest.getByRole('complementary', { name: 'Community notices' })).toHaveCount(0)
    await expect(guest.getByText(campusText)).toHaveCount(0)
    await withdraw(staff, campusTitle)
    const after = await member.request.get('/api/v2/community/notices?scope=campus&communityId=' + campus)
    expect(after.ok()).toBe(true)
    expect(await after.text()).not.toContain(campusText)
  } finally {
    await Promise.all(contexts.map(context => context.close()))
  }
})
