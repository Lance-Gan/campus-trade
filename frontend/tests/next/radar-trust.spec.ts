import { expect, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { nextTestOrigin, verifyRunProof } from './run-proof'

test.beforeEach(async ({ request }) => { await verifyRunProof(request) })

test('Radar shares authorized area counts and keyboard selections with listings', async ({ page }, info) => {
  const external: string[] = []
  page.on('request', req => {
    if (/^https?:/.test(req.url()) && !req.url().startsWith(nextTestOrigin + '/')) external.push(req.url())
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Community Radar' }).click()
  const radar = page.getByRole('region', { name: 'Community Radar' })
  const listedAreas = radar.locator('li button')
  await expect(listedAreas.first()).toBeVisible()
  const data = await (await page.request.get('/api/v2/listings?scope=explore&limit=12')).json()
  const countMap = new Map<string,number>(data.radarZones.map((zone: {id:string; count:number}) => [zone.id,zone.count]))
  const first = listedAreas.first()
  const zone = (await first.getAttribute('id'))!.replace('radar-area-', '')
  expect(Number(await first.locator('strong').innerText())).toBe(countMap.get(zone))
  await expect(radar.locator('.radar-map')).toHaveAttribute('data-ready','true')
  await expect(radar.locator('.radar-pin').first()).toBeVisible()
  await radar.getByRole('button', { name: 'Zoom out' }).click()
  await radar.getByRole('button', { name: 'Pan east' }).click()
  await first.focus()
  await page.keyboard.press('Enter')
  await expect(first).toHaveAttribute('aria-pressed','true')
  const items = countMap.get(zone)!
  await expect(page.locator('.listings-section [role="status"]').first()).toHaveText(items + (items === 1 ? ' item' : ' items'))
  await radar.screenshot({ path:info.outputPath('community-radar.png') })
  await page.getByRole('button',{name:'Listings',exact:true}).click()
  await expect(page).toHaveURL(new RegExp('area=' + zone))
  const title = page.locator('.listing-card h3 a').first()
  const href = await title.getAttribute('href')
  let releaseScripts!: () => void
  let scriptRequested = false
  const pausedScripts = new Promise<void>(resolve => { releaseScripts = resolve })
  // Back must work as soon as history changes, even on a cold listing-detail route.
  await page.route('**/*.js', async route => { scriptRequested = true; await pausedScripts; await route.continue() })
  try {
    await title.click()
    await expect(page).toHaveURL(new RegExp(href!.split('?')[0]))
    await expect.poll(() => scriptRequested).toBe(true)
    await page.goBack()
    await expect(title).toBeFocused()
  } finally {
    releaseScripts()
  }
  await title.click()
  await page.getByRole('link', {name:'Back to listings'}).click()
  await expect(title).toBeFocused()
  expect(external).toEqual([])
})

test('Mobile keeps the area list usable without WebGL and compares up to three live listings', async ({ page }, info) => {
  await page.setViewportSize({width:390,height:844})
  await page.addInitScript(() => {
    const original=HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext=function(this:HTMLCanvasElement, ...args:Parameters<typeof original>) {
      if (String(args[0]).includes('webgl')) return null
      return Reflect.apply(original,this,args)
    } as typeof original
  })
  await page.goto('/?view=radar')
  await expect(page.getByText('The map is unavailable.', { exact:false })).toBeVisible()
  const areas=page.locator('.radar-areas li button')
  await areas.first().click()
  await expect(areas.first()).toHaveAttribute('aria-pressed','true')
  await page.getByRole('button',{name:'Show all areas'}).click()
  const cards=page.getByRole('button',{name:/^Compare /})
  for (let i=0;i<3;i++) await cards.nth(i).click()
  const comparison=page.getByRole('region',{name:'Listing comparison'})
  await expect(comparison.locator('article')).toHaveCount(3)
  await expect(cards.nth(3)).toBeDisabled()
  await expect(comparison.getByText('Declared defects',{exact:true})).toHaveCount(3)
  await comparison.getByRole('button',{name:/^Remove /}).first().click()
  await expect(comparison.locator('article')).toHaveCount(2)
  const width=await page.evaluate(()=>document.documentElement.scrollWidth)
  expect(width).toBeLessThanOrEqual(390)
  await page.screenshot({path:info.outputPath('accessible-discovery.png')})
  await page.getByRole('button',{name:'Move-out Market'}).click()
  await expect(page.getByRole('heading',{name:'Move-out Market'})).toBeVisible()
})

test('Historical projection renders the actual posterior and switches roles on the same account',async ({page},info)=>{
  const script=fileURLToPath(new URL('../../../scripts/next/trust-ledger-smoke.py',import.meta.url))
  const fixture=JSON.parse(execFileSync('python3',['-B',script,'--browser-fixture'],{encoding:'utf8'}))
  await page.goto('/profiles/'+fixture.subject)
  const profile=page.getByRole('region',{name:'Trading reputation'})
  await expect(profile.locator('.trust-score strong')).toHaveText('78 / 100')
  await expect(profile.getByText('5 of 5 favourable')).toBeVisible()
  await profile.getByText('How this score works').click()
  await expect(profile.getByText(/adds 2 favourable and 2 unfavourable/)).toBeVisible()
  await page.screenshot({path:info.outputPath('seller-reputation.png')})
  await profile.getByRole('button',{name:'As a buyer'}).click()
  await expect(profile.getByText('Not enough trading history')).toBeVisible()
  await expect(profile.getByText('No eligible observations in this period.')).toBeVisible()
})

test('Comparison drops an item when an existing viewer blocks its seller', async ({ page }, info) => {
  const script = fileURLToPath(new URL('../../../scripts/next/discovery-boundaries-smoke.py', import.meta.url))
  type Item = { id: string; title: string; defects: string; photos: { url: string; thumbnailUrl: string }[] }
  const fixture = JSON.parse(execFileSync('python3', ['-B', script, '--browser-fixture'], { encoding: 'utf8' })) as {
    query: string; first: Item; second: Item; firstSeller: string; secondSeller: string
  }
  const guest = await page.request.get('/api/v2/session')
  expect(guest.ok()).toBeTruthy()
  const session = await guest.json()
  expect(session.demoEnabled).toBeTruthy()
  const registration = await page.request.post('/api/v2/session/register', {
    headers: { Origin: nextTestOrigin, 'X-CSRF-Token': session.csrfToken },
    data: { email: `${fixture.query}@demo.invalid`, password: crypto.randomUUID(), displayName: 'Synthetic Compare Buyer' },
  })
  expect(registration.ok()).toBeTruthy()
  const viewer = await registration.json()
  expect(viewer.viewer.demo).toBeTruthy()

  await page.goto('/?q=' + encodeURIComponent(fixture.query))
  const comparison = page.getByRole('region', { name: 'Listing comparison' })
  for (const listing of [fixture.first, fixture.second]) {
    await page.getByRole('button', { name: 'Compare ' + listing.title, exact: true }).click()
    await expect(comparison.getByText(listing.defects, { exact: true })).toBeVisible()
  }
  await expect(comparison.locator('article')).toHaveCount(2)
  const stale = page.url()

  async function block(seller: string) {
    const reply = await page.request.put('/api/v2/blocks/' + seller, {
      headers: { Origin: nextTestOrigin, 'X-CSRF-Token': viewer.csrfToken },
    })
    expect(reply.status()).toBe(204)
  }

  async function expectOnlyAllowedItem() {
    await expect.poll(() => new URL(page.url()).searchParams.get('compare')).toBe(fixture.second.id)
    await expect(comparison.getByRole('link', { name: fixture.second.title, exact: true })).toBeVisible()
    await expect(comparison.locator('article')).toHaveCount(1)
    await expect(page.getByText(fixture.first.title, { exact: true })).toHaveCount(0)
    await expect(page.getByText(fixture.first.defects, { exact: true })).toHaveCount(0)
    await expect(comparison.locator('img[src="' + fixture.first.photos[0].thumbnailUrl + '"]')).toHaveCount(0)
    await expect(comparison.locator('a[href="/listings/' + fixture.first.id + '"]')).toHaveCount(0)
  }

  await block(fixture.firstSeller)
  expect((await page.request.get('/api/v2/listings/' + fixture.first.id)).status()).toBe(404)
  await expectOnlyAllowedItem()
  await page.goto(stale)
  await expectOnlyAllowedItem()
  await comparison.screenshot({ path: info.outputPath('comparison-after-access-loss.png') })

  await block(fixture.secondSeller)
  await expect.poll(() => new URL(page.url()).searchParams.get('compare')).toBeNull()
  await expect(comparison).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'No listings match these filters' })).toBeVisible()
})
