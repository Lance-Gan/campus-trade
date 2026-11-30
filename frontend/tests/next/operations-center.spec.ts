import { expect, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { nextTestOrigin, verifyRunProof } from './run-proof'

test.beforeEach(async ({ context }, info) => {
  info.annotations.push({type:'next-run-id', description:await verifyRunProof(context.request)})
})

test('An operator follows assigned work, reconciles a daily download and verifies its receipt', async ({ page }, info) => {
  const script = fileURLToPath(new URL('../../../scripts/next/operations-center-smoke.py',import.meta.url))
  const fixture = JSON.parse(execFileSync('python3',['-B',script,'--browser-fixture'],{encoding:'utf8'})) as {id:string; title:string; backlogItem:string}
  try {
    await page.setViewportSize({width:1280,height:800})
    await page.goto('/operations')
    await expect(page.getByText('This workspace requires a staff grant.')).toBeVisible()
    const session = await (await page.request.get('/api/v2/session')).json()
    const login = await page.request.post('/api/v2/session/demo',{headers:{Origin:nextTestOrigin,'X-CSRF-Token':session.csrfToken},data:{role:'moderator'}})
    expect(login.status(),'Synthetic operator sign-in').toBe(200)
    await page.goto('/')
    await page.getByRole('link',{name:'Operations Centre',exact:true}).click()
    const subjectSearch = page.getByLabel('Find a work item')
    await subjectSearch.fill(fixture.backlogItem)
    await page.getByRole('button', { name: 'Search queue' }).click()
    await expect(page.locator('.ops-count')).toHaveText('0 matching records')
    await subjectSearch.fill(fixture.title)
    await page.getByRole('button', { name: 'Search queue' }).click()
    await expect(page.getByRole('link', { name: 'Open ' + fixture.title, exact: true })).toBeVisible()
    await page.getByLabel('Order by').selectOption('newest')
    await expect(page).toHaveURL(/order=newest/)
    await page.getByRole('button', { name: 'Clear search' }).click()
    await page.getByLabel('Order by').selectOption('priority')
    await page.getByLabel('Work type').focus()
    await page.getByLabel('Work type').selectOption('listing')
    await expect(page.getByLabel('Work type')).toBeFocused()
    await page.getByLabel('Queue filter').selectOption('mine')
    const link = page.getByRole('link',{name:'Open '+fixture.title,exact:true})
    await expect(page.locator('.ops-count')).toContainText('matching')
    const total = Number((await page.locator('.ops-count').innerText()).split(' ')[0])
    for(let index=1; !(await link.count()) && index*25<total; index++) {
      await page.getByRole('button',{name:'Next',exact:true}).click()
      await expect(page.getByText('Page '+(index+1),{exact:true})).toBeVisible()
    }
    const returning = page.url()
    await link.focus()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(new RegExp('/review/'+fixture.id+'$'))
    await page.getByRole('link',{name:'Back to Operations Centre'}).click()
    await expect(page).toHaveURL(returning)
    await expect(link).toBeFocused()
    await link.click()
    await page.goBack()
    await expect(link).toBeFocused()
    await page.getByRole('heading',{name:'Operations Centre',level:1}).scrollIntoViewIfNeeded()
    await page.screenshot({path:info.outputPath('operations-queue.png')})
    await page.getByRole('button',{name:'Activity',exact:true}).click()
    const daily = page.getByRole('table',{name:'Daily activity'})
    await expect(daily.locator('tbody tr')).toHaveCount(7)
    const scrub = page.getByRole('slider', { name: 'Explore daily trades completed' })
    await scrub.focus()
    await page.keyboard.press('Home')
    await page.keyboard.press('ArrowRight')
    const cells = daily.locator('tbody tr').nth(1)
    const printed = await cells.locator('td').last().innerText()
    await expect(scrub).toHaveAttribute('aria-valuetext', new RegExp(' · ' + printed.replaceAll(',', '') + ' trades completed$'))
    const selectedDate = await cells.getByRole('button').innerText()
    const drill = page.waitForResponse(r => r.url().includes('/ops/center/report?') && new URL(r.url()).searchParams.get('day') === selectedDate)
    await page.getByRole('button', { name: 'View hourly detail' }).click()
    const hourly = await (await drill).json()
    expect(hourly.hours).toHaveLength(24)
    expect(hourly.hours.reduce((total: number, row: {completed:number}) => total + row.completed, 0)).toBe(Number(printed.replaceAll(',', '')))
    await expect(page.getByRole('button', { name: 'View hourly detail' })).toBeFocused()
    const apply = page.getByRole('button',{name:'Apply dates'})
    await apply.focus()
    await page.keyboard.press('Enter')
    await expect(apply).toBeFocused()
    const last = daily.getByRole('button').last()
    const hourlyReply = page.waitForResponse(response=>response.url().includes('/ops/center/report?') && new URL(response.url()).searchParams.has('day'))
    await last.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('table',{name:'Hourly activity'}).locator('tbody tr')).toHaveCount(24)
    await expect(last).toBeFocused()
    const snapshot = await (await hourlyReply).json()
    execFileSync('python3',['-B',script,'--late-publication',fixture.id,snapshot.period.cutoff])
    const conflict = page.waitForResponse(r=>r.url().endsWith('/ops/center/export') && r.status()===409)
    await page.getByRole('button',{name:'Download CSV'}).click()
    await conflict
    await expect(page.getByText('Activity changed. Review the refreshed totals before downloading.')).toBeVisible()
    await expect(daily.locator('tbody tr')).toHaveCount(7)
    const released = page.waitForEvent('download')
    await page.getByRole('button',{name:'Download CSV'}).click()
    const download = await released
    const bytes = await readFile((await download.path())!)
    const hash = createHash('sha256').update(bytes).digest('hex')
    const lines = bytes.toString('utf8').trimEnd().split('\r\n')
    expect(lines).toHaveLength(8)
    const receipt = lines[1].split(',')[0]
    for(let i=0;i<7;i++) {
      const fields = lines[i+1].split(',')
      const cells = await daily.locator('tbody tr').nth(i).locator('th,td').allTextContents()
      expect(fields.slice(0,3)).toEqual([receipt,'public','synthetic'])
      expect(fields.slice(4)).toEqual(cells.map(value=>value.replaceAll(',','')))
    }
    await expect(page.getByText('CSV downloaded. Audit receipt '+receipt+'.')).toBeVisible()
    await page.getByRole('button',{name:'Audit history'}).click()
    const entry = page.locator('.ops-audit li').filter({has:page.getByText('Receipt '+receipt,{exact:true})})
    await entry.locator('summary').click()
    await expect(entry.getByText('SHA-256 '+hash)).toBeVisible()
    await page.getByRole('button',{name:'Activity',exact:true}).click()
    await page.emulateMedia({reducedMotion:'reduce'})
    for(const width of [390,320]) {
      await page.setViewportSize({width,height:844})
      await expect(daily).toBeVisible()
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      if(width===390) await page.screenshot({path:info.outputPath('operations-activity-mobile.png')})
    }
    await page.getByRole('button',{name:'Work queue',exact:true}).click()
    await page.getByLabel('Work type').selectOption('listing')
    await page.getByLabel('Queue filter').selectOption('unassigned')
    const claim = page.locator('#card-ops-'+fixture.backlogItem).getByRole('button',{name:'Take assignment'})
    await expect(page.locator('.ops-count')).toBeVisible()
    const size=Number((await page.locator('.ops-count').innerText()).split(' ')[0])
    expect(size).toBeGreaterThan(50)
    for(let i=1; !(await claim.count()) && i*25<size; i++) {
      await page.getByRole('button',{name:'Next',exact:true}).click()
      await expect(page.getByText('Page '+(i+1),{exact:true})).toBeVisible()
    }
    const assignment = '**/api/v2/review/listings/'+fixture.backlogItem+'/assign'
    let release!:()=>void
    const held = new Promise<void>(resolve=>{release=resolve})
    await page.route(assignment,async route=>{
      const result=await route.fetch()
      await held
      await route.fulfill({response:result})
    })
    try {
      await claim.click()
      await expect(claim).toHaveCount(0)
    } finally {
      release()
    }
    await expect(page).toHaveURL(new RegExp('/review/'+fixture.backlogItem+'$'))
    await expect(page.getByRole('heading',{name:/Operations review lamp/})).toBeVisible()
    await page.getByRole('link',{name:'Back to Operations Centre'}).click()
    await expect(page.getByRole('heading',{name:'Work queue'})).toBeFocused()
    await page.getByLabel('Workspace scope').selectOption({label:'Southbank Campus'})
    await expect(page.getByRole('heading',{name:'Work queue'})).toBeVisible()
    await expect(page.getByText(fixture.title,{exact:true})).toHaveCount(0)
  } finally {
    execFileSync('python3',['-B',script,'--finish-backlog',fixture.backlogItem])
  }
})
