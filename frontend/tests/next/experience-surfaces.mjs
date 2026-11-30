import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fixture } from './experience-fixture.mjs'

const button = name => async page => { await page.getByRole('button', { name, exact: true }).click() }

function inventory(f) {
  const { listing, profile, draft, reviewed, room, trade, trustCase, dispute } = f
  const item = '/listings/' + listing
  const studio = '/studio/' + draft
  // The route column is the router pattern. Separate rows exercise meaningful query and in-page branches.
  return {
    guest: [
      ['explore', '/', '/', 'Search listings'], ['nearby', '/nearby', '/nearby', 'Search listings'],
      ['campus-preview', '/campus', '/campus', 'Demo campus'], ['radar', '/', '/?view=radar', 'Pickup areas'],
      ['move-out', '/', '/?view=move-out', 'Move-out Market'],
      ['move-out-deadline', '/', '/?view=move-out&q=Library+move-out+reading+set', 'Library move-out reading set'],
      ['compare', '/', '/?compare=' + listing + ',' + f.bundle, 'Clear comparison'],
      ['listing', '/listings/:id', item, 'Forest green city bicycle'],
      ['bundle', '/listings/:id', '/listings/' + f.bundle, 'Items in this bundle', async page => {
        await page.getByRole('region', {name:'Items in this bundle'}).scrollIntoViewIfNeeded()
      }],
      ['room-preview', '/listings/:id/demo-room', item + '/demo-room', 'Deal Room preview'],
      ['sign-in', '/sign-in', '/sign-in', 'Sign in as demo buyer'],
      ['register', '/sign-in', '/sign-in?mode=register', 'Display name'],
      ['recover', '/sign-in', '/sign-in?mode=recover', 'Saved recovery code'],
      ['profile', '/profiles/:id', '/profiles/' + profile, 'Trading reputation'],
      ['profile-buyer', '/profiles/:id', '/profiles/' + profile, 'As a buyer', button('As a buyer')],
      ['not-found', '*', '/missing-audit-page', 'Browse Explore'],
      ['staff-gate', '/operations', '/operations', 'staff grant'],
    ],
    buyer: [
      ['campus-member', '/campus', '/campus', 'Search listings'],
      ['account', '/account', '/account', 'Public profile'],
      ['trust-history', '/account/trust', '/account/trust', 'Evidence timeline'],
      ['trust-case', '/trust/cases/:id', '/trust/cases/' + trustCase, 'Your submitted evidence'],
      ['want-board', '/want-board', '/want-board', 'My requests'],
      ['want-match', '/want-board', '/want-board?request=' + f.request, 'Library move-out reading set', async page => {
        await page.getByRole('link', {name:'Library move-out reading set',exact:true}).scrollIntoViewIfNeeded()
      }],
      ['want-digest', '/want-board', '/want-board?view=digest', 'Match digest'],
      ['saved', '/saved', '/saved', 'Saved listings'],
      ['saved-searches', '/saved', '/saved', 'Saved searches', button('Saved searches')],
      ['saved-alerts', '/saved', '/saved', 'Search alerts', button('Search alerts')],
      ['offers', '/offers', '/offers', 'All offers'],
      ['offers-sent', '/offers', '/offers', 'Sent', button('Sent')],
      ['rooms', '/rooms', '/rooms', 'Deal Rooms'], ['room', '/rooms/:id', '/rooms/' + room, 'Messages'],
      ['inbox', '/inbox', '/inbox', 'Inbox'], ['trades', '/trades', '/trades', 'Trade history'],
      ['trade', '/trades/:id', '/trades/' + trade, 'Trade timeline'],
    ],
    seller: [
      ['seller', '/seller', '/seller', 'Inventory'],
      ['seller-analytics', '/seller', '/seller?view=analytics', 'Selling activity'],
      ['studio-index', '/studio', '/studio', 'Listing Studio'],
      ['studio', '/studio/:id', studio, 'Choose a listing photo'],
      ['studio-details', '/studio/:id', studio, 'Item title', button('Item details')],
      ['studio-bundle', '/studio/:id', studio, 'Defects for Design reference pair', async page => {
        await button('Item details')(page)
        await page.getByRole('region', {name:'Listing contents'}).scrollIntoViewIfNeeded()
      }],
      ['studio-pickup', '/studio/:id', studio, 'Public pickup area', button('Pickup')],
      ['studio-review', '/studio/:id', studio, 'Review', button('Review')],
      ['want-selling', '/want-board', '/want-board?view=selling', 'For sellers'],
      ['offers-received', '/offers', '/offers', 'Received', button('Received')],
      ['room-seller', '/rooms/:id', '/rooms/' + room, 'Messages'],
    ],
    moderator: [
      ['operations', '/operations', '/operations', 'Work queue'],
      ['ops-activity', '/operations', '/operations?tab=activity', 'Daily activity'],
      ['ops-audit', '/operations', '/operations?tab=audit', 'Audit history'],
      ['ops-controls', '/operations', '/operations?tab=controls', 'Community notices'],
      ['reviews', '/review', '/review', 'Listing review'],
      ['memberships', '/review/memberships', '/review/memberships', 'Review community', async page => {
        const scope = page.getByLabel('Review community')
        const id = await scope.locator('option').filter({hasText:'Southbank Campus'}).first().getAttribute('value')
        assert(id)
        await scope.selectOption(id)
      }],
      ['reviewed', '/review/:id', '/review/' + reviewed, 'Reported defects'],
      ['trust-queue', '/review/trust-cases', '/review/trust-cases', 'Trust casework'],
      ['casework', '/review/trust-cases/:id', '/review/trust-cases/' + trustCase, 'Case evidence'],
      ['trade-queue', '/review/trade-cases', '/review/trade-cases', 'Trade cases'],
      ['trade-investigation', '/review/trade-cases/:id', '/review/trade-cases/' + dispute, 'Case details'],
    ],
  }
}

