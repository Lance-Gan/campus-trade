import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const workspace = fileURLToPath(new URL('../../../', import.meta.url))
// A new database may use a new receipt, while comparisons keep the same fixture set.
const fixtureRun = process.env.CTNEXT_AUDIT_FIXTURE_RUN ?? ''
assert(/^[a-zA-Z0-9_-]{0,60}$/.test(fixtureRun), 'Choose a short alphanumeric fixture run name')
const root = join(tmpdir(), 'ctnext-experience-' + createHash('sha256').update(workspace + fixtureRun).digest('hex').slice(0, 12))
const receipt = join(root, 'own-fixtures.json')
const json = object => JSON.stringify(object, null, 2) + '\n'
function commandId(value) {
  const key = createHash('sha256').update(value).digest('hex').slice(0, 32)
  return [key.slice(0, 8), key.slice(8, 12), '4' + key.slice(13, 16), '8' + key.slice(17, 20), key.slice(20)].join('-')
}

export async function fixture() {
  const { subjects } = JSON.parse(await readFile(receipt, 'utf8'))
  assert(subjects, 'Run the prepare check in the synthetic test stack first')
  return subjects
}

// Mutations below target only the listing, draft, trade and two cases created by this audit.
// Reuse the same entities for before and after so rendering changes can be compared directly.
export async function prepare({ browser, contextFor, get, origin }) {
  await mkdir(root, { recursive: true, mode: 0o700 })
  const state = JSON.parse(await readFile(receipt, 'utf8').catch(e => {
    if (e.code !== 'ENOENT') throw e
    return json({ run: randomUUID(), receipts: {} })
  }))
  const sync = async () => {
    await writeFile(receipt + '.tmp', json(state), { mode: 0o600 })
    await rename(receipt + '.tmp', receipt)
  }
  state.deadline ??= new Date(Date.now() + 7 * 86_400_000).toISOString()
  await sync()
  const contexts = []
  try {
    const clients = {}
    for (const role of ['guest', 'seller', 'buyer', 'moderator']) {
      const context = await contextFor(browser, role, 'desktop')
      contexts.push(context)
      clients[role] = { request: context.request, session: await get(context.request, '/session') }
    }
    if (state.subjects?.bundle && state.subjects.request && state.subjects.bundleEditor) {
      await get(clients.buyer.request, '/rooms/' + state.subjects.room)
      return
    }
    const post = async (label, role, path, body, revision, photo = false, method = 'POST') => {
      if (state.receipts[label]) return state.receipts[label]
      const { request, session } = clients[role]
      const key = commandId(state.run + label)
      const response = await request.fetch('/api/v2' + path, { method,
        headers: { Origin: origin, 'X-CSRF-Token': session.csrfToken, 'Idempotency-Key': key,
          ...(revision === undefined ? {} : { 'If-Match': '"' + revision + '"' }) },
        ...(photo ? { multipart: { file: { name: body + '.jpg', mimeType: 'image/jpeg',
          buffer: await readFile(join(workspace, 'deploy/next/fixtures', body + '.jpg')) } } } : { data: body }),
      })
      assert(response.ok(), label + ' returned HTTP ' + response.status() + ': ' + (await response.text()).slice(0, 300))
      const data = await response.json()
      const minimal = Object.fromEntries(['id', 'revision', 'version', 'roomId', 'tradeId'].filter(k => data[k] != null).map(k => [k, data[k]]))
      if (data.disputes?.length) minimal.disputeId = data.disputes[0].id
      state.receipts[label] = minimal
      await sync()
      return minimal
    }
    const { zones } = await get(clients.seller.request, '/catalog/options')
    const fields = {
      title: 'Amber dome reading lamp', description: 'Synthetic experience study. Compact amber lamp with a broad shade for a study desk.',
      defects: 'A small scuff near the base.', condition: 'good', categoryId: 'home', priceMinor: 4800, scope: 'public',
      pickupZoneId: zones.find(z => !z.communityId).id, pickupPreference: 'flexible', attributes: {},
    }
    const listing = await post('listing', 'seller', '/studio/listings', fields)
    const owner = '/studio/listings/' + listing.id
    const photo = await post('photo', 'seller', owner + '/photos', 'lamp', listing.revision, true)
    const pending = await post('submit', 'seller', owner + '/submit', {}, photo.revision)
    const review = '/review/listings/' + listing.id
    const assigned = await post('assign', 'moderator', review + '/assign', {}, pending.revision)
    const approved = await post('approve', 'moderator', review + '/approve', { reason: 'Synthetic experience study.' }, assigned.revision)
    const first = await post('offer', 'buyer', '/listings/' + listing.id + '/offers',
      { amountMinor: 4000, terms: 'Can collect after class.' }, approved.revision)
    const counter = await post('counter', 'seller', '/offers/' + first.id + '/counter',
      { amountMinor: 4400, currency: 'AUD', terms: 'Lamp and bulb included.' }, first.revision)
    const accepted = await post('accept', 'buyer', '/offers/' + counter.id + '/accept', {}, counter.revision)
    const trade = await get(clients.buyer.request, '/me/trades/' + accepted.tradeId)
    const room = trade.roomId
    const samples = ['Is the cord in good condition?', 'Yes. The switch works and the cord is intact.',
      'I have room on my desk for this lamp.', 'The shade is about as wide as a workbook.']
    for (let i = 0; i < 34; i++) {
      const id = commandId(state.run + 'message-' + i)
      await post('message-' + i, i % 2 ? 'seller' : 'buyer', '/rooms/' + room + '/messages',
        { text: 'Sample ' + (i + 1) + ' · ' + samples[i % samples.length], clientMessageId: id })
    }
    const disputed = await post('dispute', 'buyer', '/trades/' + trade.id + '/open-dispute', { issue: 'ITEM_CONDITION' }, trade.version)
    const tradeCase = await get(clients.moderator.request, '/ops/trade-disputes')
    const ownCase = tradeCase.find(c => c.id === disputed.disputeId)
    assert(ownCase, 'Own synthetic trade case is in scope')
    await post('assign-dispute', 'moderator', '/ops/trade-disputes/' + ownCase.id + '/assign', {}, ownCase.version)
    const report = await post('report', 'buyer', '/reports', { tradeId: trade.id, issue: 'MISDESCRIPTION',
      statement: 'Synthetic report for the documented condition of the lamp.', attachment: null }, 0)
    const trustCase = await get(clients.moderator.request, '/ops/trust-cases')
    const ownReport = trustCase.find(c => c.id === report.id)
    assert(ownReport)
    await post('assign-report', 'moderator', '/ops/trust-cases/' + report.id + '/assign', {}, ownReport.version)
    const draft = await post('studio', 'seller', '/studio/listings', { ...fields, title: 'Study corner essentials' })
    const draftPhoto = await post('studio-photo', 'seller', '/studio/listings/' + draft.id + '/photos', 'lamp', draft.revision, true)
    await post('studio-photo-2', 'seller', '/studio/listings/' + draft.id + '/photos', 'books', draftPhoto.revision, true)
    const publicListing = (await get(clients.guest.request, '/listings?scope=explore&q=Forest+green+city+bicycle&limit=12'))
      .items.find(item => item.title === 'Forest green city bicycle')
    assert(publicListing)
    const profile = state.subjects?.profile ?? state.profile ?? JSON.parse(execFileSync('python3',
      ['-B', join(workspace, 'scripts/next/trust-ledger-smoke.py'), '--browser-fixture'], { encoding: 'utf8', timeout: 90_000 })).subject
    state.profile = profile
    await sync()
    assert.equal((await get(clients.guest.request, '/members/' + profile + '/trust?role=SELLER')).score, 78)
    const bundle = await post('bundle', 'seller', '/studio/listings', { ...fields, title: 'Library move-out reading set',
      description: 'Synthetic reading corner with an amber dome lamp and two design reference books.',
      priceMinor: 6200, availableUntil: state.deadline })
    const bundlePath = '/studio/listings/' + bundle.id
    const cover = await post('bundle-photo', 'seller', bundlePath + '/photos', 'lamp', bundle.revision, true)
    await post('bundle-books', 'seller', bundlePath + '/photos', 'books', cover.revision, true)
    const pictured = await get(clients.seller.request, bundlePath)
    const parts = []
    for (const [index, name] of ['Amber reading light', 'Design reference pair'].entries()) {
      const item = await post('inventory-' + index, 'seller', '/studio/inventory', { name })
      parts.push({ itemId: item.id, photoId: pictured.photos[index].id, defects: ['Scuff on the base.', 'Pencil notes inside.'][index] })
    }
    const composed = await post('bundle-content', 'seller', bundlePath, { representation: { kind: 'bundle', items: parts } },
      pictured.revision, false, 'PATCH')
    const editor = await get(clients.seller.request, '/studio/listings/' + draft.id)
    await post('editable-bundle', 'seller', '/studio/listings/' + draft.id, { representation: { kind: 'bundle',
      items: parts.map((part, index) => ({ ...part, photoId: editor.photos[index].id })) } }, editor.revision, false, 'PATCH')
    const submitted = await post('bundle-submit', 'seller', bundlePath + '/submit', {}, composed.revision)
    const reviewPath = '/review/listings/' + bundle.id
    const owned = await post('bundle-assign', 'moderator', reviewPath + '/assign', {}, submitted.revision)
    await post('bundle-approve', 'moderator', reviewPath + '/approve', { reason: 'Synthetic deadline and bundle example.' }, owned.revision)
    const want = await post('want-request', 'buyer', '/want-board/requests', { title: 'A reading set for the library corner',
      keywords: 'reading set', categoryIds: ['home'], minPriceMinor: 4000, maxPriceMinor: 6500, conditions:['good'],
      publicScope:true, campusIds:[], pickupZoneIds:[fields.pickupZoneId], deadline:state.deadline, alertsEnabled:false })
    const matches = await get(clients.buyer.request, '/want-board/requests/' + want.id + '/matches')
    assert(matches.items.some(match => match.listing.id === bundle.id), 'Native Smart Match found our published bundle')
    state.subjects = { listing: publicListing.id, profile, draft: draft.id, request:want.id, bundle:bundle.id, bundleEditor:true,
      reviewed: listing.id, room, trade: trade.id, trustCase: report.id, dispute: ownCase.id }
    await sync()
    console.log('Prepared native synthetic trade, 34 messages, assigned cases, draft, scored profile, move-out bundle and matching request.')
  } finally { await Promise.all(contexts.map(context => context.close())) }
}