function summary() {
  const main = document.querySelector('main')
  const viewport = document.documentElement.clientWidth
  const wider = document.documentElement.scrollWidth - viewport
  const escape = [...main.querySelectorAll('*')].filter(el => {
    const rect = el.getBoundingClientRect()
    return rect.width && rect.right > viewport + 2 && !el.closest('nav,[role="table"],table')
  }).slice(0, 4).map(el => el.className?.baseVal ?? el.className ?? el.tagName)
  return {
    heading: main.querySelector('h1').textContent, headings: main.querySelectorAll('h1').length,
    landmarks: document.querySelectorAll('main').length, overflowPx: Math.max(0, wider),
    overflowExamples: wider > 1 ? escape : [], bodyHeight: document.documentElement.scrollHeight,
    subheadings: [...main.querySelectorAll('h2')].slice(0, 4).map(el => el.textContent),
    buttons: main.querySelectorAll('button').length,
  }
}

const curated = new Set(['radar-desktop', 'listing-mobile', 'profile-desktop', 'want-board-mobile', 'room-desktop',
  'room-mobile', 'studio-desktop', 'seller-analytics-desktop', 'operations-desktop', 'ops-activity-mobile',
  'studio-bundle-desktop','want-match-mobile','bundle-mobile','move-out-deadline-desktop'])
const intermediate = new Set(['radar', 'room', 'studio', 'seller-analytics', 'operations', 'ops-activity', 'want-board', 'profile'])

export async function routes({ browser, contextFor, open, capture, local, evidence }) {
  const surfaces = inventory(await fixture())
  const results = []
  for (const [role, entries] of Object.entries(surfaces)) {
    for (const size of ['desktop', 'mobile', 'tablet', 'narrow']) {
      const applicable = entries.filter(([label]) => ['desktop', 'mobile'].includes(size) || intermediate.has(label))
      if (!applicable.length) continue
      const context = await contextFor(browser, role, size)
      try {
        const page = await context.newPage()
        for (const [label, route, path, expected, operate] of applicable) {
          const name = label + '-' + size
          try {
            await open(page, path)
            if (operate) {
              await operate(page)
              await page.waitForFunction(() => ![...document.querySelectorAll('main [role=status]')]
                .some(el => el.getClientRects().length && /^(Loading |Finding |Checking )/i.test(el.textContent.trim())))
            }
            if (label === 'radar') {
              await page.locator('.radar-map[data-ready=true], .radar-fallback').first().waitFor()
              await page.getByRole('region', { name: 'Community Radar' }).scrollIntoViewIfNeeded()
            }
            // Include associated control labels and public accessible names in the observed branch contract.
            const tree = await page.locator('main').ariaSnapshot()
            assert(tree.toLowerCase().includes(expected.toLowerCase()), 'Expected ' + expected)
            const observed = await page.evaluate(summary)
            const published = curated.has(name)
            if (label !== 'explore' || !['desktop', 'mobile'].includes(size)) {
              await capture(page, name, published ? evidence : local)
            }
            results.push({ label, route, role, size, ...observed })
          } catch (error) {
            console.error(name + ': ' + String(error).slice(0, 380))
            await capture(page, 'diagnostic-' + name, local)
            results.push({ label, route, role, size, error: String(error).split('\n')[0] })
          }
        }
      } finally { await context.close() }
    }
    console.log(role + ' observed, ' + results.length + ' total states.')
  }
  await writeFile(join(local, 'routes.json'), JSON.stringify(results, null, 2) + '\n')
  const outcomes = results.map(({ label, role, route, size, overflowPx, headings, landmarks, error }) =>
    ({ label, role, route, size, overflowPx, headings, landmarks, ...(error ? { error } : {}) }))
  await writeFile(join(evidence, 'routes.json'), JSON.stringify(outcomes) + '\n')
  const bad = results.filter(r => r.error)
  console.log(JSON.stringify({ samples: results.length, patterns: [...new Set(results.map(r => r.route))].length,
    failed: bad.length, overflow: results.filter(r => r.overflowPx > 1).map(r => [r.label, r.size, r.overflowPx]) }))
  assert.equal(bad.length, 0, 'One or more route branches did not render the expected content')
}
